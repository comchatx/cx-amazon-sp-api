# Developing cx-amazon-sp-api

## Install

```bash
pi install npm:cx-amazon-sp-api
```

## What a change of a price looks like

`extensions/changes.ts` answers cx-sources' `cx-sources:change-readers:v1` (its `DEVELOPING.md` says how the record is kept).

- A price sent as a feed makes no line: the file goes to Amazon outside `cx raw`, which records no body of it.
- A price changed again outside cx before Amazon is asked stays `sent` for the day.

## The report tool

`extensions/report.ts` registers `amazon_sp_api_report`, the package's one tool. It is the Reports API's flow, one call for 1 to 15 reports. Its every request to Amazon is a `cx raw amazon-sp-api … --output <file> --json` run through pi's `exec`, so the door attaches the token and the box holds none; only the document URL Amazon answers is downloaded by the tool itself, as the door says the box does.

- Where the files go: the tenant's tree is `CMX_TENANT_ROOT`, else `/tenant`, the one `cx` lands in. Each call's replies go to one folder, `raw/amazon-sp-api/<date>/report-<time>Z/`, and each report's document beside the door's own files with its record as `<file>.ask.json`.
- Stop: the two dispatches, a `cx raw` run and a download, each look at pi's signal as their last step before the call, so once it has aborted nothing more is requested. A document already downloaded when the stop lands is kept: written whole with its record, its line done. Each report not ended is named stopped, with its `reportId` where one exists.
- What is left is pi's: `exec` spawns before it looks at an aborted signal, so a `cx raw` child already spawned when the stop lands is ended by pi, and at worst a report it asked for is made at Amazon and not fetched.
- What it does not guard, one case each:
  - A report Amazon goes on making after the 15-minute bound is not watched. The line says it is still being made and how a later call gets it: a dated ask by its dates, an undated one within 30 minutes of its creation, among the first page of 100 that `getReports` lists (no `createdSince`, Amazon's default of the last 90 days).
  - A report asked with non-empty `reportOptions` is not reused, since `getReports` does not show a report's options, so it is asked for again; `{}` is no options.
  - The 15-minute bound is read between rounds, with no timer: the round under way at the bound finishes, its requests and downloads with it, however long they take. The tool puts no time limit of its own on any request or on the document download; how long `cx raw` waits is the door's (comchatx `docs/parts/gate.md`). The seller loses nothing.
  - The document URL is fetched as Amazon's reply gives it, redirects followed, unchecked. Only Amazon's own answer through the door could name another place; what is fetched there is written under the tenant's raw folder with no credential sent, on a computer where cx can already fetch any address. A check would guard against the supplier's own reply.
  - The folders are checked by name: a symlink planted inside the tenant's own raw tree is followed, as `cx raw --output` follows it. Only what already runs on the seller's computer could plant one.
- A background helper started with cx-subagents' `subagent` loads installed packages' extensions (pi-subagents 0.90.0, `src/runs/shared/child-launch.js`), so it has the tool.
- Tests: `test/report.test.ts` runs the flow against a canned Reports API behind a stand-in for `cx`, on a virtual clock; `test/package.test.ts` loads the extension in the pinned pi.
