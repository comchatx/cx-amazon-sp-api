# The text of Amazon's developer profile

For an application with ordinary roles, which give no personal data of buyers. A role that does brings further questions from Amazon, and this text does not answer them.

- The profile is the seller's own declaration: the seller signs it, and Amazon asks for the answers to be true.
- What it says of ComChatX is what the privacy page says, <https://www.comchatx.com/en/privacy/>.
- What stands in `[FILL IN: …]` only the seller knows, the model's provider apart. It comes from the seller, or the blank stays in the text.
- `[CHOOSE: …]` keeps what is so and loses the rest. Brackets and capitals go from both once they are filled.
- Where the application only reads, the words from "and changes my" to "on my instructions", with the choice after them, go out whole.
- "For my own store only" and "No other seller authorizes this application" are the seller's to confirm: one ComChatX account can hold several stores.

```text
Use cases
I sell on Amazon as [FILL IN: store name], in [FILL IN: marketplaces]. I use ComChatX, a hosted AI assistant for Amazon sellers, for my own store only. Through this application, ComChatX reads my [CHOOSE: listings, prices, inventory, sales, fees] and changes my [CHOOSE: prices, listings] on my instructions[CHOOSE: , including tasks I have scheduled]. No other seller authorizes this application.

Who processes the data
ComChatX stores and processes the data for me. It runs on Fly.io (in Singapore, with daily copies in the United States), Cloudflare (in Asia-Pacific) and Supabase (database, in Singapore). When ComChatX calls an AI model for me, what it needs is sent to that model's provider, [FILL IN: provider of the model in use], [CHOOSE: through OpenRouter / on my own key]; the provider handles it under its own terms. ComChatX uses the data to provide and improve its service. It does not sell my personal information, use my content for advertising or train models with my data.

Security
ComChatX keeps the client ID, client secret and refresh token encrypted and uses them only for this application's calls to Amazon. Data is kept while my ComChatX account exists. When I delete the account, my files, conversations, connected keys and the data from Amazon are deleted, and leave the daily copies within 7 days. ComChatX keeps a record of each call, with what was asked and its parameters, for accounting and to prevent abuse. In my company, [FILL IN: who] can sign in to ComChatX, and sign-in is protected by [FILL IN: how]. I check who has access [FILL IN: how often]. If there is a security incident, [FILL IN: who] reports it to Amazon.
```
