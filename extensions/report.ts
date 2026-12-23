import { constants } from "node:fs";
import { mkdir, open, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { gunzipSync } from "node:zlib";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";

export const TOOL = "amazon_sp_api_report";
export const SOURCE = "amazon-sp-api";
const REPORTS = "/reports/2021-06-30";
/** No round of polls starts after it; Amazon goes on making a report the call stops waiting for. */
export const WAIT_MS = 15 * 60_000;
/** `createReport`'s burst (Amazon's model: 0.0167 a second, burst 15). */
export const MOST = 15;
/** Amazon makes a near-real-time FBA report again at most once in 30 minutes: an undated one older is another snapshot. */
export const FRESH_MS = 30 * 60_000;
/** The first poll after the reports are asked for, then each after; 15 reports a round stays under `getReport`'s 2 a second. */
export const FIRST_POLL_MS = 5_000;
export const POLL_MS = 15_000;
/** How long after a `429` a report is asked for again, where `Ports` says no other time. */
export const AGAIN_MS = 20_000;
const LISTED = 100;
const TYPES_A_CALL = 10;

const ORIGINS = { na: "https://sellingpartnerapi-na.amazon.com", eu: "https://sellingpartnerapi-eu.amazon.com", fe: "https://sellingpartnerapi-fe.amazon.com" } as const;

const Asked = Type.Object({
  reportType: Type.String({ description: "Amazon's report type, as `GET_FBA_INVENTORY_PLANNING_DATA`." }),
  marketplaceIds: Type.Array(Type.String(), { minItems: 1, description: "Amazon's marketplace ids." }),
  dataStartTime: Type.Optional(Type.String({ description: "ISO 8601, as Amazon takes it." })),
  dataEndTime: Type.Optional(Type.String({ description: "ISO 8601, as Amazon takes it." })),
  reportOptions: Type.Optional(Type.Record(Type.String(), Type.String(), { description: "The report type's own options, as Amazon names them." })),
});
export const Params = Type.Object({
  origin: Type.Union([Type.Literal("na"), Type.Literal("eu"), Type.Literal("fe")], { description: "The SP-API region: na, eu or fe." }),
  store: Type.Optional(Type.String({ description: "The connection's store, sent as x-cx-store where the region holds several." })),
  reports: Type.Array(Asked, { minItems: 1, maxItems: MOST }),
});
type Ask = Static<typeof Asked>;
type Args = Static<typeof Params>;

/** One `cx` run: its exit code and what it printed. */
export type Ran = { readonly code: number; readonly stdout: string; readonly stderr: string };
export type Ports = {
  readonly cx: (args: readonly string[], signal: AbortSignal | undefined) => Promise<Ran>;
  readonly fetch: (url: string, signal: AbortSignal | undefined) => Promise<{ readonly status: number; readonly bytes: Buffer }>;
  readonly now: () => number;
  readonly sleep: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
  readonly read: (file: string) => Promise<string>;
  /** Milliseconds from a `429` to the next asking: a caller that gives way to others of the same store waits longer than they do. */
  readonly again?: number;
};

/** How one report ended, as the model reads it. */
export type Ended =
  | { readonly state: "done"; readonly reportType: string; readonly reportId: string; readonly how: "made" | "reused"; readonly file: string; readonly bytes: number; readonly createdTime?: string; readonly processingEndTime?: string }
  | { readonly state: "fatal"; readonly reportType: string; readonly reportId: string; readonly words: string; readonly file?: string }
  | { readonly state: "cancelled"; readonly reportType: string; readonly reportId: string }
  | { readonly state: "failed"; readonly reportType: string; readonly reportId?: string; readonly step: string; readonly words: string; readonly status?: number }
  | { readonly state: "waiting"; readonly reportType: string; readonly reportId: string; readonly status: string; readonly found: "dated" | "undated" | "options" }
  | { readonly state: "stopped"; readonly reportType: string; readonly reportId?: string };

type Report = { readonly reportId: string; readonly reportType: string; readonly marketplaceIds?: readonly string[]; readonly dataStartTime?: string; readonly dataEndTime?: string; readonly createdTime?: string; readonly processingStatus?: string; readonly processingEndTime?: string; readonly reportDocumentId?: string };
type Answer = { readonly ok: true; readonly body: unknown } | { readonly ok: false; readonly status?: number; readonly words: string };

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
/** A name's words as the raw door cuts them: lower case, every run outside [a-z0-9] one "-", at most 80 characters. */
const cut = (words: string): string => words.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "") || "report";
const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const clock = (ms: number): string => new Date(ms).toISOString().slice(11, 19).replaceAll(":", "");
const same = (a: string | undefined, b: string | undefined): boolean => a !== undefined && b !== undefined && Date.parse(a) === Date.parse(b);

/** What the bytes are, by their first characters: JSON, XML, else Amazon's flat file, tab-separated text. */
const extension = (bytes: Buffer): string => {
  const head = bytes.subarray(0, 64).toString("utf8").replace(/^﻿/, "").trimStart();
  return head.startsWith("{") || head.startsWith("[") ? "json" : head.startsWith("<") ? "xml" : "txt";
};

/** Makes a file that was not there, never through a link and never over another. */
async function create(file: string, bytes: string | Buffer): Promise<void> {
  const handle = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try { await handle.writeFile(bytes); } finally { await handle.close(); }
}

/** The tool; `execute` is handed the tenant's tree. */
export function reportTool(ports: Ports) {
  return {
    name: TOOL,
    label: "Amazon report",
    promptSnippet: "Get 1 to 15 Amazon SP-API reports in one call, reusing ones Amazon already made.",
    description:
      `Gets Amazon SP-API reports through \`cx raw\`, ${MOST} at most a call, and waits for them together. For each report it reuses one Amazon already made or is making ` +
      "(getReports: the same type and marketplaces, the same dates where dates are given, made in the last 30 minutes where none are, no non-empty reportOptions, no Sales and Traffic report), else asks for it (createReport), and after a 429 asks again while it waits; " +
      `then polls getReport every ${POLL_MS / 1000} s, and for each one done gets its document, downloads it, ungzips it and leaves Amazon's bytes as they came under raw/${SOURCE}/<date>/, ` +
      `with its record beside it as <file>.ask.json. It starts no round of polls after ${WAIT_MS / 60_000} minutes, and the round under way then finishes, however long its requests take; a report not done by then is still being made at Amazon, and a later call finds it among the first 100 getReports lists: a dated ask by its dates, an undated one within 30 minutes of the report's creation, one with non-empty reportOptions never (read it by its reportId). Once stopped, it starts no further request; a document already downloaded is kept. ` +
      "Each report's line says done and where, fatal with Amazon's words, cancelled (Amazon made none, as when there was no data), failed with the door's words, or still being made.",
    parameters: Params,
    async execute(_id: string, args: Args, signal: AbortSignal | undefined, tree: string) {
      const ended = await getReports(ports, tree, args, signal);
      return { content: [{ type: "text" as const, text: ended.map((one, n) => `${n + 1}. ${line(one)}`).join("\n") }], details: { reports: ended } };
    },
  };
}

/** How a report still being made is got later, by what the ask named. */
const LATER = {
  dated: "a later call with the same dates finds it, among the first 100 reports getReports lists",
  undated: "a later call finds it within 30 minutes of its creation, among the first 100 reports getReports lists",
  options: "a later call asks for a new one, since Amazon's list does not say with which options a report was asked; read this one by its reportId with `cx raw amazon-sp-api` (getReport, then getReportDocument)",
} as const;
/** Whether a listed report can be told to be the one asked for. Sales and Traffic has options always, by day and parent ASIN where none are named, and a list names none. */
const told = (asked: Ask): boolean => asked.reportType !== "GET_SALES_AND_TRAFFIC_REPORT" && Object.keys(asked.reportOptions ?? {}).length === 0;
const foundBy = (asked: Ask): "dated" | "undated" | "options" =>
  !told(asked) ? "options" : asked.dataStartTime !== undefined || asked.dataEndTime !== undefined ? "dated" : "undated";

/** One report's end in words. */
export function line(one: Ended): string {
  switch (one.state) {
    case "done": return `${one.reportType} ${one.reportId}: done (${one.how}) -> ${one.file}, ${one.bytes} bytes${one.createdTime === undefined ? "" : `, created ${one.createdTime}`}${one.processingEndTime === undefined ? "" : `, made ${one.processingEndTime}`}`;
    case "fatal": return `${one.reportType} ${one.reportId}: fatal: ${one.words}${one.file === undefined ? "" : ` (-> ${one.file})`}`;
    case "cancelled": return `${one.reportType} ${one.reportId}: cancelled: Amazon made no report, as when there was no data`;
    case "failed": return `${one.reportType}${one.reportId === undefined ? "" : ` ${one.reportId}`}: failed at ${one.step}: ${one.words}`;
    case "stopped": return `${one.reportType}${one.reportId === undefined ? "" : ` ${one.reportId}`}: stopped before it ended`;
    case "waiting": return `${one.reportType} ${one.reportId}: still being made at Amazon (${one.status}) when the wait ended; ${LATER[one.found]}`;
  }
}

export async function getReports(ports: Ports, tree: string, args: Args, signal: AbortSignal | undefined): Promise<readonly Ended[]> {
  const start = ports.now();
  const deadline = start + WAIT_MS;
  // One folder a call, named to the millisecond, holds every reply the call's requests landed.
  const trail = join(tree, "raw", SOURCE, day(start), `report-${clock(start)}-${new Date(start).toISOString().slice(20, 23)}Z`);
  await mkdir(trail, { recursive: true, mode: 0o700 });
  let calls = 0;
  // Once the seller stops, nothing more goes out: the two dispatches below, a `cx raw` run and a download, each look at the signal
  // as their last step before the call. A child pi has already spawned when the stop lands is pi's to end.
  const stopped = (): boolean => signal?.aborted === true;
  const STOPPED: Answer = { ok: false, words: "stopped" };
  const download = async (url: string): Promise<{ readonly status: number; readonly bytes: Buffer } | undefined> => (stopped() ? undefined : ports.fetch(url, signal));
  /** One request through the door, its reply landed in the call's own folder; what Amazon answered, or the door's words. */
  const ask = async (method: string, path: string, query: readonly [string, string][], body?: unknown): Promise<Answer> => {
    calls += 1;
    const out = join(trail, `${String(calls).padStart(3, "0")}-${cut(`${method}-${path}`)}.json`);
    const flags = ["raw", SOURCE, "--origin", ORIGINS[args.origin], "--method", method, "--path", path, "--output", out, "--json"];
    for (const [name, value] of query) flags.push("--query", `${name}=${value}`);
    if (args.store !== undefined) flags.push("--header", `x-cx-store=${args.store}`);
    if (body !== undefined) {
      const sent = `${out}.body`;
      await create(sent, JSON.stringify(body));
      flags.push("--header", "content-type=application/json", "--body", sent);
    }
    if (stopped()) return STOPPED;
    const ran = await ports.cx(flags, signal);
    let receipt: Record<string, unknown>;
    try { receipt = record(JSON.parse(ran.stdout)); } catch { return { ok: false, words: (ran.stderr || ran.stdout).trim() || `cx exited ${ran.code}` }; }
    const refusal = record(receipt["refusal"]);
    if (Object.keys(refusal).length > 0) return { ok: false, words: [text(refusal["reason"]), text(refusal["detail"])].filter(Boolean).join(": ") };
    const first = record((Array.isArray(receipt["paths"]) ? receipt["paths"] : [])[0]);
    const outcome = record(first["outcome"]);
    const status = typeof first["http_status"] === "number" ? first["http_status"] : undefined;
    const landed = await ports.read(out).catch(() => undefined);
    if (outcome["kind"] !== "fresh" && outcome["kind"] !== "cached") {
      const words = text(first["vendor_text"]) ?? landed ?? [text(outcome["reason"]), text(outcome["message"])].filter(Boolean).join(": ");
      return { ok: false, ...(status === undefined ? {} : { status }), words: words.trim() };
    }
    try { return { ok: true, body: JSON.parse(landed ?? "") }; } catch { return { ok: false, ...(status === undefined ? {} : { status }), words: `the reply was not JSON: ${(landed ?? "").slice(0, 200)}` }; }
  };

  const ends: (Ended | undefined)[] = args.reports.map(() => undefined);
  const ids: { id: string; how: "made" | "reused"; status?: string }[] = [];

  // Reports Amazon already made or is making, the newest of each type's first: one getReports for every ten types.
  const types = [...new Set(args.reports.map((one) => one.reportType))];
  const listed: Report[] = [];
  const marketplaces = [...new Set(args.reports.flatMap((one) => one.marketplaceIds))];
  for (let n = 0; n < types.length; n += TYPES_A_CALL) {
    const got = await ask("GET", `${REPORTS}/reports`, [["reportTypes", types.slice(n, n + TYPES_A_CALL).join(",")], ["processingStatuses", "IN_QUEUE,IN_PROGRESS,DONE"], ["marketplaceIds", marketplaces.join(",")], ["pageSize", String(LISTED)]]);
    if (got.ok) listed.push(...((record(got.body)["reports"] as Report[] | undefined) ?? []));
  }
  const taken = new Set<string>();
  // Amazon's `429` to createReport ends nothing: the reports of its type wait, and are asked for again until the wait ends. The others go on.
  const askAt = new Map<string, number>(), busy = new Map<string, string>();
  const make = async (n: number, asked: Ask): Promise<void> => {
    if (ports.now() < (askAt.get(asked.reportType) ?? 0)) return;
    const made = await ask("POST", `${REPORTS}/reports`, [], {
      reportType: asked.reportType, marketplaceIds: asked.marketplaceIds,
      ...(asked.dataStartTime === undefined ? {} : { dataStartTime: asked.dataStartTime }),
      ...(asked.dataEndTime === undefined ? {} : { dataEndTime: asked.dataEndTime }),
      ...(asked.reportOptions === undefined ? {} : { reportOptions: asked.reportOptions }),
    });
    const id = made.ok ? text(record(made.body)["reportId"]) : undefined;
    if (id !== undefined) ids[n] = { id, how: "made" };
    else if (stopped()) ends[n] = { state: "stopped", reportType: asked.reportType };
    else if (!made.ok && made.status === 429) { busy.set(asked.reportType, made.words); askAt.set(asked.reportType, ports.now() + (ports.again ?? AGAIN_MS)); }
    else ends[n] = { state: "failed", reportType: asked.reportType, step: "createReport", ...(made.ok ? { words: "Amazon's answer named no reportId" } : made.status === undefined ? { words: made.words } : { words: made.words, status: made.status }) };
  };
  for (const [n, asked] of args.reports.entries()) {
    const found = match(listed, asked, start, taken);
    if (found !== undefined) { taken.add(found.reportId); ids[n] = { id: found.reportId, how: "reused", ...(found.processingStatus === undefined ? {} : { status: found.processingStatus }) }; continue; }
    await make(n, asked);
  }

  // Poll every report not ended, together, until each ends or the wait does.
  let wait = FIRST_POLL_MS;
  while (ends.some((one) => one === undefined)) {
    if (stopped() || ports.now() + wait > deadline) break;
    await ports.sleep(wait, signal).catch(() => undefined);
    wait = POLL_MS;
    for (const [n, asked] of args.reports.entries()) {
      if (ends[n] !== undefined) continue;
      if (ids[n] === undefined) { await make(n, asked); continue; }
      const { id, how } = ids[n]!;
      const got = await ask("GET", `${REPORTS}/reports/${encodeURIComponent(id)}`, []);
      // A poll Amazon refused, a 429 among them, is no news: the next round asks again.
      if (!got.ok) { if (stopped()) break; continue; }
      const report = record(got.body) as unknown as Report;
      ids[n] = { id, how, ...(report.processingStatus === undefined ? {} : { status: report.processingStatus }) };
      if (report.processingStatus === "DONE" || report.processingStatus === "FATAL") ends[n] = await fetched(asked, report, how);
      else if (report.processingStatus === "CANCELLED") ends[n] = { state: "cancelled", reportType: asked.reportType, reportId: id };
    }
  }
  return args.reports.map((asked, n) => ends[n] ?? (stopped()
    ? { state: "stopped", reportType: asked.reportType, ...(ids[n] === undefined ? {} : { reportId: ids[n]!.id }) }
    : ids[n] === undefined ? { state: "failed", reportType: asked.reportType, step: "createReport", words: busy.get(asked.reportType) ?? "HTTP 429", status: 429 }
    : { state: "waiting", reportType: asked.reportType, reportId: ids[n]!.id, status: ids[n]!.status ?? "IN_QUEUE", found: foundBy(asked) }));

  /** A done or fatal report's document: asked for, downloaded at once, ungzipped, and left with its record; none where Amazon had no room for the ask. */
  async function fetched(asked: Ask, report: Report, how: "made" | "reused"): Promise<Ended | undefined> {
    const base = { reportType: asked.reportType, reportId: report.reportId };
    const fatal = report.processingStatus === "FATAL";
    if (report.reportDocumentId === undefined) return fatal ? { state: "fatal", ...base, words: "Amazon gave no document saying why" } : { state: "failed", ...base, step: "getReport", words: "DONE with no reportDocumentId" };
    const halted: Ended = { state: "stopped", ...base };
    const document = await ask("GET", `${REPORTS}/documents/${encodeURIComponent(report.reportDocumentId)}`, []);
    // Refused for the rate, it is asked for again at the next round.
    if (!document.ok && document.status === 429) return undefined;
    if (!document.ok) return stopped() ? halted : { state: "failed", ...base, step: "getReportDocument", words: document.words };
    const url = text(record(document.body)["url"]);
    const compression = text(record(document.body)["compressionAlgorithm"]);
    if (url === undefined) return { state: "failed", ...base, step: "getReportDocument", words: "Amazon's answer named no url" };
    let bytes: Buffer;
    try {
      // A document already downloaded when the stop lands is kept: written whole, with its record, and its line says done.
      const got = await download(url);
      if (got === undefined) return halted;
      if (got.status < 200 || got.status > 299) return { state: "failed", ...base, step: "download", words: `the document's host answered HTTP ${got.status}` };
      bytes = compression === "GZIP" ? gunzipSync(got.bytes) : got.bytes;
    } catch (error) {
      if (stopped()) return halted;
      return { state: "failed", ...base, step: "download", words: error instanceof Error ? error.message : String(error) };
    }
    const fetchedAt = ports.now();
    const place = join(tree, "raw", SOURCE, day(fetchedAt));
    await mkdir(place, { recursive: true, mode: 0o700 });
    const name = `${clock(fetchedAt)}Z-report-${cut(asked.reportType)}-${cut(report.reportId)}.${extension(bytes)}`;
    const file = join(place, name);
    try {
      await create(file, bytes);
      await create(`${file}.ask.json`, `${JSON.stringify({
        source: SOURCE, report_type: asked.reportType, report_id: report.reportId, report_document_id: report.reportDocumentId,
        marketplace_ids: report.marketplaceIds ?? asked.marketplaceIds, data_start_time: report.dataStartTime ?? asked.dataStartTime ?? null,
        data_end_time: report.dataEndTime ?? asked.dataEndTime ?? null, report_options: asked.reportOptions ?? null,
        processing_status: report.processingStatus, processing_end_time: report.processingEndTime ?? null, compression: compression ?? null,
        fetched_at: new Date(fetchedAt).toISOString(), bytes: bytes.length, file: name,
      }, null, 2)}\n`);
    } catch (error) { return { state: "failed", ...base, step: "writing the file", words: error instanceof Error ? error.message : String(error) }; }
    const shown = relative(tree, file);
    if (fatal) return { state: "fatal", ...base, words: bytes.toString("utf8").replace(/\s+/g, " ").trim().slice(0, 500), file: shown };
    return {
      state: "done", ...base, how, file: shown, bytes: bytes.length,
      ...(report.createdTime === undefined ? {} : { createdTime: report.createdTime }),
      ...(report.processingEndTime === undefined ? {} : { processingEndTime: report.processingEndTime }),
    };
  }
}

/**
 * A listed report that answers the ask: the same type and marketplaces, no options asked (Amazon's list does not give a report's
 * options), the same dates where dates were asked, else made within the last 30 minutes; a done one before one still being made, the
 * newest first. A report taken for one ask is not taken for another.
 */
export function match(listed: readonly Report[], asked: Ask, now: number, taken: ReadonlySet<string>): Report | undefined {
  if (!told(asked)) return undefined;
  const wanted = [...asked.marketplaceIds].sort().join(",");
  const dated = asked.dataStartTime !== undefined || asked.dataEndTime !== undefined;
  const fits = listed.filter((one) =>
    one.reportType === asked.reportType && !taken.has(one.reportId)
    && [...(one.marketplaceIds ?? [])].sort().join(",") === wanted
    && (dated
      ? (asked.dataStartTime === undefined || same(one.dataStartTime, asked.dataStartTime)) && (asked.dataEndTime === undefined || same(one.dataEndTime, asked.dataEndTime))
      : one.createdTime !== undefined && now - Date.parse(one.createdTime) <= FRESH_MS));
  const rank = (one: Report) => (one.processingStatus === "DONE" ? 0 : 1);
  return [...fits].sort((a, b) => rank(a) - rank(b) || Date.parse(b.createdTime ?? "") - Date.parse(a.createdTime ?? ""))[0];
}

export default function (pi: ExtensionAPI): void {
  const ports: Ports = {
    cx: async (args, signal) => {
      const ran = await pi.exec("cx", [...args], signal === undefined ? {} : { signal });
      return { code: ran.code, stdout: ran.stdout, stderr: ran.stderr };
    },
    fetch: async (url, signal) => {
      const response = await fetch(url, signal === undefined ? {} : { signal });
      return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) };
    },
    now: Date.now,
    sleep: (ms, signal) => new Promise((done, fail) => {
      const timer = setTimeout(done, ms);
      signal?.addEventListener("abort", () => { clearTimeout(timer); fail(signal.reason); }, { once: true });
    }),
    read: (file) => readFile(file, "utf8"),
  };
  // The tenant's tree, where `cx raw` lands its own replies too.
  const tree = process.env["CMX_TENANT_ROOT"] ?? "/tenant";
  const tool = reportTool(ports);
  pi.registerTool({ ...tool, execute: (id, args, signal) => tool.execute(id, args, signal, tree) });
}
