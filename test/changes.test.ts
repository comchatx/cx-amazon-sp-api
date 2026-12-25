import { expect, it, vi } from "vitest";
import load, { ask, open, read, READERS, type Line, type Receipt, type Tools } from "../extensions/changes.js";

const US = "ATVPDKIKX0DER", CA = "A2EUQ1WTGCTBG2", SKU = "GM-ZDPI-9B4E", ASIN = "B071VG5N9D", AT = "2026-12-25T10:00:00.000Z";
const NA = "https://sellingpartnerapi-na.amazon.com";
const money = (value: number) => [{ schedule: [{ value_with_tax: value }] }];
const offer = (more: object, market = US) => ({ marketplace_id: market, currency: market === US ? "USD" : "CAD", audience: "ALL", ...more });
const patch = (value: readonly object[], op = "merge") => ({ productType: "PRODUCT", patches: [{ op, path: "/attributes/purchasable_offer", value }] });
const receipt = (body: unknown, reply: unknown = { sku: SKU, status: "ACCEPTED", submissionId: "f1dc2914", issues: [] }, more: object = {}): Receipt => ({
  record: { origin: NA, method: "PATCH", path: `/listings/2021-08-01/items/A3EXAMPLE/${SKU}`, query: [["marketplaceIds", US]], account: [], fetched_at: AT, http_status: 200, body: { text: JSON.stringify(body) }, ...more },
  reply: () => reply,
});
const tools = (over: Partial<Tools> = {}): Tools => ({ cx: async () => undefined, recent: () => [], record: () => ({ origin: NA, account: [] }), past: [], ...over });
const read1 = (at: string, reply: unknown, more: object = {}): Receipt => ({ record: { origin: NA, account: [], path: "/listings/2021-08-01/items/A3EXAMPLE", http_status: 200, fetched_at: at, ...more }, reply: () => reply });
/** Amazon's published answer for a listing, its price and its minimum as set here. */
const item = (price: number, minimum?: number, issues: readonly object[] = []) => ({
  sku: SKU, summaries: [{ marketplaceId: US, asin: ASIN }], offers: [{ marketplaceId: US, offerType: "B2C", price: { currencyCode: "USD", amount: price.toFixed(2) } }],
  attributes: { purchasable_offer: [offer({ our_price: money(price), ...(minimum === undefined ? {} : { minimum_seller_allowed_price: money(minimum) }) })] }, issues,
});
const SENT = { on: { type: "listing", name: SKU }, store: "A3EXAMPLE", market: US, country: "US", currency: "USD", how: "sent" };
const line = (over: Partial<Line> = {}): Line => ({ kind: "price", ...SENT, to: 24.5, at: AT, receipt: "raw/amazon-sp-api/a", n: 0, ...over }) as Line;

it("reads each price a request sets, in each marketplace, with the marketplace's country", () => {
  const sent = patch([offer({ our_price: money(24.5), minimum_seller_allowed_price: money(20), discounted_price: money(22) }), offer({ our_price: money(31) }, CA), offer({ audience: "B2B", our_price: money(23) })]);
  expect(read(receipt(sent), tools())).toEqual([
    { ...SENT, kind: "price", to: 24.5 }, { ...SENT, kind: "minimum", to: 20 }, { ...SENT, kind: "sale", to: 22 },
    { ...SENT, kind: "price", market: CA, country: "CA", currency: "CAD", to: 31 }, { ...SENT, kind: "business", to: 23 },
  ]);
  expect(read(receipt({ productType: "PRODUCT", attributes: { item_name: [], purchasable_offer: [offer({ our_price: money(24.5) })] } }, undefined, { method: "PUT" }), tools())).toEqual([{ ...SENT, kind: "price", to: 24.5 }]);
  expect(read(receipt(patch([offer({ minimum_seller_allowed_price: null })])), tools())).toEqual([{ ...SENT, kind: "minimum", to: null }]);
  expect(read(receipt(patch([offer({ our_price: money(24.5) })], "delete")), tools())).toEqual([{ ...SENT, kind: "price", to: null }]);
});

it.each<[string, Receipt]>([
  ["a trial", receipt(patch([offer({ our_price: money(1) })]), undefined, { query: [["marketplaceIds", US], ["mode", "VALIDATION_PREVIEW"]] })],
  ["a change of another attribute", receipt({ patches: [{ op: "replace", path: "/attributes/item_name", value: [{ value: "Kettle" }] }] })],
  ["a listing taken down", receipt(undefined, undefined, { method: "DELETE", body: null })],
  ["another API's request", receipt(patch([offer({ our_price: money(1) })]), undefined, { path: "/feeds/2021-06-30/feeds", method: "POST" })],
  ["a record read back", receipt(undefined, undefined, { method: null, path: null, query: null, body: null })],
  ["a body the record could not hold", receipt(undefined, undefined, { body: { text: null } })],
])("reads no price in %s", (_what, one) => { expect(read(one, tools())).toEqual([]); });

it("has Amazon's own words for a price it refused, and none where no reply came", () => {
  const refused = { sku: SKU, status: "INVALID", issues: [{ code: "90000900", message: "Another thing.", severity: "ERROR", attributeNames: ["size"] }, { code: "19037", message: "The price is below the minimum price.", severity: "ERROR", attributeNames: ["purchasable_offer"] }] };
  const sent = patch([offer({ our_price: money(24.5) })]);
  expect(read(receipt(sent, refused), tools())).toMatchObject([{ how: "refused", why: "The price is below the minimum price." }]);
  expect(read(receipt(sent, { errors: [{ code: "QuotaExceeded", message: "You exceeded your quota." }] }, { http_status: 429 }), tools())).toMatchObject([{ how: "refused", why: "You exceeded your quota." }]);
  for (const lost of [receipt(sent, undefined, { http_status: null }), receipt(sent, "a gateway's page", { http_status: 502 })]) expect(read({ ...lost }, tools())).toEqual([{ ...SENT, kind: "price", to: 24.5 }]);
});

it("knows the old value from what was last read or set within the hour, and from nothing else", () => {
  const from = (over: Partial<Tools>, body = patch([offer({ our_price: money(24.5) })])) => read(receipt(body), tools(over)).map((row) => ("from" in row ? row.from : "unknown"));
  const offers = (key: object) => ({ payload: { MarketplaceID: US, ...key, Offers: [{ MyOffer: false, ListingPrice: { Amount: 1 } }, { MyOffer: true, ListingPrice: { CurrencyCode: "USD", Amount: 23.1 } }] } });
  const reads = (...replies: unknown[]) => ({ recent: () => replies.map((reply, n) => read1(`2026-12-25T09:5${9 - n}:00.000Z`, reply)) });
  const before = line({ to: 25, at: "2026-12-25T09:30:00.000Z", how: undefined });
  expect(from({})).toEqual(["unknown"]);
  expect(from(reads(item(26), item(27)))).toEqual([26]);
  expect(from(reads({ items: [{ sku: "OTHER" }, item(26)] }))).toEqual([26]);
  expect(from(reads(offers({ SKU })))).toEqual([23.1]);
  expect(from({ ...reads({ responses: [{ body: offers({ ASIN }) }] }), past: [line({ on: { type: "listing", name: SKU, asin: ASIN }, at: "2026-12-01T00:00:00.000Z" })] })).toEqual([23.1]);
  expect(from(reads(offers({ ASIN: "B0OTHER" })))).toEqual(["unknown"]);
  // A change of our own after the last reading: its value where it is in force, nothing while it is not known to be.
  const early = { recent: () => [read1("2026-12-25T09:10:00.000Z", item(26))] };
  expect(from({ ...early, past: [before] })).toEqual([25]);
  expect(from({ ...early, past: [line({ at: before.at, to: 25 })] })).toEqual(["unknown"]);
  expect(from({ ...early, past: [line({ at: before.at, to: 25, how: "refused" })] })).toEqual([26]);
  expect(from({ past: [line({ at: "2026-12-25T08:30:00.000Z", how: undefined })] })).toEqual(["unknown"]);
  // A minimum Amazon shows none of, and one set to what it was.
  const minimum = patch([offer({ minimum_seller_allowed_price: money(20) })]);
  expect(from(reads(item(26)), minimum)).toEqual([null]);
  expect(from(reads(item(26, 20)), minimum)).toEqual([]);
});

it("asks for a price nobody saw in force, but not for one a later price has taken the place of", () => {
  const later = line({ at: "2026-12-25T10:05:00.000Z", to: 23 }), other = line({ market: CA }), done = line({ how: undefined, on: { type: "listing", name: "MUG" } });
  expect(open([line(), later, other, done])).toEqual([later, other]);
});

it("asks for twenty listings a call, each store and marketplace apart, and says what is in force, refused, and still open", async () => {
  const lines = [
    line(), line({ kind: "minimum", to: 20 }), line({ to: 9, on: { type: "listing", name: "LOW" } }), line({ to: 11, on: { type: "listing", name: "SLOW" } }),
    ...Array.from({ length: 18 }, (_, n) => line({ on: { type: "listing", name: `S${n}` } })), line({ market: CA, to: 31, storeName: "known" }),
  ];
  const cx = vi.fn(async (args: readonly string[]): Promise<unknown> => {
    if (args.includes("/sellers/v1/marketplaceParticipations")) return { payload: [{ marketplace: { id: US }, storeName: "Example Home" }] };
    if (!args.some((one) => one.includes(SKU))) return undefined;
    return { items: [item(24.5, 20), { ...item(12, undefined, [{ code: "19037", message: "Too low.", severity: "ERROR", categories: ["INVALID_PRICE"] }]), sku: "LOW" }, { ...item(12), sku: "SLOW" }] };
  });
  const answers = await ask(lines, tools({ cx, record: (one) => ({ origin: NA, account: one.market === CA ? [["x-cx-store", "ca"]] : [] }) }));
  const on = (name: string) => ({ type: "listing", name, asin: ASIN }), storeName = "Example Home";
  expect(lines.slice(0, 4).map((one) => answers.get(one))).toEqual([
    { how: undefined, on: on(SKU), storeName }, { how: undefined, on: on(SKU), storeName }, { how: "refused", why: "Too low.", on: on("LOW"), storeName }, { on: on("SLOW"), storeName },
  ]);
  expect(answers.size).toBe(4);
  const calls = cx.mock.calls.map(([args]) => args);
  expect(calls.map((args) => [args[args.indexOf("--path") + 1], args.find((one) => one.startsWith("identifiers="))?.split(",").length, args.includes("x-cx-store=ca")])).toEqual([
    ["/sellers/v1/marketplaceParticipations", undefined, false], ["/listings/2021-08-01/items/A3EXAMPLE", 20, false], ["/listings/2021-08-01/items/A3EXAMPLE", 1, false], ["/listings/2021-08-01/items/A3EXAMPLE", 1, true],
  ]);
  expect(calls.every((args) => args.slice(0, 4).join(" ") === `--origin ${NA} --method GET`)).toBe(true);
});

it("hands its reader to cx-sources when that asks, whichever of the two loads first", () => {
  let listener: ((data: unknown) => void) | undefined;
  load({ events: { on: (channel: string, handler: (data: unknown) => void) => { expect(channel).toBe(READERS); listener = handler; return () => undefined; } } } as never);
  const add = vi.fn<(reader: { readonly source: string; readonly kinds: readonly string[] }) => void>();
  listener!({ add });
  expect(add.mock.calls[0]![0]).toMatchObject({ source: "amazon-sp-api", kinds: ["price", "minimum", "maximum", "sale", "business"] });
});

it("takes no other shop's price for this shop's, though the SKU and the marketplace are the same", () => {
  const sent = receipt(patch([offer({ our_price: money(24.5) })])), before = "2026-12-25T09:55:00.000Z", row = { ...SENT, kind: "price", to: 24.5 };
  const after = (more: object, reply: unknown = item(24.5)) => read(sent, tools({ recent: () => [read1(before, reply, more)] }));
  const pricing = { payload: [{ status: "Success", SKU }] }, own = { payload: { SKU, MarketplaceID: US, Offers: [{ MyOffer: true, ListingPrice: { Amount: 24.5 } }] } };
  expect(after({ path: "/listings/2021-08-01/items/A3OTHER" })).toEqual([row]);
  expect(after({ path: `/listings/2021-08-01/items/A3OTHER/${SKU}` })).toEqual([row]);
  // A pricing read names no seller: it is the seller's whose connection asked.
  expect(after({ path: `/products/pricing/v0/listings/${SKU}/offers`, account: [["x-cx-store", "second"]] }, own)).toEqual([row]);
  expect(after({ origin: "https://sellingpartnerapi-eu.amazon.com" })).toEqual([row]);
  expect(after({ http_status: 500 })).toEqual([row]);
  expect(after({}, pricing)).toEqual([row]);
  // This shop's own, read at the price that is sent: nothing changed.
  expect(after({})).toEqual([]);
  expect(after({ path: `/products/pricing/v0/listings/${SKU}/offers` }, own)).toEqual([]);
  // Nor is another shop's ASIN this one's.
  const named = (more: Partial<Line>) => read(sent, tools({ past: [line({ on: { type: "listing", name: SKU, asin: ASIN }, kind: "minimum", ...more })] }))[0]?.on;
  expect(named({ store: "A3OTHER" })).toEqual({ type: "listing", name: SKU });
  expect(named({ market: CA })).toEqual({ type: "listing", name: SKU });
  expect(named({})).toEqual({ type: "listing", name: SKU, asin: ASIN });
});

it("goes on asking for a price after a later one was refused, and not after a later one was sent", () => {
  const first = line({}), later = (how: "sent" | "refused" | undefined) => line({ at: "2026-12-25T10:20:00.000Z", to: 1, how });
  expect(open([first, later("refused")])).toEqual([first]);
  expect(open([first, later("sent")])).toEqual([later("sent")]);
  expect(open([first, later(undefined)])).toEqual([]);
});
