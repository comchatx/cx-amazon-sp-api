---
name: amazon-sp-api
description: The seller's own Amazon selling account through Amazon's Selling Partner API (SP-API) — orders, listings, inventory, reports, feeds, finances and every other operation Amazon's reference lists, read and write, in each region the seller authorised. Use before the first call that reads or changes the seller's own Amazon account. Needs cx-sources; if no cx-sources skill is listed, it is not installed, and the seller installs it in Plugins.
---

Amazon SP-API is an open door through `cx raw`; read cx-sources first. The door carries any method, path, query, header and body to the origin the request names, attaches the seller's token, and lands Amazon's reply as Amazon gave it, at no charge. A refusal `out_of_scope` saying the source has no working connection means no store is connected, not that the plugin is missing: the seller connects one on the Settings (设置) tab of 亚马逊卖家接口 (Amazon SP-API) in Plugins (插件).

```sh
cx raw amazon-sp-api --origin https://sellingpartnerapi-na.amazon.com --method GET --path /orders/2026-01-01/orders --query marketplaceIds=ATVPDKIKX0DER --query createdAfter=2026-10-01T00:00:00Z
```

That is the Orders API's `searchOrders` (2026-01-01), rated 0.0056 requests a second, burst 20, in its model; it takes exactly one of `createdAfter` and `lastUpdatedAfter`. The Orders v0 reads, `/orders/v0/orders` among them, are removed on 2027-03-27.

Amazon's reference: <https://developer-docs.amazon.com/sp-api>, models at <https://github.com/amzn/selling-partner-api-models>.

## Origins and connections

| Production | Sandbox | Region |
|---|---|---|
| `https://sellingpartnerapi-na.amazon.com` | `https://sandbox.sellingpartnerapi-na.amazon.com` | `na` |
| `https://sellingpartnerapi-eu.amazon.com` | `https://sandbox.sellingpartnerapi-eu.amazon.com` | `eu` |
| `https://sellingpartnerapi-fe.amazon.com` | `https://sandbox.sellingpartnerapi-fe.amazon.com` | `fe` |

The platform holds the client pair, `client_id` and `client_secret`, and the seller's connections, each a store, its region and its `refresh_token`; the box holds none. A call goes on its origin region's connection; where the region holds several, `--header x-cx-store=<store>` names one, and Amazon never sees it. Without the client pair or that connection, the door refuses `key_required`, naming what is missing, before anything is sent. A request naming `x-amz-access-token` is refused.

What cx reads from the store is kept in ComChatX's cloud: on cx's computer, and in ComChatX's own copy of each reply, which cx cannot delete and which is deleted with the seller's account. When cx calls a model, the information needed for that call, which can include store data, goes to the model provider. ComChatX keeps the client id, client secret and refresh token encrypted. The developer profile Amazon asks for is the seller's own declaration to Amazon, and how the seller monitors use and how long the seller keeps data, only the seller knows.

## Two headers

- `--header x-cx-restricted-data=<data elements>`: the door gets a restricted-data token for exactly this method and path and sends the call on it; the value is Amazon's data elements, comma-separated, or empty.
- `--header x-cx-grantless-scope=<scope>`: the door sends a grantless call on a token of that scope, Amazon's own string.

A request names at most one; neither reaches Amazon. The Tokens API is the door's own: a `/tokens` path is refused.

## The door

- The door holds no seller id; listing paths carry one, read from a fee estimate's reply.
- A `429` is Amazon's answer: the door adds no wait.
- A `GET` or `HEAD` with a body, `TRACE`, `CONNECT` and `TRACK` are not sent; a path segment `.` or `..` is refused, as is a character outside URL path characters and `%XX` escapes.
- A document URL in a reply is the box's own download or upload; Amazon keeps a report or feed document URL alive for 5 minutes.

## The listings a store has

The Listings Items API's `searchListingsItems` (2021-08-01) lists the seller's listings in the reply itself, each with its `status`: `BUYABLE` where shoppers can buy it. The listings report, `GET_MERCHANT_LISTINGS_ALL_DATA`, can be an hour or more old.

```sh
cx raw amazon-sp-api --origin https://sellingpartnerapi-na.amazon.com --method GET --path /listings/2021-08-01/items/<sellerId> --query marketplaceIds=ATVPDKIKX0DER --query pageSize=20
```

A page holds at most 20; `pagination.nextToken` goes back as `--query pageToken=`. `numberOfResults` counts them all, and at most 1,000 can be paged through; `createdAfter` and `createdBefore` narrow a longer list.

## An offer's minimum price

Amazon keeps a minimum price for an offer, `minimum_seller_allowed_price` in the listing's `purchasable_offer`, one for each marketplace, currency and audience; the product type definition says whether a listing has it. `patchListingsItem`, `PATCH /listings/2021-08-01/items/{sellerId}/{sku}`, with `op: "merge"` changes it alone, and `null` in its place clears it:

```json
{"op":"merge","path":"/attributes/purchasable_offer","value":[{"marketplace_id":"ATVPDKIKX0DER","currency":"USD","audience":"ALL","minimum_seller_allowed_price":[{"schedule":[{"value_with_tax":24}]}]}]}
```

- A price below it fails with issue `19037`, an `ERROR`, and the listing is not updated. `mode=VALIDATION_PREVIEW` returns that issue before anything is changed; it can also come after a request was accepted, so accepted is not yet changed, and `getListingsItem`, the `GET` on the same path, with `includedData=issues` shows it.
- `putListingsItem`, the `PUT` on the same path, "creates a new or fully updates an existing listings item", and Amazon's guide says that existing attributes left out of it may be dropped: one sent with the offer alone removes the listing's bullet points.
- A price set below it by hand in Seller Central can make the listing inactive.
- Whoever may change the price may change or clear it.

## Reports

The tool `amazon_sp_api_report` gets reports: one call takes 1 to 15 reports, each its `reportType`, `marketplaceIds` and, where the type uses them, `dataStartTime`, `dataEndTime` and `reportOptions`, with the `origin` region and, where the region holds several stores, the `store`. It reuses a report Amazon already made or is making, else asks for it, asks again after a `429` while it waits, waits for all of them together, and lands each one done as Amazon gave it under `raw/amazon-sp-api/<date>/`, its record beside it as `<file>.ask.json`. Every request to Amazon's API goes through `cx raw`; each document is then downloaded from the URL Amazon's reply names. It starts no round of polls after 15 minutes, and the round under way then finishes, however long its requests take. A report still being made then is named with its `reportId`. A later call finds it among the first 100 reports `getReports` lists: a dated ask by its dates, an undated one only within 30 minutes of the report's creation; one with non-empty `reportOptions`, and any Sales and Traffic report, is not found, and is read by its `reportId` with `cx raw`, since asking again makes a new one. Once the call is stopped it starts no further request or download; a document already downloaded is kept, and each report not ended is named stopped. A helper has the tool too.

Token steps, rates, reports, roles, scopes and failures: [references/door.md](references/door.md).
