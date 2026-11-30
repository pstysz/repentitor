# Stage spec: Quality gates

Status: Draft. It holds the mechanisms of stage "Quality gates" in [roadmap.md](../roadmap.md#stage-13-quality-gates).

[Environments](../architecture.md#environments) puts the Playwright paths and Lighthouse CI on the Firebase emulators, because sign-in is Google-only.
[Non-functional requirements](../architecture.md#non-functional-requirements) holds the load time and the accessibility basics that the gates verify.
[Tests](../architecture.md#tests) keeps UI coverage thin, so the gates extend the existing paths and add one installability path.
Current values are in [parameters.md](../parameters.md).

## Order of work

Each section below that has repository files ships in one PR, in this order.

1. E2E job.
2. Axe checks, Installability check and Lighthouse CI, after E2E job. These three have no order between them.
3. Exit checks, after the three.

- No section waits for an open issue of another stage. The paths of [Playwright paths](app-mvp.md#playwright-paths) in the App MVP stage spec are on `main`.
- The exit checks wait for the closed milestones of the "App MVP" and "Delivery" stages, per [Releases](../roadmap.md#releases).

## Gate

- A gate is a CI job whose failure turns the PR checks red.
- The owner merges only on green checks, per [merge-pr](../../.claude/skills/merge-pr/SKILL.md).
- Required checks on `main` come with #2 in the "Publish the repository" stage. The jobs `e2e` and `lighthouse` are among them.
- A gate never retries a failed test. A flaky test is a defect and gets an issue.

## E2E job

Workflow `CI` gets job `e2e`. It runs on `pull_request` and on a push to `main`, like job `emulator`.

1. It sets up Node and Java 25, runs `npm ci` and restores the emulator cache of job `emulator`.
2. It runs `npx playwright install --with-deps --no-shell chromium`. The browsers are not cached, per the Playwright CI guide.
3. It runs `npm run test:e2e`.
4. On failure it uploads `test-results/` as an artifact kept 7 days.

- Every `e2e/*.spec.ts` file is a smoke path. The card reaction time path runs too.
- `playwright.config.ts` sets `channel: 'chromium'`, so local runs and CI use the full Chromium that Lighthouse needs.
- It sets `forbidOnly` and `retries: 0` on CI, and `trace: 'retain-on-failure'`.
- Traces hold only synthetic data from `seed/`, per [Other rules](../adr/0011-privacy-and-data-rights.md#other-rules).
- The job timeout is 20 minutes.

## Axe checks

`e2e/support.ts` gets `expectAccessible(page)`. It runs `@axe-core/playwright` on the app page and fails on any violation.

- Tags: `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`. The tags are not cumulative, so the list names each one.
- The failure message lists each rule id with its target selectors.
- The paths call it on each view they reach: sign-in, the closed registration message, onboarding, Training with a card, a verdict, a lesson, Profile and the sign-out dialog.
- Each call runs in the light and the dark color scheme through `page.emulateMedia({ colorScheme })`.
- The Auth emulator popup is not app UI. No call runs on it.
- No call runs inside the measured window of the card reaction time path.
- No rule is disabled. An exception is an owner question.

## Installability check

`e2e/installability.spec.ts` opens `/` signed out.

- The manifest check reads the manifest through the CDP command `Page.getAppManifest`. `errors` is empty.
- The manifest has `name`, `short_name`, `start_url`, `display` `standalone` and PNG icons of 192 px and 512 px with purpose `any`, and a 512 px icon with purpose `maskable`.
- The service worker check waits for `navigator.serviceWorker.ready`. The active worker has state `activated`, and its scope covers `start_url`.
- The CDP command `Page.getInstallabilityErrors` returns no error.
- Chrome needs no `fetch` handler for menu install since version 112, so the check asks for none.

## Lighthouse CI

Script `npm run test:lighthouse` builds the app and the functions as `test:e2e` does. Inside `firebase emulators:exec` it runs, in sequence:

1. The cold collection of [Budgets](#budgets), then `lhci assert --config lighthouse/cold.json`, then the upload of [Reports](#reports).
2. The warm runs of [Returning load](#returning-load), then `lhci assert --config lighthouse/warm.json`, then the upload.

- `lhci assert` reads every report in `.lighthouseci/`. `lhci collect` empties that folder first, and the warm script does the same, so each assert sees only its own runs.
- `collect.chromePath` names the Chromium of Playwright, so both collections use one browser build.
- Workflow `CI` gets job `lighthouse`, set up as job `e2e`.

### App ready mark

- The app writes `performance.mark('app-ready')` once per page load.
- It writes the mark when Training first renders the learner's data from the local cache, empty or not.
- A component test checks that the mark is written once, after the data load, and not on a later render.
- The mark marks the end of the load in [Non-functional requirements](../architecture.md#non-functional-requirements).

### Returning load

`e2e/returning-load.ts` collects the warm runs.

1. It launches Chromium through `chromium.launchPersistentContext` with a remote debugging port. A persistent context is the browser's default context, so a Lighthouse tab shares its storage.
2. It signs a learner up with `newLearner` of `e2e/support.ts`, which seeds content.
3. It reloads the app once, so the service worker and the local cache hold the app.
4. It runs Lighthouse 5 times on `/` through that port with `disableStorageReset: true`.
5. It writes each report as `.lighthouseci/lhr-<n>.json`.

- Each run uses the mobile form factor and the Slow 4G profile of Lighthouse with `throttlingMethod: 'devtools'`: 562.5 ms RTT, 1,474.6 Kbps down and 4 times CPU slowdown.
- Simulated throttling models each request as a network fetch and gives cache timing only to the disk cache. A warm run serves the app from the service worker, so the devtools method measures what the learner gets.
- `lighthouse/warm.json` asserts `user-timings:app-ready` below the load time of [Non-functional requirements](../architecture.md#non-functional-requirements) with `aggregationMethod` `median`.

### Budgets

- `lhci collect` loads `/` signed out with the default storage reset, 3 runs. That is a cold first visit.
- `lighthouse/cold.json` asserts `resource-summary:script:size`, `resource-summary:stylesheet:size`, `resource-summary:font:size` and `resource-summary:total:size` with `aggregationMethod` `pessimistic`.
- The limits are in [Performance budgets](../parameters.md#project-limits). The Lighthouse CI PR measures the cold transfer sizes and sets each limit 10% above them.
- The Hosting emulator compresses responses with gzip, so the sizes are compressed sizes.
- A PR that grows a size past its limit raises the limit in `parameters.md` and `lighthouse/cold.json` and says why in its description.

### Reports

- `lhci upload --target=filesystem` writes each set to `lighthouse-reports/cold/` or `lighthouse-reports/warm/`.
- `.lighthouseci/` and `lighthouse-reports/` are gitignored.
- The job uploads `lighthouse-reports/` as an artifact kept 7 days, also when an assert fails.
- No run uses `temporary-public-storage`, because its links are public.

## Libraries

[Stack](../architecture.md#stack) lists each one.

- `@axe-core/playwright` for the axe checks.
- `@lhci/cli` for collection, assertion and reports.
- `lighthouse` for the warm runs, at the version that `@lhci/cli` pins.
- The Axe checks PR and the Lighthouse CI PR check the newest stable versions before they pin one.

## Exit checks

Each [exit criterion](../roadmap.md#stage-13-quality-gates) has one check.

| Criterion | Check |
|---|---|
| Smoke paths, axe checks and installability pass in CI | Job `e2e` is green on the Exit checks PR. Its report lists the installability path. |
| A PR that breaks a smoke path fails | A draft PR that removes the verdict of a typed answer fails job `e2e`. It closes unmerged. |
| A PR that breaks accessibility fails | A draft PR that removes the label of the answer field fails job `e2e` with an axe violation. It closes unmerged. |
| A PR that breaks installability fails | A draft PR that removes the 512 px icon from the manifest fails job `e2e`. It closes unmerged. |
| Returning load on 4G with kept storage | Job `lighthouse` is green on the Exit checks PR. Each warm report lists the app script as served by the service worker and shows the median `app-ready` below the limit. |
| A PR that breaks the load time fails | A draft PR that delays the `app-ready` mark past the limit fails job `lighthouse`. It closes unmerged. |

The Exit checks PR records each run URL in this table.

## Open checks

Each fact below is unconfirmed. The PR that first depends on it runs the check.

| Fact | Check | Fallback |
|---|---|---|
| The card reaction time path passes on a GitHub runner | The E2E job PR re-runs job `e2e` 5 times | An owner question |
| `Page.getInstallabilityErrors` works in Playwright's headless Chromium | The Installability check PR runs it against a manifest without the 512 px icon, which must return an error | The check drops that command. The manifest and service worker checks stay |
| The service worker activates on the Hosting emulator in the `VITE_EMULATORS=1` build | The Installability check PR | An owner question |
| axe `color-contrast` follows the emulated dark scheme | The Axe checks PR sets a dark ink token equal to the dark background in a local run, which must fail | The dark run sets `colorScheme: 'dark'` on a new browser context |
| A Lighthouse run on the port of a Playwright persistent context sees its signed-in storage | The Lighthouse CI PR: each warm report shows Training | A Lighthouse CI `puppeteerScript` signs in and warms the app |
| The median `app-ready` is below the limit on a GitHub runner today | The Lighthouse CI PR | A failing measure becomes an issue, per [Stage rules](../roadmap.md#stage-rules) |

## Sources

- https://registry.npmjs.org/@lhci%2fcli/latest (0.16.1 pins `lighthouse` 13.6.0 and needs Node 22.19 or newer), read on 2026-11-30
- https://raw.githubusercontent.com/GoogleChrome/lighthouse-ci/main/packages/cli/src/collect/node-runner.js and https://raw.githubusercontent.com/GoogleChrome/chrome-launcher/main/src/chrome-launcher.ts (each run launches Chrome with a new temporary profile, so `numberOfRuns` alone keeps no storage)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.6.0/core/gather/driver/storage.js and https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.6.0/core/config/constants.js (the storage reset clears the service worker, Cache Storage and HTTP cache. Default throttling is `simulate` on mobile)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse/main/docs/throttling.md (Slow 4G values and the devtools adjustment)
- https://raw.githubusercontent.com/ChromeDevTools/devtools-frontend/main/front_end/models/trace/lantern/simulation/Simulator.ts and https://raw.githubusercontent.com/GoogleChrome/lighthouse/main/core/lib/network-request.js (Lantern gives cache timing only to `fromDiskCache`, which is separate from `fetchedViaServiceWorker`)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse-ci/main/docs/configuration.md (`puppeteerScript`, `port`, upload targets, `temporary-public-storage` is public)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse-ci/main/packages/utils/src/assertions.js (aggregation methods, default `optimistic`, `user-timings:<name>` reads `startTime` of a mark)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse/main/changelog.md (12.0.0 removed the PWA category and budgets)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.6.0/core/config/default-config.js (`resource-summary` and `user-timings` audits exist)
- https://raw.githubusercontent.com/dequelabs/axe-core/develop/doc/API.md (tags, `wcag22aa`, tags are not cumulative)
- https://raw.githubusercontent.com/dequelabs/axe-core-npm/develop/packages/playwright/README.md (`AxeBuilder` API)
- https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Page.pdl (`getAppManifest` is stable, `getInstallabilityErrors` is experimental)
- https://developer.chrome.com/blog/update-install-criteria and https://web.dev/articles/install-criteria (no `fetch` handler needed for menu install)
- https://playwright.dev/docs/service-workers, https://playwright.dev/docs/ci and https://playwright.dev/docs/browsers (service worker state, CI install, no browser cache, headless shell and `channel: 'chromium'`)
- `node_modules/firebase-tools/lib/serve/hosting.js` of version 15.36.0, read on 2026-11-30 (the Hosting emulator sets `compression: true`)
- `npm run build -w app` on 2026-11-30: one script of 1,338 KB, 407 KB gzip, and one stylesheet of 53 KB, 8 KB gzip
