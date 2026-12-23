import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AGAIN_MS, FIRST_POLL_MS, getReports, line, match, MOST, Params, POLL_MS, type Ports, reportTool, TOOL, WAIT_MS } from "../extensions/report.js";

const START = Date.UTC(2026, 11, 12, 9, 0, 0);
let tree: string;
beforeEach(() => { tree = mkdtempSync(join(tmpdir(), "report-")); });
afterEach(() => { rmSync(tree, { recursive: true, force: true }); });

type Canned = {
  readonly reportId: string; readonly reportType: string; readonly marketplaceIds: readonly string[];
  readonly createdTime: string; readonly dataStartTime?: string; readonly dataEndTime?: string;
  /** Virtual ms after which Amazon has it done, and how it ends. */
  readonly readyAt: number; readonly end?: "DONE" | "FATAL" | "CANCELLED";
  readonly document?: string;
};

/**
 * A canned Reports API behind a stand-in for `cx raw`: it reads the flags the tool passes, answers as Amazon's model does, lands the
 * reply in the `--output` file and prints the door's JSON receipt. Time is virtual: `sleep` moves the clock.
 */
function world(options: { listed?: Canned[]; make?: (type: string, n: number) => Omit<Canned, "reportId" | "reportType" | "marketplaceIds" | "createdTime">; refuse?: string; pollStatus?: number; postStatus?: (now: number, n: number) => number | undefined; documentStatus?: (now: number) => number | undefined } = {}) {
  let now = START;
  const reports = new Map<string, Canned>((options.listed ?? []).map((one) => [one.reportId, one]));
  const documents = new Map<string, { readonly url: string; readonly bytes: Buffer; readonly gzip: boolean }>();
  const calls: string[] = [];
  let made = 0, posts = 0;
  const status = (one: Canned) => (now < one.readyAt ? (now < one.readyAt - 1_000 ? "IN_PROGRESS" : "IN_QUEUE") : one.end ?? "DONE");
  const shown = (one: Canned) => ({
    reportId: one.reportId, reportType: one.reportType, marketplaceIds: one.marketplaceIds, createdTime: one.createdTime,
    ...(one.dataStartTime === undefined ? {} : { dataStartTime: one.dataStartTime }), ...(one.dataEndTime === undefined ? {} : { dataEndTime: one.dataEndTime }),
    processingStatus: status(one),
    ...(status(one) === "DONE" || (status(one) === "FATAL" && one.document !== undefined) ? { reportDocumentId: `doc-${one.reportId}`, processingEndTime: new Date(one.readyAt).toISOString() } : {}),
  });
  const ports: Ports = {
    now: () => now,
    sleep: async (ms) => { now += ms; },
    read: async (file) => readFileSync(file, "utf8"),
    fetch: async (url) => {
      calls.push(`fetch ${url}`);
      const document = [...documents.values()].find((one) => one.url === url);
      return document === undefined ? { status: 403, bytes: Buffer.from("expired") } : { status: 200, bytes: document.gzip ? gzipSync(document.bytes) : document.bytes };
    },
    cx: async (args) => {
      const flag = (name: string) => args[args.indexOf(name) + 1]!;
      const queries = new Map(args.flatMap((one, n) => (args[n - 1] === "--query" ? [one.split("=") as [string, string]] : [])));
      const method = flag("--method"), path = flag("--path"), out = flag("--output");
      calls.push(`${method} ${path}`);
      expect(args.slice(0, 2)).toEqual(["raw", "amazon-sp-api"]);
      expect(args).toContain("--json");
      if (options.refuse !== undefined) return { code: 2, stdout: JSON.stringify({ refusal: { reason: options.refuse, detail: "no connection for na" }, paths: [], cost: [] }), stderr: "" };
      const answer = (http: number, body: unknown) => {
        writeFileSync(out, JSON.stringify(body));
        const outcome = http < 300 ? { kind: "fresh" } : { kind: "failed", reason: http === 429 ? "provider_rate_limit" : "provider_error", message: `the source answered HTTP ${http}` };
        return { code: http < 300 ? 0 : 1, stdout: JSON.stringify({ paths: [{ path, outcome, http_status: http, file: out }], cost: [] }), stderr: "" };
      };
      if (method === "GET" && path === "/reports/2021-06-30/reports") {
        const types = queries.get("reportTypes")!.split(",");
        return answer(200, { reports: [...reports.values()].filter((one) => types.includes(one.reportType) && status(one) !== "FATAL" && status(one) !== "CANCELLED").map(shown) });
      }
      if (method === "POST" && path === "/reports/2021-06-30/reports") {
        const body = JSON.parse(readFileSync(flag("--body"), "utf8")) as { reportType: string; marketplaceIds: string[]; dataStartTime?: string };
        const no = options.postStatus?.(now, ++posts);
        if (no !== undefined) return answer(no, { errors: [{ code: no === 429 ? "QuotaExceeded" : "Unauthorized" }] });
        made += 1;
        const id = `made-${made}`;
        reports.set(id, { reportId: id, reportType: body.reportType, marketplaceIds: body.marketplaceIds, createdTime: new Date(now).toISOString(), ...(body.dataStartTime === undefined ? {} : { dataStartTime: body.dataStartTime }), ...(options.make?.(body.reportType, made) ?? { readyAt: now + 1_000 }) });
        return answer(202, { reportId: id });
      }
      const report = /^\/reports\/2021-06-30\/reports\/(.+)$/.exec(path);
      if (method === "GET" && report !== null) {
        if (options.pollStatus !== undefined) return answer(options.pollStatus, { errors: [{ code: "QuotaExceeded" }] });
        return answer(200, shown(reports.get(decodeURIComponent(report[1]!))!));
      }
      const document = /^\/reports\/2021-06-30\/documents\/doc-(.+)$/.exec(path);
      if (method === "GET" && document !== null) {
        const no = options.documentStatus?.(now);
        if (no !== undefined) return answer(no, { errors: [{ code: "QuotaExceeded" }] });
        const one = reports.get(decodeURIComponent(document[1]!))!;
        const gzip = one.end !== "FATAL";
        const url = `https://tortuga.example/${one.reportId}?expires=300`;
        documents.set(one.reportId, { url, bytes: Buffer.from(one.document ?? `sku\tqty\n${one.reportId}\t1\n`), gzip });
        return answer(200, { reportDocumentId: `doc-${one.reportId}`, url, ...(gzip ? { compressionAlgorithm: "GZIP" } : {}) });
      }
      return answer(404, { errors: [{ code: "NotFound" }] });
    },
  };
  return { ports, calls, at: () => now };
}

const asked = (reportType: string, more: Record<string, unknown> = {}) => ({ reportType, marketplaceIds: ["ATVPDKIKX0DER"], ...more });

it("gets three reports in one call that ends about when the slowest is done, each file Amazon's bytes as they came, with its record beside it", async () => {
  const finish: Record<string, number> = { GET_FBA_INVENTORY_PLANNING_DATA: 20_000, GET_STRANDED_INVENTORY_UI_DATA: 60_000, GET_LEDGER_SUMMARY_VIEW_DATA: 180_000 };
  const { ports, calls, at } = world({ make: (type) => ({ readyAt: START + finish[type]!, document: `${type}\tbytes\r\né\n` }) });
  const ended = await getReports(ports, tree, { origin: "na", reports: Object.keys(finish).map((type) => asked(type)) }, undefined);
  expect(ended.map((one) => one.state)).toEqual(["done", "done", "done"]);
  // One call; it returns within one poll of the slowest report, three minutes.
  expect(at() - START).toBeGreaterThanOrEqual(180_000);
  expect(at() - START).toBeLessThan(180_000 + POLL_MS + FIRST_POLL_MS);
  expect(calls.filter((one) => one.startsWith("POST"))).toHaveLength(3);
  for (const [n, type] of Object.keys(finish).entries()) {
    const one = ended[n]!;
    if (one.state !== "done") throw new Error(line(one));
    expect(one.how).toBe("made");
    expect(readFileSync(join(tree, one.file), "utf8")).toBe(`${type}\tbytes\r\né\n`);
    expect(one.file).toMatch(/^raw\/amazon-sp-api\/2026-12-12\/\d{6}Z-report-get-[a-z-]+-made-\d\.txt$/);
    const kept = JSON.parse(readFileSync(join(tree, `${one.file}.ask.json`), "utf8")) as Record<string, unknown>;
    expect(kept).toMatchObject({ source: "amazon-sp-api", report_type: type, report_id: one.reportId, report_document_id: `doc-${one.reportId}`, marketplace_ids: ["ATVPDKIKX0DER"], compression: "GZIP", processing_status: "DONE", bytes: Buffer.byteLength(`${type}\tbytes\r\né\n`) });
    expect(typeof kept["fetched_at"]).toBe("string");
  }
  // Every reply the call's requests landed is in its one folder.
  const day = readdirSync(join(tree, "raw", "amazon-sp-api", "2026-12-12"));
  expect(day.filter((name) => name.startsWith("report-"))).toHaveLength(1);
});

it("reuses a report Amazon already made, or is making, with no createReport; an undated one older than 30 minutes is made again", async () => {
  const minutesAgo = (m: number) => new Date(START - m * 60_000).toISOString();
  const { ports, calls } = world({ listed: [
    { reportId: "done-1", reportType: "GET_FBA_INVENTORY_PLANNING_DATA", marketplaceIds: ["ATVPDKIKX0DER"], createdTime: minutesAgo(10), readyAt: START - 1 },
    { reportId: "busy-1", reportType: "GET_LEDGER_SUMMARY_VIEW_DATA", marketplaceIds: ["ATVPDKIKX0DER"], createdTime: minutesAgo(2), dataStartTime: "2026-11-01T00:00:00+00:00", dataEndTime: "2026-11-30T23:59:59+00:00", readyAt: START + 30_000 },
    { reportId: "old-1", reportType: "GET_STRANDED_INVENTORY_UI_DATA", marketplaceIds: ["ATVPDKIKX0DER"], createdTime: minutesAgo(31), readyAt: START - 1 },
  ] });
  const ended = await getReports(ports, tree, { origin: "na", reports: [
    asked("GET_FBA_INVENTORY_PLANNING_DATA"),
    asked("GET_LEDGER_SUMMARY_VIEW_DATA", { dataStartTime: "2026-11-01T00:00:00Z", dataEndTime: "2026-11-30T23:59:59Z" }),
    asked("GET_STRANDED_INVENTORY_UI_DATA"),
  ] }, undefined);
  expect(ended.map((one) => [one.state, one.reportId, one.state === "done" ? one.how : ""])).toEqual([["done", "done-1", "reused"], ["done", "busy-1", "reused"], ["done", "made-1", "made"]]);
  expect(calls.filter((one) => one.startsWith("POST"))).toEqual(["POST /reports/2021-06-30/reports"]);
  expect(calls.filter((one) => one === "GET /reports/2021-06-30/reports")).toHaveLength(1);
});

it("does not reuse for a report with options, which Amazon's list does not show, nor one report for two asks", () => {
  const listed = [{ reportId: "a", reportType: "T", marketplaceIds: ["M"], createdTime: new Date(START).toISOString(), processingStatus: "DONE" }];
  expect(match(listed, { reportType: "T", marketplaceIds: ["M"], reportOptions: { reportPeriod: "WEEK" } }, START, new Set())).toBeUndefined();
  expect(match(listed, { reportType: "T", marketplaceIds: ["M"] }, START, new Set(["a"]))).toBeUndefined();
  expect(match(listed, { reportType: "T", marketplaceIds: ["M", "N"] }, START, new Set())).toBeUndefined();
  expect(match(listed, { reportType: "T", marketplaceIds: ["M"] }, START, new Set())?.reportId).toBe("a");
});

it("says fatal with Amazon's own words, and cancelled where Amazon made none", async () => {
  const { ports } = world({ make: (type) => (type === "BAD" ? { readyAt: START + 3_000, end: "FATAL", document: "{\"errorDetails\":\"The report period is not valid.\"}" } : { readyAt: START + 3_000, end: "CANCELLED" }) });
  const ended = await getReports(ports, tree, { origin: "eu", reports: [asked("BAD"), asked("EMPTY")] }, undefined);
  expect(ended[0]).toMatchObject({ state: "fatal", words: "{\"errorDetails\":\"The report period is not valid.\"}" });
  expect(line(ended[1]!)).toBe("EMPTY made-2: cancelled: Amazon made no report, as when there was no data");
});

it("stops waiting at 15 minutes and says each report is still being made; the same call later finds it and fetches it", async () => {
  const w = world({ make: () => ({ readyAt: START + WAIT_MS + 5 * 60_000 }) });
  const first = await getReports(w.ports, tree, { origin: "na", reports: [asked("SLOW")] }, undefined);
  expect(first[0]).toMatchObject({ state: "waiting", reportId: "made-1" });
  expect(w.at() - START).toBeLessThanOrEqual(WAIT_MS);
  expect(line(first[0]!)).toBe("SLOW made-1: still being made at Amazon (IN_PROGRESS) when the wait ended; a later call finds it within 30 minutes of its creation, among the first 100 reports getReports lists");
  await w.ports.sleep(5 * 60_000, undefined);
  const again = await getReports(w.ports, tree, { origin: "na", reports: [asked("SLOW")] }, undefined);
  expect(again[0]).toMatchObject({ state: "done", reportId: "made-1", how: "reused" });
  expect(w.calls.filter((one) => one.startsWith("POST"))).toHaveLength(1);
});

it("carries the door's own words where it refuses, and writes no report", async () => {
  const { ports } = world({ refuse: "key_required" });
  const ended = await getReports(ports, tree, { origin: "na", reports: [asked("T")] }, undefined);
  expect(line(ended[0]!)).toBe("T: failed at createReport: key_required: no connection for na");
  expect(readdirSync(join(tree, "raw", "amazon-sp-api", "2026-12-12")).filter((name) => !name.startsWith("report-"))).toEqual([]);
});

it("takes a poll Amazon refused as no news, and asks again the next round", async () => {
  const { ports } = world({ pollStatus: 429, make: () => ({ readyAt: START + 1_000 }) });
  const ended = await getReports(ports, tree, { origin: "na", reports: [asked("T")] }, undefined);
  expect(ended[0]).toMatchObject({ state: "waiting", status: "IN_QUEUE" });
});

it("asks again for a report Amazon had no room for, while those it took are fetched, each at its own time", async () => {
  // Three in five minutes, as Amazon takes the Sales and Traffic report.
  const taken: number[] = [];
  const w = world({ make: () => ({ readyAt: START }), postStatus: (now) => { if (taken.filter((at) => now - at < 300_000).length >= 3) return 429; taken.push(now); return undefined; } });
  const ended = await getReports(w.ports, tree, { origin: "na", reports: ["A", "B", "C", "D", "E"].map((type) => asked(type)) }, undefined);
  expect(ended.map((one) => one.state)).toEqual(["done", "done", "done", "done", "done"]);
  expect(w.at() - START).toBeLessThan(300_000 + AGAIN_MS + 3 * POLL_MS);
  // Three taken at once; the two refused, each 20 seconds after its last asking at the soonest.
  expect(w.calls.filter((one) => one.startsWith("POST")).length).toBeLessThanOrEqual(5 + 2 * 300_000 / AGAIN_MS);
});

it("waits as long after a 429 as its caller says, and names the 429 where Amazon never has room", async () => {
  const w = world({ postStatus: () => 429 });
  const ended = await getReports({ ...w.ports, again: 330_000 }, tree, { origin: "na", reports: [asked("T"), asked("U")] }, undefined);
  expect(ended).toMatchObject([{ state: "failed", step: "createReport", status: 429 }, { state: "failed", step: "createReport", status: 429 }]);
  expect(w.at() - START).toBeLessThanOrEqual(WAIT_MS);
  expect(w.calls.filter((one) => one.startsWith("POST"))).toHaveLength(2 * 3);
});

it("lets a 429 on one report hold up the reports of its type alone", async () => {
  let posts = 0;
  const w = world({ make: () => ({ readyAt: START }), postStatus: () => (posts++ === 1 ? undefined : 429) });
  const same = world({ postStatus: () => 429 });
  const ended = await getReports(w.ports, tree, { origin: "na", reports: [asked("FULL"), asked("FREE")] }, undefined);
  expect(ended).toMatchObject([{ state: "failed", status: 429 }, { state: "done", reportType: "FREE" }]);
  // Two of one type: the first alone is asked for while its type is refused, and each says so.
  const both = await getReports({ ...same.ports, again: 330_000 }, mkdtempSync(join(tree, "same-")), { origin: "na", reports: [asked("FULL"), asked("FULL")] }, undefined);
  expect([both.map((one) => one.state === "failed" && one.status), same.calls.filter((one) => one.startsWith("POST")).length]).toEqual([[429, 429], 3]);
});

it("never hands over a Sales and Traffic report made for another ask: the list does not say its options", async () => {
  const type = "GET_SALES_AND_TRAFFIC_REPORT", dates = { dataStartTime: "2026-12-10T00:00:00Z", dataEndTime: "2026-12-10T23:59:59Z" };
  const daily = { reportId: "daily", reportType: type, marketplaceIds: ["ATVPDKIKX0DER"], createdTime: new Date(START - 60_000).toISOString(), readyAt: START - 30_000, ...dates };
  for (const more of [{}, dates]) {
    const w = world({ listed: [daily], make: () => ({ readyAt: START }) });
    expect((await getReports(w.ports, mkdtempSync(join(tree, "one-")), { origin: "na", reports: [asked(type, more)] }, undefined))[0]).toMatchObject({ state: "done", reportId: "made-1", how: "made" });
  }
});

it("returns Amazon's refusal at once with its status, and the other reports go on", async () => {
  const w = world({ make: () => ({ readyAt: START }), postStatus: (_now, n) => (n === 1 ? 403 : undefined) });
  const ended = await getReports(w.ports, tree, { origin: "na", reports: [asked("T"), asked("U")] }, undefined);
  expect(ended).toMatchObject([{ state: "failed", step: "createReport", status: 403 }, { state: "done" }]);
});

it("asks again for a document refused with a 429", async () => {
  const w = world({ make: () => ({ readyAt: START }), documentStatus: (now) => (now < START + 40_000 ? 429 : undefined) });
  expect((await getReports(w.ports, tree, { origin: "na", reports: [asked("T")] }, undefined))[0]).toMatchObject({ state: "done", reportId: "made-1" });
});

it("sends the store as the door names it, and the body as JSON", async () => {
  const seen: string[][] = [];
  const { ports } = world();
  const watched: Ports = { ...ports, cx: (args, signal) => { seen.push([...args]); return ports.cx(args, signal); } };
  await getReports(watched, tree, { origin: "fe", store: "jp-store", reports: [asked("T", { dataStartTime: "2026-12-01T00:00:00Z" })] }, undefined);
  const post = seen.find((args) => args.includes("POST"))!;
  expect(post).toEqual(expect.arrayContaining(["--origin", "https://sellingpartnerapi-fe.amazon.com", "--header", "x-cx-store=jp-store", "content-type=application/json"]));
  expect(JSON.parse(readFileSync(post[post.indexOf("--body") + 1]!, "utf8"))).toEqual({ reportType: "T", marketplaceIds: ["ATVPDKIKX0DER"], dataStartTime: "2026-12-01T00:00:00Z" });
});

it("takes one to fifteen reports a call, as its schema says", () => {
  const reports = Params.properties.reports as unknown as { readonly minItems: number; readonly maxItems: number };
  expect([reports.minItems, reports.maxItems]).toEqual([1, MOST]);
  expect(MOST).toBe(15);
  const tool = reportTool(world().ports);
  expect(tool.name).toBe(TOOL);
  expect(tool.description).toMatch(/no round of polls after 15 minutes/);
});

/** Stops the call while the request a `when` names is in flight: that one ends as it would, and nothing goes out after it. */
async function stopDuring(when: (call: string) => boolean, reports: readonly ReturnType<typeof asked>[]) {
  const stop = new AbortController();
  const w = world({ make: () => ({ readyAt: START + 1_000 }) });
  let at: number | undefined;
  const mark = (call: string) => { if (at === undefined && when(call)) { at = w.calls.length; stop.abort(); } };
  const ports: Ports = {
    ...w.ports,
    cx: async (args, signal) => { const ran = await w.ports.cx(args, signal); mark(w.calls.at(-1)!); return ran; },
    fetch: async (url, signal) => { const got = await w.ports.fetch(url, signal); mark(w.calls.at(-1)!); return got; },
  };
  const ended = await getReports(ports, tree, { origin: "na", reports: [...reports] }, stop.signal);
  return { ended, calls: w.calls, at: at! };
}
const kept = () => readdirSync(join(tree, "raw", "amazon-sp-api", "2026-12-12")).filter((name) => !name.startsWith("report-"));

it("starts nothing more once stopped during the list, and says each report was stopped", async () => {
  const { ended, calls, at } = await stopDuring((call) => call === "GET /reports/2021-06-30/reports", [asked("A"), asked("B")]);
  expect(calls).toHaveLength(at);
  expect(calls).toEqual(["GET /reports/2021-06-30/reports"]);
  expect(ended.map(line)).toEqual(["A: stopped before it ended", "B: stopped before it ended"]);
});

it("starts nothing more once stopped during a create, and names the report the create in flight made", async () => {
  const { ended, calls, at } = await stopDuring((call) => call.startsWith("POST"), [asked("A"), asked("B"), asked("C")]);
  expect(calls).toHaveLength(at);
  expect(calls.filter((call) => call.startsWith("POST"))).toHaveLength(1);
  expect(ended.map(line)).toEqual(["A made-1: stopped before it ended", "B: stopped before it ended", "C: stopped before it ended"]);
});

it("starts nothing more once stopped during a poll, not even the done report's document", async () => {
  const { ended, calls, at } = await stopDuring((call) => call === "GET /reports/2021-06-30/reports/made-1", [asked("A"), asked("B")]);
  expect(calls).toHaveLength(at);
  expect(calls.some((call) => call.includes("/documents/"))).toBe(false);
  expect(ended.map((one) => [one.state, one.reportId])).toEqual([["stopped", "made-1"], ["stopped", "made-2"]]);
});

it("keeps a document already downloaded when stopped, and starts nothing more", async () => {
  const { ended, calls, at } = await stopDuring((call) => call.startsWith("fetch "), [asked("A"), asked("B")]);
  expect(calls).toHaveLength(at);
  expect(calls.filter((call) => call.startsWith("fetch "))).toHaveLength(1);
  expect(ended.map((one) => [one.state, one.reportId])).toEqual([["done", "made-1"], ["stopped", "made-2"]]);
  expect(kept()).toHaveLength(2);
});

it("leaves no file of a download the stop cut short", async () => {
  const stop = new AbortController();
  const w = world({ make: () => ({ readyAt: START + 1_000 }) });
  const ports: Ports = { ...w.ports, fetch: async (url) => { w.calls.push(`fetch ${url}`); stop.abort(); throw new Error("This operation was aborted"); } };
  const ended = await getReports(ports, tree, { origin: "na", reports: [asked("A")] }, stop.signal);
  expect(ended.map(line)).toEqual(["A made-1: stopped before it ended"]);
  expect(w.calls.at(-1)).toMatch(/^fetch /);
  expect(kept()).toEqual([]);
});

it("looks at the stop as the last step before a request goes out: one that lands while a create's body is written sends nothing", async () => {
  const stop = new AbortController();
  const w = world();
  // The stop lands as the list's reply is read, before the create's body file is written and awaited.
  const ports: Ports = { ...w.ports, read: async (file) => { const text = await w.ports.read(file); if (file.endsWith("-get-reports-2021-06-30-reports.json")) stop.abort(); return text; } };
  const ended = await getReports(ports, tree, { origin: "na", reports: [asked("A")] }, stop.signal);
  expect(w.calls).toEqual(["GET /reports/2021-06-30/reports"]);
  expect(ended.map(line)).toEqual(["A: stopped before it ended"]);
  const trail = readdirSync(join(tree, "raw", "amazon-sp-api", "2026-12-12")).find((name) => name.startsWith("report-"))!;
  expect(readdirSync(join(tree, "raw", "amazon-sp-api", "2026-12-12", trail)).some((name) => name.endsWith(".body"))).toBe(true);
});

it("says how a report still being made is got later, by what was asked", () => {
  const waiting = (found: "dated" | "undated" | "options") => line({ state: "waiting", reportType: "T", reportId: "r1", status: "IN_PROGRESS", found });
  expect(waiting("dated")).toMatch(/a later call with the same dates finds it, among the first 100 reports getReports lists$/);
  expect(waiting("options")).toMatch(/a later call asks for a new one, since Amazon's list does not say with which options a report was asked; read this one by its reportId with `cx raw amazon-sp-api`/);
});

it("gives the system prompt one line saying what the tool gets", () => {
  const tool = reportTool({} as Ports);
  expect(tool.promptSnippet).toBe("Get 1 to 15 Amazon SP-API reports in one call, reusing ones Amazon already made.");
});
