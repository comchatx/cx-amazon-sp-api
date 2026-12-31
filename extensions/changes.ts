import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * What a change of a price looks like at Amazon, for the record of changes cx-sources keeps (its `extensions/changes.ts`, whose types these are,
 * in the parts used here). The two packages meet on pi's event bus alone: neither loads the other's code.
 */
export const READERS = "cx-sources:change-readers:v1";
type Json = { readonly [key: string]: unknown };
export type Row = {
  readonly kind: string; readonly on: { readonly type: "listing"; readonly name: string; readonly asin?: string };
  readonly store?: string; readonly storeName?: string; readonly market?: string; readonly country?: string; readonly currency?: string;
  readonly from?: unknown; readonly to?: unknown; readonly how?: "sent" | "refused" | undefined; readonly why?: string;
};
export type Line = Row & { readonly at: string; readonly receipt: string; readonly n: number };
export type Receipt = { readonly record: Json; readonly reply: () => unknown };
export type Tools = {
  readonly cx: (args: readonly string[]) => Promise<unknown>; readonly recent: (at: string) => Iterable<Receipt>;
  readonly record: (line: Line) => Json; readonly past: readonly Line[];
};

/** Every marketplace on Amazon's list of Marketplace IDs, its country's code beside it: the UK's as ISO writes it, GB. */
const COUNTRY: Readonly<Record<string, string>> = {
  ATVPDKIKX0DER: "US", A2EUQ1WTGCTBG2: "CA", A1AM78C64UM0Y8: "MX", A2Q3Y263D00KWC: "BR", A28R8C7NBKEWEA: "IE", A1RKKUPIHCS9HS: "ES", A1F83G8C2ARO7P: "GB",
  A13V1IB3VIYZZH: "FR", AMEN7PMS3EDWL: "BE", A1805IZSGTT6HS: "NL", A1PA6795UKMFR9: "DE", APJ6JRA9NG5V4: "IT", A2NODRKZP88ZB9: "SE", AE08WJ6YKNBMC: "ZA",
  A1C3SOZRARQ6R3: "PL", ARBP9OOSHTCHU: "EG", A33AVAJ2PDY3EV: "TR", A17E79C6D8DWNP: "SA", A2VIGQ35RCS4UG: "AE", A21TJRUUN4KGV: "IN", A19VAU5U5O7RUS: "SG",
  A39IBJ37TRP1C6: "AU", A1VC38T7YXB528: "JP",
};
const OFFER = "purchasable_offer", ITEM = /^\/listings\/2021-08-01\/items\/([^/]+)\/([^/]+)$/;
const HOUR = 3_600_000;

const list = (value: unknown): readonly Json[] => (Array.isArray(value) ? value.filter((one): one is Json => typeof one === "object" && one !== null) : []);
const of = (value: unknown, key: string): unknown => (typeof value === "object" && value !== null ? (value as Json)[key] : undefined);
const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);
const amount = (value: unknown): number | undefined => { const n = typeof value === "string" && value !== "" ? Number(value) : value; return typeof n === "number" && Number.isFinite(n) ? n : undefined; };
const decoded = (word: string): string => { try { return decodeURIComponent(word); } catch { return word; } };

/** An offer's prices, by the kind a change of each is. The seller's price for businesses is another offer, so another kind. */
const priceKinds = (offer: Json): readonly (readonly [string, unknown])[] => {
  const business = (text(offer["audience"]) ?? "ALL") !== "ALL";
  const names: readonly (readonly [string, string])[] = business ? [["business", "our_price"]]
    : [["price", "our_price"], ["minimum", "minimum_seller_allowed_price"], ["maximum", "maximum_seller_allowed_price"], ["sale", "discounted_price"]];
  return names.filter(([, name]) => name in offer).map(([kind, name]) => [kind, amount(of(list(of(list(offer[name])[0], "schedule"))[0], "value_with_tax")) ?? null] as const);
};

const pairs = (value: unknown): readonly (readonly [string, string])[] => (Array.isArray(value) ? value as readonly (readonly [string, string])[] : []);
const queryOf = (record: Json, name: string): string | undefined => pairs(record["query"]).find(([key]) => key === name)?.[1];

/** The offers a listings request sets, as Amazon's schema writes them; none for a request that sets no offer, or only tries one out. */
function offersSent(record: Json): readonly Json[] {
  if (!ITEM.test(text(record["path"]) ?? "") || queryOf(record, "mode") === "VALIDATION_PREVIEW") return [];
  let body: unknown;
  try { body = JSON.parse(text(of(record["body"], "text")) ?? ""); } catch { return []; }
  if (record["method"] === "PUT") return list(of(of(body, "attributes"), OFFER));
  if (record["method"] !== "PATCH") return [];
  return list(of(body, "patches")).filter((patch) => patch["path"] === `/attributes/${OFFER}`)
    .flatMap((patch) => list(patch["value"]).map((value) => (patch["op"] === "delete" ? { ...value, our_price: null } : value)));
}

/** Amazon's words for an offer it did not take, where a reply has them. */
const refusal = (issues: unknown): string | undefined => {
  const errors = list(issues).filter((one) => one["severity"] === "ERROR");
  const priced = errors.find((one) => (Array.isArray(one["attributeNames"]) && one["attributeNames"].includes(OFFER)) || (Array.isArray(one["categories"]) && one["categories"].includes("INVALID_PRICE")));
  return text(priced?.["message"]);
};

/** A listing's own price and minimum in a marketplace, as a reply of one of Amazon's listings or pricing reads has them. */
function priceIn(reply: unknown, on: Row["on"], market: string): Readonly<Record<string, unknown>> | undefined {
  const items = [...list(of(reply, "items")), ...(typeof reply === "object" && reply !== null ? [reply as Json] : [])].filter((one) => one["sku"] === on.name);
  for (const item of items) {
    const shown = (type: string) => amount(of(list(item["offers"]).find((one) => one["marketplaceId"] === market && one["offerType"] === type)?.["price"], "amount"));
    const set = list(of(item["attributes"], OFFER)).find((one) => one["marketplace_id"] === market && (text(one["audience"]) ?? "ALL") === "ALL");
    const price = shown("B2C"), business = shown("B2B");
    if (price !== undefined || business !== undefined || set !== undefined) {
      return { ...(set === undefined ? {} : { minimum: null, maximum: null, sale: null, ...Object.fromEntries(priceKinds(set)) }), ...(price === undefined ? {} : { price }), ...(business === undefined ? {} : { business }) };
    }
  }
  for (const payload of [of(reply, "payload"), ...list(of(reply, "responses")).map((one) => of(of(one, "body"), "payload"))]) {
    if ((of(payload, "MarketplaceID") ?? of(payload, "marketplaceId")) !== market || (of(payload, "SKU") !== on.name && (on.asin === undefined || of(payload, "ASIN") !== on.asin))) continue;
    const price = amount(of(list(of(payload, "Offers")).find((one) => one["MyOffer"] === true)?.["ListingPrice"], "Amount"));
    if (price !== undefined) return { price };
  }
  return undefined;
}

const same = (a: Row, b: Row): boolean => a.kind === b.kind && a.on.name === b.on.name && a.store === b.store && a.market === b.market;

/** Whether a read was of the shop a change was made in: the same connection at the same region, and, where its path names the seller, that seller. */
function isOfShop(read: Json, change: Json, store: string): boolean {
  const seller = /^\/listings\/2021-08-01\/items\/([^/]+)/.exec(text(read["path"]) ?? "")?.[1], status = read["http_status"];
  return read["origin"] === change["origin"] && JSON.stringify(pairs(read["account"])) === JSON.stringify(pairs(change["account"]))
    && (seller === undefined || decoded(seller) === store) && typeof status === "number" && status < 300;
}

/** The value a change found, where it was read or set within the hour before: the last of the two, and nothing where that one is not known to be in force. */
function found(row: Row, change: Json, tools: Tools): { readonly from?: unknown } {
  const at = change["fetched_at"] as string;
  const own = tools.past.filter((line) => same(line, row) && line.how !== "refused" && line.at <= at && Date.parse(line.at) >= Date.parse(at) - HOUR).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  for (const { record, reply } of tools.recent(at)) {
    if (own !== undefined && (record["fetched_at"] as string) <= own.at) break;
    if (!isOfShop(record, change, row.store ?? "")) continue;
    const read = priceIn(reply(), row.on, row.market ?? "");
    if (read !== undefined && row.kind in read) return { from: read[row.kind] };
  }
  return own === undefined || own.how === "sent" ? {} : { from: own.to };
}

export function read({ record, reply }: Receipt, tools: Tools): readonly Row[] {
  const offers = offersSent(record);
  if (offers.length === 0) return [];
  const [, store, sku] = ITEM.exec(text(record["path"])!)!, status = record["http_status"], answer = reply();
  const refused = of(answer, "status") === "INVALID" || (typeof status === "number" && status >= 400 && status < 500);
  const why = refused ? refusal(of(answer, "issues")) ?? text(list(of(answer, "issues"))[0]?.["message"]) ?? text(list(of(answer, "errors"))[0]?.["message"]) : undefined;
  const storeName = pairs(record["account"]).find(([name]) => name.toLowerCase() === "x-cx-store")?.[1];
  const name = decoded(sku!), past = tools.past;
  return offers.flatMap((offer) => priceKinds(offer).map(([kind, to]): Row => {
    const market = text(offer["marketplace_id"]) ?? queryOf(record, "marketplaceIds")?.split(",")[0], currency = text(offer["currency"]);
    // One SKU can be another listing in another shop, and another ASIN in another marketplace.
    const asin = past.find((line) => line.on.name === name && line.store === decoded(store!) && line.market === market && line.on.asin !== undefined)?.on.asin;
    const row: Row = {
      kind, on: { type: "listing", name, ...(asin === undefined ? {} : { asin }) }, store: decoded(store!), ...(storeName === undefined ? {} : { storeName }),
      ...(market === undefined ? {} : { market }), ...(market === undefined || COUNTRY[market] === undefined ? {} : { country: COUNTRY[market] }), ...(currency === undefined ? {} : { currency }),
    };
    // A price set to what it was is no change, and no line.
    return { ...row, ...found(row, record, tools), to, how: refused ? "refused" : "sent", ...(why === undefined ? {} : { why }) };
  })).filter((row) => !("from" in row) || row.from !== row.to);
}

/** A price nobody has seen in force, unless a later one was sent for the same listing and not refused: Amazon then answers for that one. */
export const open = (lines: readonly Line[]): readonly Line[] =>
  lines.filter((line) => line.how === "sent" && !lines.some((other) => same(other, line) && other.at > line.at && other.how !== "refused"));

const AT_ONCE = 20;

/** Whether each price sent is there now: twenty listings a call, for one store and marketplace. */
export async function ask(lines: readonly Line[], tools: Tools): Promise<ReadonlyMap<Line, Partial<Row>>> {
  const answers = new Map<Line, Partial<Row>>(), calls = new Map<string, Line[]>();
  const doorOf = (line: Line): readonly string[] => { const { origin, account } = tools.record(line); return ["--origin", String(origin), "--method", "GET", ...pairs(account).flatMap(([name, value]) => ["--header", `${name}=${value}`])]; };
  for (const line of lines) {
    if (text(tools.record(line)["origin"]) === undefined) continue;
    const key = JSON.stringify([doorOf(line), line.store, line.market]);
    calls.set(key, [...(calls.get(key) ?? []), line]);
  }
  const names = new Map<string, unknown>();
  for (const [key, asked] of calls) {
    const [{ store, market }] = asked as [Line], door = (JSON.parse(key) as [readonly string[]])[0];
    if (store === undefined || market === undefined) continue;
    if (asked.some((line) => line.storeName === undefined) && !names.has(JSON.stringify(door))) names.set(JSON.stringify(door), await tools.cx([...door, "--path", "/sellers/v1/marketplaceParticipations"]));
    const storeName = text(list(of(names.get(JSON.stringify(door)), "payload")).find((one) => of(one["marketplace"], "id") === market)?.["storeName"]);
    const skus = [...new Set(asked.map((line) => line.on.name))];
    for (let n = 0; n < skus.length; n += AT_ONCE) {
      const some = skus.slice(n, n + AT_ONCE);
      const reply = await tools.cx([...door, "--path", `/listings/2021-08-01/items/${encodeURIComponent(store)}`, "--query", `marketplaceIds=${market}`, "--query", "identifiersType=SKU",
        "--query", `identifiers=${some.join(",")}`, "--query", "includedData=summaries,attributes,offers,issues", "--query", `pageSize=${AT_ONCE}`]);
      for (const line of asked.filter((one) => some.includes(one.on.name))) {
        const item = list(of(reply, "items")).find((one) => one["sku"] === line.on.name);
        if (item === undefined) continue;
        const now = priceIn(item, line.on, market), asin = text(list(item["summaries"]).find((one) => one["marketplaceId"] === market)?.["asin"]), why = refusal(item["issues"]);
        const outcome: Partial<Row> = now !== undefined && line.kind in now && now[line.kind] === line.to ? { how: undefined } : why === undefined ? {} : { how: "refused", why };
        const known: Partial<Row> = { ...outcome, ...(asin === undefined ? {} : { on: { ...line.on, asin } }), ...(storeName === undefined || line.storeName !== undefined ? {} : { storeName }) };
        if (Object.keys(known).length > 0) answers.set(line, known);
      }
    }
  }
  return answers;
}

export default function (pi: ExtensionAPI): void {
  pi.events.on(READERS, (data) => { (data as { readonly add: (reader: unknown) => void }).add({ source: "amazon-sp-api", kinds: ["price", "minimum", "maximum", "sale", "business"], read, open, ask }); });
}
