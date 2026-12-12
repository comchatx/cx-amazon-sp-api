# Developing cx-amazon-sp-api

## Install

```bash
pi install npm:cx-amazon-sp-api
```

## The report tool

`extensions/report.ts` registers `amazon_sp_api_report`, the package's one tool. It is the Reports API's flow, one call for 1 to 15 reports. Its every request to Amazon is a `cx raw amazon-sp-api … --output <file> --json` run through pi's `exec`, so the door attaches the token and the box holds none; only the document URL Amazon answers is downloaded by the tool itself, as the door says the box does.

- Where the files go: the tenant's tree is `CMX_TENANT_ROOT`, else `/tenant`, the one `cx` lands in. Each call's replies go to one folder, `raw/amazon-sp-api/<date>/report-<time>Z/`, and each report's document beside the door's own files with its record as `<file>.ask.json`.
- What it does not guard: a report Amazon goes on making after the 15-minute bound is not watched; the line says it is still being made, and the same call later reuses it. A report asked with `reportOptions` is not reused, since `getReports` does not show a report's options, so it is asked for again. `getReports` is asked with no `createdSince`, Amazon's default of the last 90 days, one page of 100.
- A background helper started with cx-subagents' `subagent` loads installed packages' extensions (pi-subagents 0.90.0, `src/runs/shared/child-launch.js`), so it has the tool.
- Tests: `test/report.test.ts` runs the flow against a canned Reports API behind a stand-in for `cx`, on a virtual clock; `test/package.test.ts` loads the extension in the pinned pi.
