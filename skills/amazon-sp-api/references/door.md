# The Amazon SP-API door

## Token steps

Every call begins with a token trade at Amazon's login endpoint; the door remembers no token between calls.

| Call | The door's own steps before the request |
|---|---|
| Ordinary | Trades the connection's refresh token for an access token. |
| Restricted (`x-cx-restricted-data`) | The same trade, then one call to that origin's `/tokens/2021-03-01/restrictedDataToken` for exactly the request's method and path. |
| Grantless (`x-cx-grantless-scope`) | Trades the client pair for a token of the named scope. The gate still refuses `key_required` unless a connection for that origin's region is saved. |

A step whose failure the door returns — Amazon refused it or handed out no token, or the step returned no status — ends the call as `failed`. A step returns a status when its reply ended or ran past 64 KiB, and none when no reply came, the body broke off, or the runtime refused the reply — a redirect, a 407 or a 421. Where it returned one, the step, its status and Amazon's own words, if a reply that ended within 64 KiB said any, are under the line. A change's line reads `nothing of this PATCH was sent: a call of the Amazon-SP-API adapter's own, made before it, failed`, with the request's own method. A read's line reads `the source answered with a failure` where the step returned a status and `provider_unavailable` where it returned none. A step's reply is kept nowhere.

## Restricted data

The data elements Amazon's Tokens model names are `buyerInfo`, `shippingAddress` and `buyerTaxInformation`. Its `method` values are `GET`, `PUT`, `POST` and `DELETE`; the door sends the request's method as written. Amazon's stated rate for the Tokens API is 1 request a second, burst 10, and each restricted call spends one (`models/tokens-api-model/tokens_2021-03-01.json:33` in <https://github.com/amzn/selling-partner-api-models> at commit `3677bb9d96f4450e6843f1f8207005e925d5c867`).

The Tokens API is the door's own step, and its reply is kept nowhere. A request whose first path segment is `tokens`, in any letter case, is refused `out_of_scope` before a key is read: `the Tokens API is the door's own: a request that needs a restricted-data token names the x-cx-restricted-data header, and the door asks Amazon for the token`. A first path segment that is not plain letters and digits is refused the same way, as every path in Amazon's models begins with one: `a path begins with a slash and a first segment of plain letters and digits, as every path of the Selling Partner API does`.

## Grantless scopes

Amazon's developer page lists three scopes for a client-credentials trade: `sellingpartnerapi::notifications`, `sellingpartnerapi::client_credential:rotation` and `sellingpartnerapi::shipments:track`. After a rotation the new client secret arrives on the developer application's own queue, never in the reply. The old one then works for up to seven days, in some cases not at all; after that Amazon refuses every connection until the new one is saved in 插件 › 我的 › 亚马逊卖家接口 › 设置 › 更换 Client secret.

## The request and the reply

- The door composes no `content-type`: a body goes with the headers the request names.
- The door percent-encodes each `--query` name and value, so a value already encoded is encoded twice.
- The door sends its own `user-agent` when the request names none; one the request names goes as written.
- A reply outside 2xx that the door returns lands with its status, its headers and as much of its body as came, and the call ends `failed`, exit 1: the line reads `the source answered HTTP 403`, with the status and the reply's opening under it; a returned `429` is `provider_rate_limit`. A redirect is followed nowhere and nothing of it lands: a read ends `failed`, a change reads `sent, outcome unknown`. `x-amzn-RequestId` and `x-amzn-RateLimit-Limit` are among the receipt's headers.
- A reply cut short ends `failed`, exit 1, whatever its status: the bytes that came land, and the line ends `reply cut short`. Where a 2xx reply broke off, Amazon had answered 2xx: the line reads `the source answered HTTP 200`, with `HTTP 200: the reply broke off after 86 bytes` under it, the status and the count of bytes kept.
- A step or a reply that stalls past the gate's wait is not returned: the call keeps the gate's own ending, in the gate's words, as it does where the door throws. Stalled, a change with no reply begun reads `sent, outcome unknown`, one whose step stalled among them, though that request never left; a read ends `failed`; and a reply whose head arrived ends `failed (provider_unavailable)`, a `429` too: the line is the gate's sentence and then the status, as `HTTP 429`, which `--json` holds as `http_status`.
- A reply and a failure's words land as Amazon wrote them, a token in them included; of a reply's headers, those that carry authority — cookies and authentication challenges — are left out.
- The box keeps an ask's attempt open until it has recorded how it ended: a reply's landing, or an ending with nothing to land. Until then an identical ask is the same attempt: two in flight together are one call to Amazon, and one asked again after a landing that went unrecorded is answered the first reply where the gate kept it, under the same `request_id`, with nothing traded or sent. After that an identical ask is a new call, and a change asked twice is sent twice.
- Amazon's rates are per operation and stated in each model; the door adds no wait, keeps no schedule and retries nothing of its own. Amazon rates each operation by a token bucket: most operations are rated for each seller and application, grantless operations being the exception, more than one limit can apply to one operation, the first reached deciding, and the rate a seller is given can be above the model's. A `429` is Amazon's answer that the operation's rate is spent; Amazon calls it retry-able, says repeated throttled requests need a back-off, and that a few transient `429`s happen whatever the caller does. The Usage Plans and Rate Limits page states no `Retry-After` header. `x-amzn-RateLimit-Limit`, when present, is the rate applied to the operation; Amazon sends it on 2xx, 400 and 404 replies and says not to depend on it being there (Usage Plans and Rate Limits).

## Paths and the seller's own id

A path is one a model's `paths` lists, never a guess: the Sellers API has two, `GET /sellers/v1/marketplaceParticipations` and `GET /sellers/v1/account`, and neither reply carries a seller id (`models/sellers-api-model/sellers.json`). Catalogue items are at `/catalog/2022-04-01/items` and `/catalog/2022-04-01/items/{asin}` (`models/catalog-items-api-model/catalogItems_2022-04-01.json`).

The seller's own id comes from Amazon and is never asked of the seller. Before a path that carries `{sellerId}`, read it once from a fee estimate's reply: `POST /products/fees/v0/items/{Asin}/feesEstimate`, for an ASIN the seller lists, answers it at `payload.FeesEstimateResult.FeesEstimateIdentifier.SellerId` (`models/product-fees-api-model/productFeesV0.json`).

An id in a path is one read from a reply or named by the seller, never one made up.

`getPricing`, `GET /products/pricing/v0/price`, requires `MarketplaceId` and `ItemType`, `Asin` or `Sku`, with up to twenty `Asins` or `Skus` to match (`models/product-pricing-api-model/productPricingV0.json`). Its model documents a `400` for missing or invalid parameters, yet a query with `ItemType` left out or naming another value was answered `404` `NotFound`, "The requested resource doesn't exist.", on a live store on 2026-10-14: that 404 says the query was written wrong, not that the item is missing.

`getFeaturedOfferExpectedPriceBatch`, `POST /batches/products/pricing/2022-05-01/offer/featuredOfferExpectedPrice`, answers up to 40 of the seller's SKUs in one request. Amazon's default is 0.033 requests per second (about one every 30 seconds), burst 1. Each entry in `requests` holds `uri` `/products/pricing/2022-05-01/offer/featuredOfferExpectedPrice`, `method` `GET`, `marketplaceId` and `sku` (`models/product-pricing-api-model/productPricing_2022-05-01.json`).

## Reports

What `amazon_sp_api_report` does with the Reports API's facts below:

- One `getReports` for every ten types asked lists the reports already made or being made (`IN_QUEUE`, `IN_PROGRESS`, `DONE`). One with the same type and marketplaces is reused where the dates asked are its dates, or, where no dates are asked, where it was created in the last 30 minutes. A done one comes before one still being made, the newest first. A report asked with non-empty `reportOptions` is always asked for anew, since the list does not say a report's options; `{}` is no options. Only the first page `getReports` answers, 100 reports, is read.
- The rest are asked for with `createReport`. The tool polls `getReport` for all of them every 15 seconds, the first time 5 seconds after asking; a refused poll, a `429` among them, is asked again the next round.
- A `DONE` report's document is asked for with `getReportDocument` and downloaded at once from its URL, ungzipped where it is `GZIP`, and kept as it came: `.json` or `.xml` where its bytes start so, else `.txt`, Amazon's tab-separated flat file. A `FATAL` report's document, where it has one, is kept the same way and its words are the line. `CANCELLED` is a report Amazon did not make, as when there was no data.
- Every reply the call's requests got lands in one folder for the call, `raw/amazon-sp-api/<date>/report-<time>Z/`.

The Reports API's own facts (`models/reports-api-model/reports_2021-06-30.json`; Amazon's Reports API guide):

- `createReport`, `POST /reports/2021-06-30/reports`, takes `reportType` and `marketplaceIds`, both required, and `dataStartTime`, `dataEndTime` and `reportOptions` where the type uses them; it answers a `reportId`. Rate 0.0167 a second, burst 15.
- `getReport`, `GET /reports/2021-06-30/reports/{reportId}`, answers its `processingStatus`. `IN_QUEUE` and `IN_PROGRESS` have not ended. `DONE` carries a `reportDocumentId`. `FATAL` might carry one, whose document says why the report stopped. `CANCELLED` is a report cancelled before it started, or one Amazon cancelled because it had no data. Rate 2 a second, burst 15.
- `getReportDocument`, `GET /reports/2021-06-30/documents/{reportDocumentId}`, answers the document's `url` and, where the contents are compressed, `compressionAlgorithm`, `GZIP`. Rate 0.0167 a second, burst 15.
- `getReports`, `GET /reports/2021-06-30/reports`, lists reports already made; it takes `reportTypes` or a `nextToken`. Each names its type and, where it has them, its marketplaces, dates and `reportDocumentId`, so a report already made that answers the question is read with no `createReport`. Rate 0.0222 a second, burst 10. `cancelReport`, `DELETE /reports/2021-06-30/reports/{reportId}`, cancels a report still `IN_QUEUE`.
- A report is kept at most 90 days, and `getReport` serves only those created within the last 90 days. A document URL expires after 5 minutes (below).
- Amazon makes a near real-time FBA report again at most once in 30 minutes, the four All Orders reports excepted, and a daily one at most once in four hours. Some types limit requests too: `GET_AMAZON_FULFILLED_SHIPMENTS_DATA_GENERAL` 12 in 8 hours for the seller's account, Seller Central's included, and `GET_FBA_ESTIMATED_FBA_FEES_TXT_DATA` one a day (FBA Reports).
- Settlement reports cannot be requested or scheduled: Amazon schedules them, and `getReports` finds them. `GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2` is the settlement report that stays, role Finance and Accounting; `GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE` and `GET_V2_SETTLEMENT_REPORT_DATA_XML` are removed on 2026-11-11 (Settlement Reports; SP-API Deprecation Schedule).

Other money reports, by role (Payment Reports; Tax Reports; Role Mappings for SP-API Types):

- Finance and Accounting: `GET_DATE_RANGE_FINANCIAL_HOLDS_DATA`, the Deferred Transaction Report, the transactions deferred at that moment, up to 10 years in one report; the Reports API retrieves it only once it has been requested in Seller Central's Payments Reports Repository. `GET_REFERRAL_FEE_PREVIEW_REPORT`, asked for at most once in 24 hours (Inventory Reports).
- Amazon Fulfillment or Pricing: `GET_FBA_STORAGE_FEE_CHARGES_DATA`, `GET_FBA_FULFILLMENT_LONGTERM_STORAGE_FEE_CHARGES_DATA`, `GET_FBA_ESTIMATED_FBA_FEES_TXT_DATA` and `GET_FBA_REIMBURSEMENTS_DATA`.
- VAT, GST MTR and US sales-tax reports need a restricted tax role, outside the five below (Tax Reports).

The report types the seller's questions come to:

- `GET_MERCHANT_LISTINGS_ALL_DATA`: the seller's listings. One asked for within the hour of another is answered with the same document.
- `GET_SALES_AND_TRAFFIC_REPORT`: sales and traffic.
- `GET_BRAND_ANALYTICS_SEARCH_QUERY_PERFORMANCE_REPORT`, the Search Query Performance (SQP) report, and the other Brand Analytics reports: below.

## Brand Analytics reports

Amazon's *Analytics Reports* page (https://developer-docs.amazon/sp-api/docs/report-type-values-analytics.md) lists five Brand Analytics report types and, for four of them, the stores each covers. Each type's fields and their definitions are in its schema, `schemas/reports/` in `amzn/selling-partner-api-models`, which the page names. The page's own words are "Requested/scheduled: This report can only be requested" and "Report output type: JSON", for each of the five.

What the five share (Analytics Reports; the five schemas; Role Mappings for SP-API Types):

- The role is Brand Analytics, the one role Role Mappings for SP-API Types names for each, and the seller is registered in Amazon Brand Registry.
- `reportOptions.reportPeriod` is required. `dataStartTime` and `dataEndTime` are the first and last day of a period, a week running Sunday to Saturday; Amazon ignores the time. The SQP, Search Catalog Performance and Market Basket schemas say other dates end the report `FATAL`.
- A report covers one marketplace: the SQP, Search Catalog Performance, Repeat Purchase and Market Basket schemas say more than one in `marketplaceIds` fails the report.
- A period's data is "generally available in Brand Analytics within 72 hours of the close of a given period" (Seller Central help, *Brand Analytics*). The Market Basket and Repeat Purchase help pages each say "The report retains three years of data"; no page gives a depth for SQP or Search Catalog Performance.

Each type:

- `GET_BRAND_ANALYTICS_SEARCH_QUERY_PERFORMANCE_REPORT` (SQP), for sellers only. `reportOptions.asin` is required, a space-separated list of ASINs of at most 200 characters, and `reportOptions.reportPeriod` is `WEEK`, `MONTH` or `QUARTER`; a request covers one period. A row is one ASIN, one query and one period, under `dataByAsin`; there is no brand row. The query's totals (`searchQueryVolume`, `totalQueryImpressionCount`, `totalClickCount`, `totalCartAddCount`, `totalPurchaseCount`) are the same in each ASIN's row, and each `asin…Share` is the ASIN's fraction of the query's total at that stage. `totalClickRate`, `totalCartAddRate` and `totalPurchaseRate` are divided by `searchQueryVolume`. `searchQueryScore` is the query's rank for the ASIN, 1 the highest. The delivery-speed counts are the query's, for any ASIN, at click, cart add and purchase. The queries are the top ones by "overall performance in search results", and the counts "includes organic and Sponsored Products originating from the search results page for all customers. It excludes traffic from widgets on the search page" (Seller Central help, *Search Query Performance dashboard*); no field separates paid from organic, and no page says whether Sponsored Brands or Sponsored Display are counted. The dashboard's Brand view, at most 1,000 queries, is Seller Central's, not the report's.
- `GET_BRAND_ANALYTICS_SEARCH_CATALOG_PERFORMANCE_REPORT`, for sellers only. `reportOptions.asins` is optional, at most 200 characters; without it, the report covers every ASIN the seller is brand owner for. `reportPeriod` is `WEEK`, `MONTH` or `QUARTER`, and a request covers one period. A row is one ASIN across all queries for one period, with impressions, clicks, cart adds and purchases, each split by same-, one- and two-day delivery message, `searchTrafficSales`, and median prices. `clickRate` is clicks over impressions and `conversionRate` purchases over clicks; "Impressions include sponsored search results". "Each metric value includes organic and Sponsored Products originating from the search results page for all customers. It excludes traffic from widgets on the search page" (Seller Central help, *Search Catalog Performance Dashboard*, https://sellercentral.amazon.com/help/hub/reference/external/GSWQU4LQSP2JH75Z, read 2026-12-02). It has no query totals and no shares.
- `GET_BRAND_ANALYTICS_SEARCH_TERMS_REPORT`, for sellers and vendors who are also a brand representative. `reportPeriod` is `DAY`, `WEEK`, `MONTH` or `QUARTER`, and a request covers one period. A row is a department and search term with its `searchFrequencyRank`, a rank by how often it is searched, and one of the most-clicked ASINs, with `clickShareRank`, `clickShare` and `conversionShare`, fractions of the term's clicks and conversions in the department. Amazon limits the report to "approximately 12 million items", which "may cause this report to differ from other reporting".
- `GET_BRAND_ANALYTICS_REPEAT_PURCHASE_REPORT`, for sellers and vendors. `reportPeriod` is `WEEK`, `MONTH` or `QUARTER`, and a request may cover several periods. A row is one of the seller's ASINs with `orders`, `uniqueCustomers`, `repeatCustomersPctTotal`, `repeatPurchaseRevenue` ("Returns are not reflected") and `repeatPurchaseRevenuePctTotal`.
- `GET_BRAND_ANALYTICS_MARKET_BASKET_REPORT`, for sellers and vendors. `reportPeriod` is `DAY`, `WEEK`, `MONTH` or `QUARTER`, and a request may cover several periods. A row is one of the seller's ASINs with a `purchasedWithAsin` bought in the same order, which may be outside the seller's catalogue, its `purchasedWithRank` and its `combinationPct`.

Amazon's SQP and Search Catalog Performance help pages say "we do not recommend comparing the metric names of data across different dashboards", advertising dashboards among them.

Observed on one United States store on 2026-10-14, not stated by Amazon:

- An SQP `reportPeriod` of `DAY` or `YEAR`, or dates that break the period rule, is accepted by `createReport` and ends the report `FATAL`.
- SQP reports for one seller run one at a time, about 35 minutes for a week not asked for before, so the next is asked for once the last is `DONE`.

## Data Kiosk

Data Kiosk's own facts (`models/data-kiosk-api-model/dataKiosk_2023-11-15.json`; Amazon's Data Kiosk API guide):

- `createQuery`, `POST /dataKiosk/2023-11-15/queries`, takes a GraphQL query as a string, at most 8,000 characters once unnecessary whitespace is removed. Rate 0.0167 a second, burst 15.
- Data Kiosk allows one request per query, seller and application: a `createQuery` while the same one is pending fails. It schedules no query and keeps no backlog.
- `getQuery`, `GET /dataKiosk/2023-11-15/queries/{queryId}`, answers the `processingStatus`, with the Reports API's five values. `DONE` carries a `dataDocumentId`, a JSONL document; `FATAL` carries an `errorDocumentId`, a JSON one; `DONE` with neither is a query that found no data. Rate 2 a second, burst 15.
- `getDocument`, `GET /dataKiosk/2023-11-15/documents/{documentId}`, answers a URL that expires in five minutes. Rate 0.0167 a second, burst 15.
- How long a query and its documents are kept is the shortest `@resultRetention` among the fields it asks for.
- Each field requires a role, checked when the query is created. Amazon corrected its word that every dataset needs Brand Analytics: the Sales and Traffic and Vendor Analytics datasets need Brand Analytics, and the Economics dataset needs Selling Partner Insights, which is not one of the five below (Correction: Data Kiosk role requirements). Role Mappings for SP-API Operations names Brand Analytics alone.

## The seller's application

The developer application behind the client pair needs five roles: Product Listing, Pricing, Brand Analytics, Finance and Accounting, and Amazon Fulfillment.

- Finance and Accounting is the one role Amazon's Role Mappings for SP-API Operations names for the Finances API's `listTransactions`, `GET /finances/2024-06-19/transactions`.
- Amazon Fulfillment, of the five, is the one that page names for the Fulfillment Inbound API (v2024-03-20 and v0), the FBA Inbound Eligibility API and the Fulfillment Outbound API (Multi-Channel Fulfillment), except `cancelFulfillmentOrder`, `PUT /fba/outbound/2020-07-01/fulfillmentOrders/{sellerFulfillmentOrderId}/cancel`, which that page names for Product Listing as well, any one role it names sufficing. Amazon's Role Mappings for SP-API Types names it, of the five, for the report types `GET_LEDGER_DETAIL_VIEW_DATA`, `GET_LEDGER_SUMMARY_VIEW_DATA`, `GET_FBA_INVENTORY_PLANNING_DATA`, `GET_AFN_INVENTORY_DATA`, `GET_FBA_OVERAGE_FEE_CHARGES_DATA`, `GET_FBA_FULFILLMENT_CUSTOMER_SHIPMENT_SALES_DATA` and `GET_SELLER_FEEDBACK_DATA`, the removal feed `POST_FLAT_FILE_FBA_CREATE_REMOVAL` and the `FBA_INVENTORY_AVAILABILITY_CHANGES` notification.
- `initiatePayout`, `POST /finances/transfers/2024-06-01/payouts`, moves money: it starts a payout to the seller's default deposit method, one for each marketplace and account type in 24 hours, in DE, FR, IT, ES, SE, NL, PL and BE (`models/finances-api-model/transfers_2024-06-01.json`). By Role Mappings for SP-API Operations, Finance and Accounting is enough to call it.

Amazon refuses a path outside the application's roles with a `403`, and names an invalid request path among a `403`'s possible reasons too, so a `403` alone does not show that a role is missing (Resolve Common HTTP and Authorization Error Codes). A role added to the application reaches a store only once the store authorises the application again, which gives a new refresh token (Selling Partner API Roles).

The door has no sandbox default and no write switch: a call goes to the origin it names, production or sandbox, and a change is sent as a read is.

## Document URLs

Amazon's models state the lifetime beside each URL: `reports_2021-06-30.json` (`ReportDocument.url`) and `feeds_2021-06-30.json` (`FeedDocument.url`, and the upload `url` of `CreateFeedDocumentResponse`) each say "This URL expires after 5 minutes." A URL from another API carries the lifetime its own model states.
