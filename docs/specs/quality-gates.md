# Stage spec: Quality gates

Status: Approved. It holds the mechanisms of stage "Quality gates" in [roadmap.md](../roadmap.md#stage-13-quality-gates).

[Environments](../architecture.md#environments) puts the Playwright paths and Lighthouse CI on the Firebase emulators, because sign-in is Google-only.
[Non-functional requirements](../architecture.md#non-functional-requirements) holds the load time and the accessibility basics that the gates verify.
[Tests](../architecture.md#tests) keeps UI coverage thin, so the gates extend the existing paths and add one installability path.
Current values are in [parameters.md](../parameters.md).

## Order of work

Each section below that has repository files ships in one PR, in this order.

1. E2E job.
2. Axe checks, Installability check and Lighthouse CI, after E2E job. These three have no order between them.
3. Exit checks, after the three.
4. Run Lighthouse CI before the production deploy (#495), after #234 of the App MVP stage.

- The E2E job PR creates workflow `Gates` with the triggers of [Path filter](#path-filter).
- Lighthouse CI ships as one PR with its five subsections.
- No section waits for an open issue of another stage. The deploy wiring of Lighthouse CI waits for #234 of the App MVP stage, per the owner's answer of 2026-12-02. The paths of [Playwright paths](app-mvp.md#playwright-paths) in the App MVP stage spec are on `main`.
- The exit checks wait for the closed milestones of the "App MVP" and "Delivery" stages, per [Releases](../roadmap.md#releases).

## Gate

- A gate is a CI job whose failure turns the PR checks red.
- The owner merges only on green checks, per [merge-pr](../../.claude/skills/merge-pr/SKILL.md).
- Required checks on `main` come with #2 in the "Publish the repository" stage.
- A gate never retries a failed test. A flaky test is a defect and gets an issue.

### Path filter

The repository is private on GitHub Free, per [Workload Identity Federation](delivery.md#workload-identity-federation). Its GitHub Actions minutes have a monthly limit until publication. The gates run only on changes that can break the app.

- Workflow `Gates` in `.github/workflows/gates.yml` holds the jobs `e2e` and `lighthouse`. Job `lighthouse` calls workflow `Lighthouse` and runs only on `workflow_dispatch`.
- It runs on `pull_request` and on a push to `main` that change `app/**`, `functions/**`, `packages/**`, `e2e/**`, `seed/**`, `tools/**`, `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `package.json`, `package-lock.json`, `tsconfig.base.json`, `.firebaserc`, `.nvmrc`, `playwright.config.ts` or `.github/workflows/gates.yml`.
- It also runs on `workflow_dispatch`, so a docs-only PR such as Exit checks can start it.
- A required check whose workflow a path filter skips stays pending and blocks the merge. #2 decides on the filter when it sets required checks.

## E2E job

Workflow `Gates` gets job `e2e`.

1. It sets up Node and Java 25, runs `npm ci` and restores the emulator cache of job `emulator` of workflow `CI`.
2. It runs `npx playwright install --with-deps --no-shell chromium`. The browsers are not cached, per the Playwright CI guide.
3. It runs `npm run test:e2e`.
4. On failure it uploads `test-results/` as an artifact kept 7 days.

- Every `e2e/*.spec.ts` file is a smoke path, except `e2e/readme-screenshots.spec.ts`, which skips without `README_SCREENSHOTS`. The card reaction time path runs too.
- `playwright.config.ts` sets `channel: 'chromium'`, so local runs and CI use the full Chromium that Lighthouse needs.
- It sets `forbidOnly`, `retries: 0` and the `list` reporter on CI, and `trace: 'retain-on-failure'`. The default CI reporter `dot` prints no test titles.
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
- The check asks for no `fetch` handler. Menu install needs none since Chrome 108 on Android and 112 on desktop. The Workbox worker of the build registers one anyway.

## Lighthouse CI

Script `npm run test:lighthouse` builds the app and the functions as `test:e2e` does. Inside `firebase emulators:exec` it runs, in sequence:

1. The cold collection of [Budgets](#budgets), then the upload of [Reports](#reports), then `lhci assert --config lighthouse/cold.json`.
2. The warm runs of [Returning load](#returning-load), then the upload, then `lhci assert --config lighthouse/warm.json`.

- The upload runs before each assert, so a failed assert still leaves its reports. A failed cold assert stops the script before the warm runs.

- `lhci assert` reads every report in `.lighthouseci/`. `lhci collect` empties that folder first, and the warm script does the same, so each assert sees only its own runs.
- `collect.chromePath` names the Chromium of Playwright, so both collections use one browser build.
- Workflow `Lighthouse` in `.github/workflows/lighthouse.yml` holds job `lighthouse`, set up as job `e2e`. It runs on `workflow_dispatch`, from job `lighthouse` of `Gates`, and before the production deploy of a release. It runs on no PR and no push, to save the Actions minutes of [Path filter](#path-filter). It is not a gate in the sense of [Gate](#gate).
- The cold collection launches Chromium with `--no-sandbox` through `collect.puppeteerLaunchOptions`, because Ubuntu on the GitHub runner blocks the sandbox, as Playwright does for job `e2e` and the warm runs, per the owner's answer of 2026-12-02.

### App ready mark

- The app writes `performance.mark('app-ready')` once per page load.
- It writes the mark when Training first renders the learner's data from the local cache, empty or not.
- A component test checks that the mark is written once, after the data load, and not on a later render.
- The mark marks the end of the load in [Non-functional requirements](../architecture.md#non-functional-requirements).
- The app also writes `performance.mark('learner-fresh')` when the server read of a start ends. Its `detail` holds the count of lessons, word pages and training days that the app holds then.
- The emulator test of `firestore-learner.ts` checks that `learner-fresh` comes after the server read and carries the counts. A component test runs a fake port, so it cannot see the server read.

### One-year learner

`tools/seed-year-learner.ts --uid <uid>` gives a signed-up learner the data of the one-year learner of [Measured sizes](../parameters.md#measured-sizes). The warm runs measure that learner, because the start reads more documents as the data grow.

- It writes the lessons, own words in pages, progress, stats months and review log of the "One-year learner" row. The 2 lessons of `newLearner` count toward the lessons.
- It refuses to run without `FIRESTORE_EMULATOR_HOST`, as `tools/seed-content.ts` does.
- It generates the data from a fixed random seed, so every run writes the same documents apart from `updatedAt`. The data are synthetic, per [Other rules](../adr/0011-privacy-and-data-rights.md#other-rules).
- Every document that carries `updatedAt` per the [invariants of ADR 0007](../adr/0007-data-model.md#invariants) gets the server time there.
- Every document passes its schema in `packages/core/src/store/`.
- It prints the count of lessons, word pages and training days, and the JSON byte length of the documents it generates. It fails when a count differs from the one-year learner.
- It commits no generated file. Each run generates the data again.

### Returning load

`e2e/returning-load.ts` collects the warm runs.

1. It launches Chromium through `chromium.launchPersistentContext` with a remote debugging port. It reads no `playwright.config.ts` as a runner. It imports `baseURL`, `locale` and `timezoneId` from that file and passes them with `channel: 'chromium'`. A persistent context is the browser's default context. A Lighthouse tab is expected to share its storage, per [Open checks](#open-checks).
2. It signs a learner up with `newLearner` of `e2e/support.ts`, then runs [One-year learner](#one-year-learner) for that learner.
3. It signs the learner out and in again through `openGooglePopup`. Sign-out clears the cache, so the next start makes a full read, as in [Legacy import](data.md#legacy-import). It waits for the `learner-fresh` mark of [App ready mark](#app-ready-mark), prints its counts and fails when one differs from the "One-year learner" row. The service worker then holds the app and the local cache holds the learner's data.
4. It runs Lighthouse 5 times on `/` through that port with `disableStorageReset: true`.
5. It writes each report as `.lighthouseci/lhr-<n>.json`.
6. After the last run it checks in the Playwright tab that a service worker controls the page and the learner is still signed in. It prints both results and fails without them.
7. It prints the `app-ready` time of each run and their median. `lhci assert` prints only failed assertions.

- "4G" is the Slow 4G profile of Lighthouse on the mobile form factor. With `throttlingMethod: 'devtools'` it applies 562.5 ms RTT, 1,474.56 Kbps down and 4 times CPU slowdown to the browser.
- The devtools method throttles the browser during the load. The default simulated method loads unthrottled and models the metrics afterwards. A user timing mark comes from the trace, so under that method it would show the unthrottled time.
- Only Training writes the mark, after the learner's data renders. A run that is not signed in has no mark, and its assert fails.
- `lighthouse/warm.json` asserts `user-timings:app-ready` below the load time of [Non-functional requirements](../architecture.md#non-functional-requirements) with `aggregationMethod` `median` over the 5 runs.

### Budgets

- `lhci collect` loads `/` signed out with the default storage reset, 3 runs. That is a cold first visit.
- The collection runs through `collect.puppeteerScript`. The script removes `serviceWorker` from `Navigator.prototype` before the app runs. The app then registers no worker and fetches no precache files. A block of `/sw.js` in the page session does not work, because the browser fetches the worker script outside that session.
- `lighthouse/cold.json` asserts `resource-summary:script:size`, `resource-summary:stylesheet:size`, `resource-summary:font:size` and `resource-summary:total:size` with `aggregationMethod` `median`.
- The Lighthouse CI PR measures the cold transfer sizes and sets each limit 10% above them. It adds the limits as a row of [Project limits](../parameters.md#project-limits).
- A resource type with no bytes on the cold load gets no assertion.
- The Hosting emulator compresses responses with gzip, so the sizes are compressed sizes.
- When a run shows a size past its limit, the fixing PR raises the limit in `parameters.md` and `lighthouse/cold.json` and says why in its description.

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
| Smoke paths, axe checks and installability pass in CI | Job `e2e` is green in a `workflow_dispatch` run of `Gates` on `main`. Its report lists the installability path. |
| A PR that breaks a smoke path fails | A draft PR that removes the verdict of a typed answer fails job `e2e`. It closes unmerged. |
| A PR that breaks accessibility fails | A draft PR that removes the label of the answer field fails job `e2e` with an axe violation. It closes unmerged. |
| A PR that breaks installability fails | A draft PR that removes the 512 px icon from the manifest fails job `e2e`. It closes unmerged. |
| Returning load on 4G with kept storage | Job `lighthouse` is green in the same run. Its log shows steps 3, 6 and 7 of [Returning load](#returning-load): the counts of the one-year learner in the browser, a controlling service worker, a signed-in learner and the median `app-ready` below the limit. |
| A change that breaks the load time fails | A `workflow_dispatch` run of `Gates` on the branch of a draft PR that delays the `app-ready` mark past the limit fails job `lighthouse`. The PR closes unmerged. |

The Exit checks PR records each run URL in this table.

## Open checks

Each fact below is unconfirmed. The PR that first depends on it runs the check.

| Fact | Check | Fallback |
|---|---|---|
| The card reaction time path passes on a GitHub runner | The E2E job PR re-runs job `e2e` 5 times | An owner question |
| `Page.getInstallabilityErrors` works in Playwright's headless Chromium | The Installability check PR runs it against a manifest with `display` `browser`, which must return an error | The check drops that command. The manifest and service worker checks stay |
| The service worker activates on the Hosting emulator in the `VITE_EMULATORS=1` build | The Installability check PR | An owner question |
| axe `color-contrast` follows the emulated dark scheme | The Axe checks PR sets a dark ink token equal to the dark background in a local run, which must fail | The dark run sets `colorScheme: 'dark'` on a new browser context |
| A Lighthouse run on the port of a Playwright persistent context sees its signed-in storage | The Lighthouse CI PR: each warm report shows Training | A Lighthouse CI `puppeteerScript` signs in and warms the app |
| The Auth emulator popup signs an existing account in again after sign-out. No path in `e2e/` does that today | The Lighthouse CI PR | An owner question |
| Seeding the one-year learner, the full read after sign-in and the 5 warm runs fit the 20-minute job timeout | The Lighthouse CI PR | An owner question |
| The median `app-ready` of the one-year learner is below the limit on a GitHub runner today | The Lighthouse CI PR | A failing measure becomes an issue, per [Stage rules](../roadmap.md#stage-rules) |
| A report without the `app-ready` mark fails `lhci assert`. The source of `assertions.js` returns a failed `auditRan` result then | The Lighthouse CI PR runs the assert on a signed-out report | The warm script fails a run whose report has no mark |
| `lhci assert` and `lhci upload` accept the reports that the warm script writes as `.lighthouseci/lhr-<n>.json` | The Lighthouse CI PR | The warm script writes the file names that `lhci collect` writes |
| `lhci collect` starts the Chromium of Playwright through `chromePath` with `--headless=new` | The Lighthouse CI PR | The cold collection also runs from a script on a Playwright browser |
| With the worker hidden by the `puppeteerScript`, the 3 cold runs report equal sizes | The Lighthouse CI PR | `aggregationMethod` `median` for the budgets |

## Sources

Links to `main` or `develop` were read on 2026-11-30.

- https://registry.npmjs.org/@lhci%2fcli/latest (0.16.1 pins `lighthouse` 13.6.0 and needs Node 22.19 or newer), read on 2026-11-30
- https://raw.githubusercontent.com/GoogleChrome/lighthouse-ci/main/packages/cli/src/collect/node-runner.js and https://raw.githubusercontent.com/GoogleChrome/chrome-launcher/main/src/chrome-launcher.ts (each run launches Chrome with a new temporary profile, so `numberOfRuns` alone keeps no storage)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.6.0/core/gather/driver/storage.js and https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.6.0/core/config/constants.js (the storage reset clears the service worker, Cache Storage and HTTP cache. Default throttling is `simulate` on mobile)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse/main/docs/throttling.md and https://raw.githubusercontent.com/ChromeDevTools/devtools-frontend/main/front_end/models/trace/lantern/simulation/Constants.ts (Slow 4G: 150 ms RTT and 1,638.4 Kbps, times 3.75 and 0.9 for the devtools method, 4 times CPU). Lighthouse 13.6.0 takes these constants from `@paulirish/trace_engine`
- https://raw.githubusercontent.com/GoogleChrome/lighthouse-ci/main/docs/configuration.md (`puppeteerScript`, `port`, upload targets, `temporary-public-storage` is public)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse-ci/main/packages/utils/src/assertions.js (aggregation methods, default `optimistic`, `user-timings:<name>` reads `startTime` of a mark, a missing item fails `auditRan`, passed assertions are printed only with `includePassedAssertions`)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.6.0/core/audits/user-timings.js (the audit reads the marks from the trace of the load)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse/main/changelog.md (12.0.0 removed the PWA category and budgets)
- https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.6.0/core/config/default-config.js (`resource-summary` and `user-timings` audits exist)
- https://raw.githubusercontent.com/dequelabs/axe-core/develop/doc/API.md (tags, `wcag22aa`, tags are not cumulative)
- https://raw.githubusercontent.com/dequelabs/axe-core-npm/develop/packages/playwright/README.md (`AxeBuilder` API)
- https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Page.pdl (`getAppManifest` is stable, `getInstallabilityErrors` is experimental)
- https://developer.chrome.com/blog/update-install-criteria and https://web.dev/articles/install-criteria (no `fetch` handler needed for menu install since Chrome 108 on Android and 112 on desktop)
- https://playwright.dev/docs/service-workers, https://playwright.dev/docs/ci and https://playwright.dev/docs/browsers (service worker state, CI install, no browser cache, headless shell and `channel: 'chromium'`)
- `node_modules/firebase-tools/lib/serve/hosting.js` of version 15.36.0, read on 2026-11-30 (the Hosting emulator sets `compression: true`)
- `npm run build -w app` on 2026-11-30: one script of 1,338 KB, 407 KB gzip, one stylesheet of 53 KB, 8 KB gzip, and a precache of 22 entries, 1,487.61 KiB. `app/dist/workbox-*.js` registers a `fetch` listener
- https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax (a workflow skipped by a path filter leaves its required checks pending and blocks the merge)
