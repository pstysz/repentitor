# Stage spec: Delivery

Status: Approved. It holds the mechanisms of stage "Delivery" in [roadmap.md](../roadmap.md#stage-5-delivery).

[Repository and delivery](../architecture.md#repository-and-delivery) holds the decisions: Workload Identity Federation, release-please with a GitHub App token, the [Environments](../architecture.md#environments) and the [Deploy order](../architecture.md#deploy-order).
[ADR 0016](../adr/0016-required-log-bucket-location.md#decision) holds the log location, and [ADR 0013](../adr/0013-platform-firebase-on-blaze.md) the platform.
This file holds the mechanisms behind them.
Current values are in [parameters.md](../parameters.md).

- Placeholder shell, PR previews, Versions and Production deploy each ship in one PR.
- Log bucket, Workload Identity Federation, the GitHub App of Versions and Domain are operator or owner steps with no repository files.

## Log bucket

The operator creates the bucket before the first function deploys, per step 1 of the [Deploy order](../architecture.md#deploy-order).

1. `gcloud logging buckets create default-eu --location=europe-west4 --retention-days=<days>`.
   The days are the Cloud Logging EU bucket retention of [Project limits](../parameters.md#project-limits).
   The location is the Firestore region of [ADR 0002](../adr/0002-firestore-location.md#decision).
2. `gcloud logging sinks update _Default logging.googleapis.com/projects/<project>/locations/europe-west4/buckets/default-eu`.
   The sink keeps its filter, which leaves out the `_Required` logs.

- Logs written after step 2 go to `default-eu`. The `_Default` bucket keeps its older logs until they expire.
- The `_Required` bucket stays in the `global` location. A bucket cannot move, and a default storage location needs a Google Cloud organization. The project has none.
- What `_Required` holds is in the [bounds of ADR 0016](../adr/0016-required-log-bucket-location.md#bounds).

## Placeholder shell

- `app` builds with Vite into `app/dist`. `npm run build -w app` runs the build.
- The shell is one page that shows the version from the root `package.json`.
- The build writes `app/dist/version.json`, which holds that version and `commitAt`, the commit time of the built commit in ms. [Shipped fix](error-reports.md#shipped-fix) reads it.
- `firebase.json` gets a `hosting` list with the targets `app` and `review`. Each sets `public` to `app/dist`.
- The Hosting emulator serves each entry. `app` gets the configured port.
- Each target sends the same response headers on every path outside `/__/`: `Content-Security-Policy` with `frame-ancestors 'none'`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy`. The paths under `/__/` belong to Hosting, and the sign-in of the Auth SDK frames `/__/auth/iframe`.
- The build writes a `Content-Security-Policy` meta element into `index.html` and into each legal page. The policy of `index.html` holds the hash of each inline script and the hosts of the build's Firebase config. So `firebase.json` holds no domain, per [Domain](#domain). A build with `VITE_EMULATORS=1` holds the emulator ports of `firebase.json` instead. Any other build fails without a valid `VITE_FIREBASE_CONFIG`.
- The "App MVP" stage replaces the page and keeps the build command, the folder and `version.json`.

## Workload Identity Federation

The operator creates these once.
The operator first enables the APIs `iam`, `iamcredentials`, `sts` and `cloudresourcemanager`.
The operator adds Firebase to the project in the Firebase console, without Google Analytics. This enables the APIs `firebase` and `firebasehosting` and creates the default Hosting site.
The Firebase terms can be accepted only in the console.

| Resource | Setting |
|---|---|
| Pool | `github` |
| Provider | `github-actions`, OIDC, issuer `https://token.actions.githubusercontent.com/` |
| Attribute mapping | `google.subject=assertion.sub`, `attribute.repository_id=assertion.repository_id`, `attribute.ref=assertion.ref`, `attribute.workflow=assertion.workflow` |
| Attribute condition | `assertion.repository_id == '<repository id>' && assertion.ref == 'refs/heads/main'` |
| Preview service account `ci-preview` | `roles/firebasehosting.admin`, `roles/serviceusage.apiKeysViewer` |
| Production service account `ci-deploy` | `roles/firebaserules.admin`, `roles/datastore.indexAdmin`, `roles/firebasehosting.admin`, `roles/serviceusage.apiKeysViewer`, `roles/serviceusage.serviceUsageConsumer`, `roles/cloudscheduler.admin`, the functions role, the custom role `firebaseDeployExtras`. On resources: `roles/iam.serviceAccountUser` on the runtime, App Engine default and Compute Engine default accounts, `roles/secretmanager.viewer` on the model key secret, on the `GOOGLE_OAUTH_CLIENT` secret and on the `GITHUB_ISSUES_APP` secret |

- `firebase deploy` checks that the Firestore API is enabled before it deploys. `roles/serviceusage.serviceUsageConsumer` allows that check.
- The deploy creates the Cloud Scheduler job of `reminders` with `roles/cloudscheduler.admin`, per [Reminder function](app-complete.md#reminder-function).
- `firebaseDeployExtras` holds `run.services.getIamPolicy`, `run.services.setIamPolicy`, `firebaseauth.configs.get`, `firebaseauth.configs.update`, `cloudtasks.queues.get`, `cloudtasks.queues.create`, `cloudtasks.queues.update`, `cloudtasks.queues.purge` and `pubsub.topics.create`.
  The deploy needs them to set the invoker policy of the callables, to register the blocking trigger and to manage the Cloud Tasks queue of a task queue function.
  firebase-tools sends the create request for the topic when it creates a Pub/Sub triggered function. It does so in `createV2Function` of `fabricator.js` only. An update never sends it. firebase-tools ignores only the answer "already exists". Without `pubsub.topics.create` that request fails even when the topic exists.
  Google checks the permission on the project, so a binding on the topic does not satisfy it. The grant lets `ci-deploy` create topics. It gives no right to read or publish.
  The owner chose this custom role over Cloud Run Admin and Firebase Authentication Admin on 2026-12-08.
- firebase-tools reads the model key secret, the `GOOGLE_OAUTH_CLIENT` secret and the `GITHUB_ISSUES_APP` secret before a functions deploy. `roles/secretmanager.viewer` allows that read, per [Model calls](claude-integration.md#model-calls), [Doc grant](claude-integration.md#doc-grant) and [Automatic issue](platform.md#automatic-issue).
- The condition uses the numeric repository id, because a repository name can be claimed again.
- Only code on `main` gets a token. A `pull_request` run carries `refs/pull/<n>/merge` and gets none.
- A job that holds `id-token: write` installs with `npm ci --ignore-scripts`. Its only `npm` and `npx` commands are that install and the Firebase CLI.
  A job without the permission runs the builds and hands the output over as an artifact. `test/ci/deploy-jobs.test.ts` holds the rule.
- `firebase.json` sets no `predeploy` and no `postdeploy` hook, because the CLI runs a hook in the job that deploys.
  A deploy by hand runs `npm run functions:build` first. Without it the deploy ships the `functions/lib` that is on the disk.
- GitHub Free has no environments for a private repository, so this condition is the only gate.
- Each service account grants `roles/iam.workloadIdentityUser` to `principalSet://iam.googleapis.com/projects/<number>/locations/global/workloadIdentityPools/github/attribute.workflow/<name>`.
  The preview account uses the workflow name `preview`, the production account `deploy`.
- CI impersonates the service account through `google-github-actions/auth`. Cloud Run, which runs functions 2nd gen, has no direct federated access.
- No Hosting role allows preview channels without the live channel. Custom roles do not cover Hosting.
- The stage that deploys the first function adds its grants to the production account. They include `roles/iam.serviceAccountUser` on three accounts: the runtime account, the App Engine default account and the Compute Engine default service account `<project number>-compute`.
  firebase-tools checks the grant on the App Engine default account before every functions deploy. Cloud Build builds the functions as the compute account.
- The first function deploy changes the project IAM policy for the Pub/Sub and compute service agents. The operator runs it once by hand, or that stage grants the needed IAM role.
- The repository variables below hold the values CI reads. The values never enter git, per [Rules](../../AGENTS.md#rules).

| Variable | Value |
|---|---|
| `GCP_WIF_PROVIDER` | Provider resource name |
| `GCP_PREVIEW_SA` | Preview service account email |
| `GCP_DEPLOY_SA` | Production service account email |
| `GCP_PROJECT_ID` | Project id |
| `FIREBASE_WEB_CONFIG` | Firebase web app config JSON that the app build reads |
| `REVIEW_SITE_ID` | Hosting site id of the review site |
| `RECAPTCHA_SITE_KEY` | reCAPTCHA Enterprise site key that the preview and production builds read |
| `PICKER_API_KEY` | Picker API key that the review site and production builds read |
| `GOOGLE_OAUTH_CLIENT_ID` | OAuth client id of the Picker token |
| `GOOGLE_PROJECT_NUMBER` | Project number, the Picker app id |
| `FCM_VAPID_KEY` | Web Push certificate public key that the preview and production builds read |
| `LEGAL_CONTROLLER_NAME` | Controller name that the legal pages show |
| `LEGAL_CONTACT_EMAIL` | Data contact email that the legal pages show |

## PR previews

Two workflows keep PR code away from the token.

1. Workflow `preview-build` runs on `pull_request` only for a PR with the `preview` label. It has `contents: read` only.
   A `labeled` event starts it only when the added label is `preview`.
   It runs `npm ci` and the build, and uploads `app/dist` as an artifact.
2. Workflow `preview` runs on `workflow_run` after `preview-build` succeeds. GitHub runs it from `main`.
   It downloads the artifact into `app/dist` and maps target `app` to the default site, per [Review site](#review-site).
   It runs `firebase hosting:channel:deploy pr-<n> --only app --expires <days> --no-authorized-domains --project <project id>`.
3. It posts the channel URL as one PR comment and updates that comment on later runs.

- `<n>` comes from the `workflow_run` event payload, never from the artifact.
- The deploy uses the `firebase.json` of `main`. It runs no code from the artifact.
- A run whose head repository is not this repository deploys nothing.
- A Dependabot PR gets a preview only with the `preview` label, like other PRs. The build needs no token.
- A channel expires after the PR preview expiry of [Project limits](../parameters.md#project-limits).
- Before its deploy, job `pr` deletes each `pr-<n>` channel whose PR is closed or merged.
- A failed delete only warns, because two `pr` jobs can run at once.
- `--no-authorized-domains` keeps the list of sign-in domains unchanged, so the preview account needs no Auth role.
  Sign-in fails on a `pr-<n>` channel.

### Review site

The review site is the one preview where sign-in works.

- The operator creates the site once with `firebase hosting:sites:create <site id>` and sets `REVIEW_SITE_ID`.
- `firebase.json` lists the Hosting targets `app` and `review`.
- The committed `.firebaserc` maps them only for `demo-repentitor`. The real site ids never enter git.
- CI maps each target with `firebase target:apply hosting <target> <site id> --project <project id>` before a deploy. A deploy of an unmapped target fails.
- `preview` also runs on a push to `main` that changes `app/**`, `packages/**`, `firebase.json`, `package-lock.json`, `.nvmrc`, `tsconfig.base.json` or its own workflow file.
  Job `review-build` then builds `main` and uploads `app/dist` as an artifact. Job `review` downloads it and deploys it to the review site. PR builds never reach it.
  Three guards fail job `review-build` when `FIREBASE_WEB_CONFIG`, `RECAPTCHA_SITE_KEY`, `LEGAL_CONTROLLER_NAME` or `LEGAL_CONTACT_EMAIL` is empty. A guard fails job `review` before the auth step when `REVIEW_SITE_ID` is empty or equals the project id.
  Job `review` then runs `firebase deploy --only hosting:review --non-interactive --project <project id>`.
- The live channel of a site does not expire, so the domain stays fixed.
- The operator adds the domain of the review site to the Auth authorized domains once, in the Firebase console.
- The newest build wins. A concurrency group `review` on the workflow keeps one push run at a time, with its build and its deploy.
- The owner signs in there with the operator's account, which holds the `admin` claim.
  That session reads and writes production data under the production rules.
- A defect in merged code can damage the operator's own data.
  The scheduled backups of [ADR 0007](../adr/0007-data-model.md) restore it once the schedule of the [Automation stage](../roadmap.md#stage-8-automation) or step 11 of [Before cutover](../migration.md#before-cutover) is on.
  Before that, nothing restores it.
  Production holds no imported progress before cutover, per step 2 of [Cutover](../migration.md#cutover).

## Versions

release-please runs in manifest mode with one root package.

- `release-please-config.json`: package `.` with `release-type` `node`, `include-component-in-tag` `false`, `bump-minor-pre-major` `true` and `initial-version` `0.1.0`.
- `exclude-paths` lists the directories `.claude` and `tools/flow`. Each entry is a directory prefix. A commit that changes only files under them bumps no version and adds no changelog entry, because the flow is no part of the app. A commit that touches any other file counts by its type.
- A changelog line names each issue of a commit footer after the word "refs", also when the footer closes the issue. So the merge of a release PR closes no issue. Only the PR of a commit closes its issue, with `Closes #N`.
- `.release-please-manifest.json` starts empty. `initial-version` makes the first release PR propose `0.1.0`, because release-please starts at `1.0.0` without it.
- The first changelog collects the Conventional Commits of the whole history.
- A tag is `v<version>`. The release PR title is `chore(main): release <version>`.
- release-please updates `package.json`, `package-lock.json`, the manifest and `CHANGELOG.md`. Workspace packages keep no version.
- `package.json` holds `version` `0.0.0` until the first release PR merges. release-please would append a missing `version` as the last key.
- The manifest stays outside Biome. `{}` has no indent to keep, so release-please writes the updated manifest as `{".":"0.1.0"}` without spaces. That fails the Biome format check.
- Workflows `CI`, `Pull request`, `Gates` and `preview-build` skip the release PR. Its branch starts with `release-please--`. Its author is the release App bot. The bot also triggered the run. A push by anyone else to that branch runs every check.
- The owner squash-merges the release PR like any other PR.

The owner creates the GitHub App once.

- Repository permissions: Contents, Pull requests and Issues, each read and write. Issues covers the release labels.
- No webhook. Installed on this repository only.
- Repository variable `RELEASE_APP_CLIENT_ID`. Repository secret `RELEASE_APP_PRIVATE_KEY`.

## Production deploy

Workflow `deploy` runs on every push to `main` and on a manual run.

1. Job `release-please` runs only on a push. It makes an App token with `actions/create-github-app-token` and runs release-please.
2. Job `build` runs when `release_created` is `true` or on a manual run.
   After a release it checks out the merge commit, which carries the tag. A manual run checks out the run's commit on `main`.
   It runs `npm ci`, the app build and `npm run functions:build`. It uploads `app/dist` and `functions/lib` as artifacts.
   It fails when `FIREBASE_WEB_CONFIG`, `RECAPTCHA_SITE_KEY`, `LEGAL_CONTROLLER_NAME` or `LEGAL_CONTACT_EMAIL` is empty.
3. Job `production` runs after job `build` passed.
   It checks out the same commit, installs with `npm ci --ignore-scripts` and downloads both artifacts. A manual run takes the version from `package.json`.
   It authenticates as the production account and maps target `app` to the default site.
   It runs `firebase deploy --only firestore,functions,hosting:app --non-interactive --project <project id>`.
   A manual run with the input `force` adds `--force`.
4. It fetches `https://<project id>.web.app/version.json` up to 10 times, 30 seconds apart, and fails unless one response equals the new version.
   The Hosting CDN can serve the previous file for a short time after a release.
   The default Hosting domain works before the operator connects `<APP_DOMAIN>`.
5. It runs the Cloud Scheduler job of `reportRetry` with `gcloud scheduler jobs run`, so [Shipped fix](error-reports.md#shipped-fix) does not wait for the daily run.
   `roles/cloudscheduler.admin` of `ci-deploy` allows the run. The function writes the reports as the runtime account.
   The step has `continue-on-error` and a timeout of 1 minute, so it does not fail the deploy. The daily run covers a failed step.

- The Firebase CLI deploys in the order of the [Deploy order](../architecture.md#deploy-order).
  Its deploy phase creates the ruleset and deploys the indexes. Its release phase then releases the rules, the functions and Hosting.
- A failure stops the deploy. Earlier steps stay live. Rules accept the previous `schemaVersion`, so the old client keeps working, per the [invariants of ADR 0007](../adr/0007-data-model.md#invariants).
- "Re-run failed jobs" repeats the deploy. Each step is idempotent, except the invoker of a callable below.
  A re-run of job `production` alone needs the artifacts of job `build`. They stay for 30 days.
  When the job cannot read them, a re-run of job `build` builds the same commit again and runs job `production` after it.
  A manual run of `deploy.yml` builds and deploys the head of `main`, not the commit of the release.
- firebase-tools sets the public invoker of a callable only when it creates the function.
  A deploy that fails after the function exists can leave it without that invoker. Cloud Run then refuses each request before the function runs.
  The operator then grants `roles/run.invoker` to `allUsers` on the service of each callable:
  `gcloud run services add-iam-policy-binding <function name in lower case> --region=<region> --member=allUsers --role=roles/run.invoker --project <project id>`.
  A request without a token then gets the function's own `UNAUTHENTICATED` answer.
- An event-triggered function, such as the report trigger of [Report lifecycle](error-reports.md#report-lifecycle), needs two grants for the runtime account `functions-runtime`.
  The deploy does not make them. The operator makes them by hand.
  - `roles/eventarc.eventReceiver` on the project, once per project. Without it the deploy fails with `eventarc.events.receiveEvent` denied.
    The operator grants it:
    `gcloud projects add-iam-policy-binding <project id> --member=serviceAccount:functions-runtime@<project id>.iam.gserviceaccount.com --role=roles/eventarc.eventReceiver`.
  - `roles/run.invoker` on the service of each event-triggered function. The deploy leaves that service without an invoker.
    The operator grants it after the deploy:
    `gcloud run services add-iam-policy-binding <function name in lower case> --region=<region> --member=serviceAccount:functions-runtime@<project id>.iam.gserviceaccount.com --role=roles/run.invoker --project <project id>`.
- `npm run grants:check -- --project <project id>` checks the grants of `functions-runtime` and `doc-sync` that the task queues, the call of the deletion trigger, the changes of Auth users and the pause of the scheduled jobs need.
  It reads the IAM policy of the project, of each task queue with its service, of the service of `deletionSafetyNet` and of both service accounts, and the custom roles `runtimeAuthUsers` and `runtimeSchedulerJobs`. It changes nothing.
  It also reads the Auth setting of [Account deletion](platform.md#account-deletion).
  It reads the Auth config with the Application Default Credentials of [Admin claim script](app-mvp.md#admin-claim-script).
  It prints one line per grant or setting, `ok` or `missing`, and exits 1 on a missing one.
  The operator runs it with the operator's credentials after each production deploy and after each grant by hand.
- The first deploy of a function in a new region fails after every function is live, with `could not set up cleanup policy in location <region>`.
  firebase-tools then wants a cleanup policy for the container images of that region, and a non-interactive deploy cannot answer its question.
  The operator sets the policy once per region and then runs "Re-run failed jobs":
  `firebase functions:artifacts:setpolicy --location <region> --days 1 --force --project <project id>`.
  A release deploy does not pass `--force` to `firebase deploy`, because it would also delete functions missing from the source, Firestore indexes and field overrides missing from the source without a question.
  The exception is a manual run with `force`. A function that newly sets retry needs one such run once.
- The first event trigger of a project can fail once while the Eventarc service agent propagates. "Re-run failed jobs" then repeats the deploy.
- A concurrency group `deploy` without cancel keeps one deploy at a time.

## Domain

The operator connects the domain once, after the first live deploy.

1. Firebase console, Hosting, "Add custom domain", Quick setup.
2. A subdomain gets one CNAME record to the default Hosting domain.
   An apex domain gets A records and a TXT record. The TXT record stays in DNS.
3. Existing AAAA records go. Existing A and CNAME records of another provider go.
4. Hosting provisions the certificate, usually within a few hours and at most 24 hours.

- `firebase.json` holds no domain. The domain never enters git.
- The DNS record is not proxied, because a proxied name resolves to the proxy, not to Hosting.

## Exit checks

The [Delivery stage](../roadmap.md#stage-5-delivery) closed with one check per exit criterion.

| Criterion | Check |
|---|---|
| Preview deploy | The stage's next PR gets the `preview` comment with a `pr-<n>` URL that loads. |
| Version, changelog and production deploy | The merged release PR leaves tag `v0.1.0`, `CHANGELOG.md` on `main` and a green `production` job. |
| HTTPS at the domain | `curl --fail --head https://<APP_DOMAIN>/` returns 200. |
| Default sink | `gcloud logging sinks describe _Default --format='value(destination)'` names `default-eu`. |

## Open checks

Each fact below is unconfirmed. The PR that first depends on it runs the check.

| Fact | Check | Fallback |
|---|---|---|
| The Firebase CLI accepts impersonated federated credentials | The first `preview` run | An owner question |
| A `workflow_run` token carries `refs/heads/main` | The first `preview` run | The condition tests `assertion.event_name` and `assertion.job_workflow_ref` |
| A redeploy with `--expires` resets the expiry | `firebase hosting:channel:list` before and after | An owner question |
| The App permissions cover release-please | The first `release-please` run | Add the permission that the error names |
| release-please commits pass `tools/check-pr-commits.mjs` | The first release PR | An owner question |
| `ci-preview` releases the live channel of the review site | The first `preview` run after the merge | Add the role that the error names |

## Sources

- https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines (pool, provider, attribute condition, numeric ids)
- https://docs.cloud.google.com/iam/docs/federated-identity-supported-services (Cloud Run needs impersonation)
- https://docs.cloud.google.com/scheduler/docs/reference/rest/v1/projects.locations.jobs/run (a run needs `cloudscheduler.jobs.run` and an empty request body)
- https://firebase.google.com/docs/projects/iam/permissions (no custom roles for Hosting)
- https://firebase.google.com/docs/hosting/manage-hosting-resources (channel expiry, channel delete)
- https://firebase.google.com/docs/hosting/multisites (targets, `target:apply`)
- https://firebase.google.com/docs/hosting/custom-domain (TXT and A records, certificate time)
- https://docs.cloud.google.com/logging/docs/regionalized-logs (regional bucket, `_Default` sink update)
- https://docs.cloud.google.com/logging/docs/default-settings (default location needs an organization or folder)
- https://docs.github.com/en/actions/concepts/security/github_token (`GITHUB_TOKEN` events start no workflow)
- https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments (no environments for private repositories on GitHub Free)
- https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs (a re-run up to 30 days after the first run, a re-run of one job also re-runs the jobs that depend on it)
- https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference (cooldown, `default-days` for npm and github-actions)
- https://github.com/googleapis/release-please/blob/main/docs/manifest-releaser.md (manifest config)
- https://github.com/googleapis/release-please/blob/v17.13.1/src/strategies/base.ts (`initialReleaseVersion` returns `1.0.0` unless `initial-version` is set). release-please-action v5.0.4 bundles release-please 17.13.1
- https://github.com/googleapis/release-please/blob/v17.13.1/src/updaters/node/package-json.ts (sets `version` without a check, so a missing key lands last)
- https://github.com/googleapis/release-please/blob/v17.13.1/src/updaters/release-please-manifest.ts (keeps the indent of the old content. `{}` has none, so the updated manifest has no spaces)
- https://github.com/googleapis/release-please/blob/v17.13.1/src/changelog-notes/default.ts (replaces the closing keyword of the changelog template with "refs")
- `node_modules/firebase-tools/lib/commands/hosting-channel-deploy.js` of version 15.36.0, read on 2026-11-18 (`--expires` at most 30 days, default 7 days, `--no-authorized-domains`)
- `node_modules/firebase-tools/lib/deploy/index.js` and `lib/deploy/firestore/` of version 15.36.0, read on 2026-11-18 (target order firestore, functions, hosting, ruleset and indexes in the deploy phase, rules release in the release phase)
- `node_modules/firebase-tools/lib/hosting/config.js`, `lib/commands/hosting-channel-deploy.js` and `lib/serve/hosting.js` of version 15.36.0, read on 2026-11-24 (one config without `site` or `target` falls back to the default site, an unmapped target throws, `--only <t>` becomes `hosting:<t>`, the emulator serves each config and gives the first one the configured port)
