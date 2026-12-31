# Changelog

## 0.2.0

- `extensions/changes.ts` tells cx-sources what a change of a price looks like: the price, Amazon's own minimum and maximum, the sale price and the price for businesses, with the value before it where it was read or set within the hour, and Amazon's reason where it was refused. 15 minutes after a change, then hourly for a day, Amazon is asked whether the price is in force, twenty listings a call.
- The board gets a tab, 「cx 的更改」 (Changes by cx), which cx-sources draws; the package needs cx-board for it.
- Update cx-sources as well, to 0.3.0: an update of this package does not bring it, and with an older one the tab is empty.

## 0.1.32

- The lines for a new Client secret in Settings: Amazon no longer accepts the old one, did not accept the new one, or may take a few minutes to. With them goes the address of Amazon's page on rotating it.
- `references/door.md` says how long the old client secret works after a rotation, by Amazon's FAQ, and where the new one is saved. It said before that every connection ends at once.

## 0.1.31

- The skill names Amazon's request that answers for the offers of up to 20 listings at once. Without the line cx asked for 20 listings one by one in our trial. With it, all 12 checks of six made-up shops asked for the 20 together, with one model. Amazon's own limit on how often it may be asked was not part of the trial.

## 0.1.30

- The skill itself has the address of Amazon's featured offer expected price and the form of its request. It stood in `references/door.md` alone; in our trials cx often asked a wrong address and got a 403. With the line, the first address was right in three runs of three, one model, on a made-up shop.

## 0.1.29

- `developer-profile.md`, beside the skill, has the text for Amazon's developer profile: what is so of ComChatX, by its privacy page, with visible blanks for what only the seller knows. The skill names it beside the connections.

## 0.1.28

- The skill gives the method and path of `patchListingsItem`, which changes one attribute of a listing, and says what Amazon does with attributes left out of `putListingsItem`, the `PUT` on the same path: they may be dropped. A price change was first tried with the wrong method, and refused.
- `getListingsItem`, and in `references/door.md` `cancelReport`, `listTransactions` and `cancelFulfillmentOrder`, have their method and path too.

## 0.1.27

- The skill says how Amazon keeps an offer's own minimum price: where it stands, how it is changed alone and cleared, that a price below it fails with issue 19037, before or after the request is accepted, and that a price set below it by hand can make the listing inactive.
- `references/door.md` gives the path of `getFeaturedOfferExpectedPriceBatch`, its 40 SKUs a request and its rate, and says that a `403` can also mean a wrong path, not only a missing role.
- `amazon_sp_api_report` waits out a `429`: a report Amazon had no room for is asked for again, 20 seconds later at the soonest, until the call's 15 minutes end, while those of other types go on; a document at the next round. The call failed that report at once before. A report Amazon refused is returned with the HTTP status.
- `amazon_sp_api_report` always asks Amazon for a new Sales and Traffic report. Amazon's list does not say whether one it already made is by day or by month, by parent or by child ASIN, so one made for something else could be handed over.

## 0.1.26

- The skill names the call that lists a store's listings in its reply, `searchListingsItems`, with an example line, its pages and its limit of 1,000, beside the listings report, which can be an hour or more old.

## 0.1.25

- The report tool gives the system prompt one line: "Get 1 to 15 Amazon SP-API reports in one call, reusing ones Amazon already made." Its description, parameters and behaviour are unchanged.
- `references/door.md`'s Reports section opens with what `amazon_sp_api_report` does, its lead-in now naming the Reports API's facts below; the facts follow as they were.

## 0.1.24

- The skill says that a refusal for no working connection means no store is connected, not that the plugin is missing, and where the seller connects one, by the plugin's name in both languages. It no longer says that turning the plugin on in Plugins turns the source on.

## 0.1.23

- A tool, `amazon_sp_api_report`, gets 1 to 15 Amazon reports in one call through `cx raw`: it reuses a report already made or being made, asks for the rest, polls them together and starts no round after 15 minutes, and keeps each document as Amazon gave it with its record beside it. Once stopped, it starts no further request. The skill and `references/door.md` say how.
- The pinned pi is 1.8.0, the box's.

## 0.1.22

- `comchatx.builds` no longer lists `cx-amazon-seller`: nothing in the package uses it.

## 0.1.21

- The door gives the five Brand Analytics report types Amazon lists their own facts: who can get each, its periods and options, what a row holds, when a period's data is there, and where each is read. The two SQP behaviours seen on one store and not stated by Amazon are marked so.

## 0.1.20

- The door says as facts that a report already made is read with no `createReport`, and that the Deferred Transaction Report is retrieved only once it has been requested in Seller Central.

## 0.1.19

- `package.json` no longer states `aspects` for its source, a key nothing reads.

## 0.1.18

- The door says that reports already made are listed and used before another is asked for, and how often Amazon makes an FBA report again; the money reports and the role each needs, the Deferred Transaction Report's request in Seller Central among them; that Amazon's pages differ on the Economics dataset's role; and that `initiatePayout` moves money.

## 0.1.17

- The tile's mark on the Plugins page is the signed drawing.

## 0.1.16

- The `listing-check`, `low-stock` and `orders-today` templates each send their Try it sentence, word for word, then the words you type after the template's name.

## 0.1.15

- The README's first paragraph, in Chinese, is the one signed on 2026-11-18 (「把你的亚马逊店铺连到 cx，……覆盖你在北美、欧洲和远东授权的站点。」), and in English the paragraph of the same meaning ("Connect your Amazon store to cx … in the regions you authorise.").
- The README's "What it needs" section leaves, in both languages, heading and all, as signed on 2026-11-18. The Plugins page draws what installs with it.
- `comchatx.builds` names `cx-amazon-seller` as optional, with the reason signed on 2026-11-18: "Tells cx from the start that you sell on Amazon." / 「用于让 cx 从第一条消息起就知道你在亚马逊开店。」
- The skill's line is the one signed on 2026-11-17, in `comchatx.skills.amazon-sp-api` as `zh` 「读取和修改你的亚马逊店铺：订单、listing、库存和财务。」 and `en` "Reads and changes your Amazon store: orders, listings, stock and finances.". `SKILL.md`'s `description` is unchanged.
- The templates read the lines signed on 2026-11-17: `listing-check` "Check [SKU]'s listing for the issues Amazon flags, and propose fixes" / 「检查【SKU】这条 listing 上亚马逊标出的问题，并给出修复方案」; `low-stock`'s Chinese writes listing in lower case, 「找出两周内会断货的 FBA listing」; `orders-today`'s English is "See today's orders in my store, marketplace by marketplace".

## 0.1.14

- The card's name is the one signed on 2026-11-17: "Amazon SP-API" on the English page (`comchatx.name`) and 「亚马逊卖家接口」 on the Chinese page (`comchatx.nameZh`).
- The README names each other plugin it speaks of by the card's name in its own language, a link to that plugin's page on npm, never by the npm name.

## 0.1.13

- `comchatx.source.lines` holds four more of the page's words for the store list, in English and Chinese, signed on 2026-11-13: the line when Amazon's check finds no store for a token, "Store connected." once a store passes, the line under a store whose refresh token Amazon no longer accepts, and the line under a store for which Amazon listed no marketplace. The page prints no line of its own in those places.

## 0.1.12

- `comchatx.source.lines` holds five more of the page's words for the store list, in English and Chinese: the heading of the first form, "Connect your store", the line under it on what cx can do once connected, the list's heading, "Stores", "Checking with Amazon…" while Amazon is asked, and "Sells in {places}" under a store, `{places}` the countries it sells in. They are the platform's signed words for those places, moved as they are.
- `comchatx.source.regions` names Amazon's three regions, North America, Europe and Far East, in English and Chinese, as the page names them.

## 0.1.11

- `comchatx.source.fields.<field>.label` names each field in English and Chinese, as the account's page draws it: "Client identifier", "Client secret" and "Refresh token". The page used the field's own key.
- `comchatx.source.lines` holds the page's words for the store list, in English and Chinese: the add button, "Add a store", and the line saying a removed refresh token takes its stores with it. They are the words of the signed prototype.

## 0.1.10

- The door's reference names a fifth role for the developer application, Amazon Fulfillment, and what Amazon's Role Mappings say it opens: the Fulfillment Inbound, FBA Inbound Eligibility and Fulfillment Outbound APIs, and the inventory ledger, inventory planning, AFN inventory, overage fee, customer shipment sales and seller feedback reports. A role added to the application reaches a store once the store authorises it again.
- The skill's example reads orders with the Orders API's `searchOrders` (2026-01-01), rated 0.0056 a second, burst 20; the Orders v0 reads it used are removed on 2027-03-27.
- The door's reference states the Reports API's lifecycle (create, status, document, list), how long a report and its document URL stay, that settlement reports cannot be requested and the two older settlement reports go on 2026-11-11, and Data Kiosk's query limits.
- A `429` is stated as Amazon states it, with no wait of the skill's own; `getPricing`'s required parameters and its `404` to a query written wrong are stated.
- The door's reference says what Amazon qualifies: most operations, not grantless ones, are rated for each seller and application; the Economics dataset needs Selling Partner Insights, as Amazon corrected; and Product Listing opens the Fulfillment Outbound API's `cancelFulfillmentOrder` too.
- The sentence that limited reading the whole store's orders to when the seller asks is gone, as ComChatX's decision D233 rules.

## 0.1.9

- The card's line and the Overview, in English and Chinese, are the words signed on 2026-11-10: "Checks orders, stock and fees, and edits listings and prices." as npm's `description`, and 「查订单、库存和费用，替你改 listing 和价格。」 as `comchatx.about`. They said "Reads and updates your own Amazon store." and 「读取并更新你自己的亚马逊店铺。」.
- `DEVELOPING.md` holds the install line, `pi install npm:cx-amazon-sp-api`.

## 0.1.8

- The card's Chinese line is `comchatx.about`, the field the Plugins page reads, in place of `comchatx.description.zh`. Its words are unchanged.

## 0.1.7

- cx judges when to ask you before it changes a listing, as ComChatX's decision D233 rules. The listing-check template still asks for the change that would fix each issue, and no longer ends on "Make no change until I confirm which ones to make."
- The door's reference names a fourth role for the developer application, Finance and Accounting: Amazon's Role Mappings for SP-API Operations names it as the one role for the Finances API's `listTransactions`, which cx reads for your finances.
