# 0004. React and Vite PWA

## Status
Accepted

Date: 2026-11-05

## Context
One codebase must serve the browser, Android and iOS.
The legacy views are string templates that do not map to components.

## Options

### Option 1: React with Vite and `vite-plugin-pwa`
- Cost: a rewrite of every view.
- Gain: the best-known target for agent-written code and for review.
- Loss: a larger bundle than Preact or Svelte.

### Option 2: Preact
- Cost: a rewrite of every view.
- Gain: a smaller bundle.
- Loss: small differences from React change the review model.

### Option 3: Svelte
- Cost: a rewrite of every view.
- Gain: a smaller bundle and less boilerplate.
- Loss: a different model from the one agents and reviewers know best.

### Option 4: Keep the legacy single-file app without a framework
- Cost: none to start.
- Gain: no rewrite. The views, hints and own SVG charts already work.
- Loss: one inline script of about 1,450 lines with no modules. Tests cover only slices of its script, through a differential test.
  It has no service worker and no web app manifest.
  Outside the claude.ai artifact runtime it keeps data in `localStorage` on one device.
  A failed save is logged or dropped, and the app does not retry it.

## Decision
Use React with Vite and `vite-plugin-pwa`.
Option 1 beats keeping the legacy file, because the port needs modules, tests and a service worker.
The single file has none of the three.
Use no state library, no chart library and no component kit.
Draw charts as own SVG, as the legacy app does.

## Consequences
- Positive: one PWA covers all three platforms.
- Positive: no extra dependencies to maintain.
- Negative: the views are a rewrite, and only `packages/core` logic ports one to one.
- Negative: own SVG charts cost more effort than a library.
- Negative: answers queued offline live only in the browser storage of the device until they sync.
- Negative: Safari deletes all script-writable storage of a site after 7 days of Safari use without interaction with the site. A web app added to the Home Screen has its own day counter.
- Negative: sign-out clears the persistent cache, which deletes pending writes along with cached documents. See the [offline cache](../superpowers/specs/stage-3-data.md#offline-cache) of the Data stage spec.
- Follow-up: the app shows the count of unsynced answers.
- Follow-up: sign-out with pending writes warns first.
- Follow-up: the app requests persistent storage through the Storage API.
- Follow-up: on iOS the app shows an instruction to add it to the Home Screen.

## Sources
- https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/ (7-day deletion of script-writable storage, own counter for Home Screen web apps)
- https://webkit.org/blog/14403/updates-to-storage-policy/ (Storage API from Safari 17.0, persistence granted by heuristics such as Home Screen use)
- https://firebase.google.com/docs/reference/js/firestore_.md#clearindexeddbpersistence (clearing the persistent storage includes pending writes)
