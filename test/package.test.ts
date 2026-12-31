import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { pi: unknown; files: unknown; comchatx: { name: string; nameZh: string; skills: Record<string, unknown>; prompts: Record<string, unknown> } };
const scratches: string[] = [];
afterEach(() => { for (const scratch of scratches.splice(0)) rmSync(scratch, { recursive: true, force: true }); });

const walk = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]));

it("the pinned pi lists the package's skills and templates as its manifest names them, with nothing it could not read", async () => {
  const home = mkdtempSync(join(tmpdir(), "pi-package-"));
  scratches.push(home);
  const agentDir = join(home, "agent");
  const cwd = join(home, "project");
  for (const directory of [agentDir, cwd]) mkdirSync(directory);
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProjectTrust: "always", packages: [ROOT] }));
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir) });
  await loader.reload();
  const { skills, diagnostics } = loader.getSkills();
  expect(diagnostics).toEqual([]);
  expect(manifest.pi).toEqual({ skills: ["./skills"], prompts: ["./prompts"], extensions: ["./extensions/changes.ts", "./extensions/report.ts"] });
  // Its extensions load in the pinned pi, and one registers the report tool, which a helper's session loads as well.
  const { extensions, errors } = loader.getExtensions();
  expect(errors).toEqual([]);
  expect(extensions.flatMap((extension) => [...extension.tools.keys()])).toEqual(["amazon_sp_api_report"]);
  // The Plugins page names a package's skills from its `comchatx` field alone.
  expect(skills.map((skill) => skill.name).sort()).toEqual(Object.keys(manifest.comchatx.skills).sort());
  for (const skill of skills) expect(skill.description.trim(), skill.name).not.toBe("");
  // Its Try it cards are its templates, each named in the field for its Chinese, each with words pi reads from its front matter.
  const { prompts, diagnostics: unread } = loader.getPrompts();
  expect(unread).toEqual([]);
  expect(prompts.map((prompt) => prompt.name).sort()).toEqual(Object.keys(manifest.comchatx.prompts).sort());
  for (const prompt of prompts) expect(prompt.description.trim(), prompt.name).not.toBe("");
});

it("ships its skills, its templates, its extensions, its page, its READMEs and its license, and nothing else", () => {
  type Packed = { files: { path: string }[] };
  // npm 11 answers a list of packs and npm 12 an object keyed by the package's name.
  const answer = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: ROOT, encoding: "utf8" })) as Packed[] | Record<string, Packed>;
  const packed = Array.isArray(answer) ? answer : Object.values(answer);
  const shipped = ["skills", "prompts", "extensions", "page"].flatMap((directory) => walk(join(ROOT, directory)).map((path) => relative(ROOT, path)));
  expect(packed[0]!.files.map((file) => file.path).sort()).toEqual(["LICENSE", "README.md", "README.zh-CN.md", "package.json", ...shipped].sort());
  expect(manifest.files).toEqual(["skills", "prompts", "extensions", "page", "README.zh-CN.md"]);
});

const SKILL = readFileSync(join(ROOT, "skills", "amazon-sp-api", "SKILL.md"), "utf8");
const DOOR = readFileSync(join(ROOT, "skills", "amazon-sp-api", "references", "door.md"), "utf8");

it("says a refusal for no working connection means no store is connected, naming the plugin by both its names", () => {
  const sentence = SKILL.split("\n")[5]!;
  expect(sentence).not.toMatch(/If Amazon SP-API is off, the seller turns its plugin on in Plugins\./);
  expect(sentence).toMatch(/A refusal `out_of_scope` saying the source has no working connection means no store is connected, not that the plugin is missing/);
  expect(sentence).toContain(`${manifest.comchatx.nameZh} (${manifest.comchatx.name})`);
});

it("names, beside the connections, the file with the developer profile's text, whose every open place is a visible blank", () => {
  expect(SKILL.split("## Origins and connections")[1]!.split("\n## ")[0]).toContain("[developer-profile.md](developer-profile.md)");
  const text = /```text\n([\s\S]+?)\n```/.exec(readFileSync(join(ROOT, "skills/amazon-sp-api/developer-profile.md"), "utf8"))![1]!;
  expect(text.split("\n\n").map((part) => part.split("\n")[0])).toEqual(["Use cases", "Who processes the data", "Security"]);
  expect([...text.matchAll(/\[([A-Z ]+): [^\]]+\]/g)].map((one) => one[1])).toEqual(["FILL IN", "FILL IN", "CHOOSE", "CHOOSE", "CHOOSE", "FILL IN", "CHOOSE", "FILL IN", "FILL IN", "FILL IN", "FILL IN"]);
  expect(text.replace(/\[(?:FILL IN|CHOOSE): [^\]]+\]/g, "")).not.toMatch(/[[\]*]/);
});
it("names the five roles the developer application needs, Amazon Fulfillment among them", () => {
  const listed = /needs (\w+) roles: ([^.]+)\./.exec(DOOR);
  expect(listed?.[1]).toBe("five");
  expect(listed![2]!.replace(/, and |, /g, "|").split("|")).toEqual(["Product Listing", "Pricing", "Brand Analytics", "Finance and Accounting", "Amazon Fulfillment"]);
});

it("reads orders in its example with Orders 2026-01-01 searchOrders, not the v0 reads Amazon removes", () => {
  const example = /```sh\n(.+)\n```/.exec(SKILL)![1]!;
  expect(/--path (\S+)/.exec(example)![1]).toBe("/orders/2026-01-01/orders");
  expect(SKILL).not.toMatch(/--path \/orders\/v0\//);
});

it("states Amazon's own qualifications: grantless operations outside the seller and application rate, the datasets' roles as Amazon corrected them, and the Outbound operation Product Listing opens too", () => {
  expect(DOOR).toMatch(/most operations are rated for each seller and application, grantless operations being the exception/);
  expect(DOOR).not.toMatch(/rates each operation by a token bucket for each seller and application/);
  expect(DOOR).toMatch(/The Usage Plans and Rate Limits page states no `Retry-After` header\./);
  expect(DOOR).toMatch(/the Economics dataset needs Selling Partner Insights/);
  expect(DOOR).not.toMatch(/Brand Analytics for each dataset/);
  expect(DOOR).toMatch(/except `cancelFulfillmentOrder`, `PUT \/fba\/outbound\/2020-07-01\/fulfillmentOrders\/\{sellerFulfillmentOrderId\}\/cancel`, which that page names for Product Listing as well/);
});

it("gives each of the five Brand Analytics report types Amazon lists its own entry, and marks what was observed but not stated by Amazon", () => {
  const section = /## Brand Analytics reports\n([\s\S]*?)\n## /.exec(DOOR)![1]!;
  const entries = section.match(/^- `GET_BRAND_ANALYTICS_[A-Z_]+_REPORT`/gm)!.map((entry) => entry.slice(3, -1));
  expect(entries).toEqual(["GET_BRAND_ANALYTICS_SEARCH_QUERY_PERFORMANCE_REPORT", "GET_BRAND_ANALYTICS_SEARCH_CATALOG_PERFORMANCE_REPORT", "GET_BRAND_ANALYTICS_SEARCH_TERMS_REPORT", "GET_BRAND_ANALYTICS_REPEAT_PURCHASE_REPORT", "GET_BRAND_ANALYTICS_MARKET_BASKET_REPORT"]);
  const [stated, observed] = section.split("not stated by Amazon:\n");
  expect(observed).toMatch(/`DAY` or `YEAR`/);
  expect(observed).toMatch(/about 35 minutes/);
  expect(stated).not.toMatch(/35 minutes|`YEAR`/);
});

const HOLDS = { removedWith: ["names"], sells: ["places"] };

it("declares its source in the shape the platform's catalogue reads: each field's label under `label`, each line in English and Chinese", () => {
  const source = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { comchatx: { source: { fields: Record<string, Record<string, unknown>>; lines: Record<string, unknown>; regions: Record<string, unknown> } } }).comchatx.source;
  const words = (value: unknown): boolean => typeof value === "object" && value !== null && Object.keys(value).sort().join() === "en,zh"
    && Object.values(value).every((one) => typeof one === "string" && one.length > 0);
  expect(Object.keys(source.fields)).toEqual(["client_id", "client_secret", "refresh_token"]);
  for (const [field, declared] of Object.entries(source.fields)) {
    // The catalogue reads `label` and `help` under a field and nothing else: a field declared otherwise drops the whole source.
    expect(Object.keys(declared).every((key) => key === "label" || key === "help"), field).toBe(true);
    expect(words(declared["label"]), field).toBe(true);
  }
  expect(Object.keys(source.lines)).toEqual(["add", "removedWith", "connect", "canChange", "rows", "checking", "sells", "foundNone", "connected", "refused", "none", "ended", "notTaken", "kept", "notYet"]);
  for (const [place, line] of Object.entries(source.lines)) expect(words(line), place).toBe(true);
  // The catalogue fills a line's one placeholder and refuses a line that holds any other: "Sells in {places}" holds its places once in each language.
  const holds = (line: unknown): readonly string[] => Object.values(line as Record<string, string>).map((said) => [...said.matchAll(/\{([a-z]+)\}/g)].map((one) => one[1]).join());
  expect(Object.fromEntries(Object.entries(source.lines).map(([place, line]) => [place, [...new Set(holds(line))]]).filter(([, held]) => (held as string[]).join() !== ""))).toEqual(HOLDS);
  // Amazon's three regions, each named in English and Chinese, in the door's order.
  expect(Object.keys(source.regions)).toEqual(["na", "eu", "fe"]);
  for (const [region, named] of Object.entries(source.regions)) expect(words(named), region).toBe(true);
});

it("gives the form for a new Client secret its sentences and Amazon's page on rotating one", () => {
  const { source } = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { comchatx: { source: { help: string; renew?: string; lines: Record<string, unknown> } } }).comchatx;
  expect([source.renew, source.help]).toEqual(["https://developer-docs.amazon/sp-api/docs/rotating-your-apps-lwa-credentials", "https://developer-docs.amazon/sp-api/docs/self-authorization"]);
  expect(["ended", "notTaken", "kept", "notYet"].map((line) => source.lines[line])).toEqual([
    { en: "Amazon no longer accepts this Client secret.", zh: "亚马逊已不接受这个 Client secret。" },
    { en: "Amazon did not accept this Client secret.", zh: "亚马逊没有通过这个 Client secret。" },
    { en: "Amazon did not accept this Client secret. The old one is still in use.", zh: "亚马逊没有通过这个 Client secret，原来的仍在使用。" },
    { en: "Client secret replaced. Amazon may take a few minutes to accept it.", zh: "Client secret 已更换，亚马逊可能几分钟后才接受。" },
  ]);
});

it("says how long the old client secret works after a rotation, as Amazon does, and where the new one goes", () => {
  const part = /## Grantless scopes\n([\s\S]*?)\n## /.exec(DOOR)![1]!;
  expect(part).toContain("works for up to seven days, in some cases not at all");
  expect(part).toContain("插件 › 我的 › 亚马逊卖家接口 › 设置 › 更换 Client secret");
  expect(part).not.toContain("ends every connection");
});

it("opens the door's Reports with what the report tool does, the Reports API's own facts after it", () => {
  const reports = DOOR.slice(DOOR.indexOf("## Reports\n"));
  expect(reports.indexOf("What `amazon_sp_api_report` does with the Reports API's facts below:")).toBeGreaterThan(0);
  expect(reports.indexOf("What `amazon_sp_api_report` does with the Reports API's facts below:")).toBeLessThan(reports.indexOf("The Reports API's own facts"));
});

it("names the call that lists a store's listings, as Amazon's model has it: its path, its page, its limit, and the report that can be older", () => {
  const listings = SKILL.slice(SKILL.indexOf("## The listings a store has\n"), SKILL.indexOf("## Reports\n"));
  // models/listings-items-api-model/listingsItems_2021-08-01.json: pageSize's maximum is 20; "the maximum number of items (SKUs) that can be returned and paged through is 1000".
  const example = /```sh\n(.+)\n```/.exec(listings)![1]!;
  expect(/--path (\S+)/.exec(example)![1]).toBe("/listings/2021-08-01/items/<sellerId>");
  expect([...example.matchAll(/--query (\w+)=/g)].map((one) => one[1])).toEqual(["marketplaceIds", "pageSize"]);
  for (const said of ["`searchListingsItems` (2021-08-01)", "`BUYABLE`", "A page holds at most 20", "at most 1,000 can be paged through", "`GET_MERCHANT_LISTINGS_ALL_DATA`, can be an hour or more old"]) expect(listings).toContain(said);
});

it("the skill says how Amazon keeps an offer's minimum price, that accepted is not changed, and that it is no lock; its example is a patch as Amazon takes one", () => {
  const part = SKILL.slice(SKILL.indexOf("## An offer's minimum price\n"), SKILL.indexOf("## Reports\n"));
  for (const said of ["one for each marketplace, currency and audience", "the product type definition says whether a listing has it", "issue `19037`, an `ERROR`", "accepted is not yet changed", "can make the listing inactive", "Whoever may change the price may change or clear it."]) expect(part).toContain(said);
  // Each operation with its method and path, and Amazon's own words for the PUT: a price sent so could cost the seller the rest of the listing.
  for (const said of ['`patchListingsItem`, `PATCH /listings/2021-08-01/items/{sellerId}/{sku}`, with `op: "merge"`', "`putListingsItem`, the `PUT` on the same path, \"creates a new or fully updates an existing listings item\"", "existing attributes left out of it may be dropped"]) expect(part).toContain(said);
  const [offer, ...more] = (JSON.parse(/```json\n(.+)\n```/.exec(part)![1]!) as { value: Record<string, unknown>[] }).value;
  expect([more.length, Object.keys(offer!)]).toEqual([0, ["marketplace_id", "currency", "audience", "minimum_seller_allowed_price"]]);
});

it("needs the board and declares its tab, the same one in each of the two Amazon packages, whose page places cx-sources' part", () => {
  const field = manifest.comchatx as unknown as Record<string, unknown>;
  expect(field["builds"]).toContain("@comchatx/cx-board");
  expect(field["board"]).toEqual({ tab: "store-changes", page: "page/changes.html", name: { zh: "cx 的更改", en: "Changes by cx" } });
  expect(readFileSync(join(ROOT, "page/changes.html"), "utf8")).toContain("<cx-sources-changes></cx-sources-changes>");
});
