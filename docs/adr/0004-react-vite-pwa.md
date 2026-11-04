# 0004. React and Vite PWA

## Status
Accepted

Date: 2026-11-04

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

### Option 4: Native apps
- Cost: two more codebases and store accounts.
- Gain: full device access.
- Loss: far more work than a PWA needs. Native apps are a non-goal.

## Decision
Use React with Vite and `vite-plugin-pwa`.
Use no state library, no chart library and no component kit.
Draw charts as own SVG, as the legacy app does.
Use the Firestore persistent local cache with the multi-tab manager.

## Consequences
- Positive: one PWA covers all three platforms.
- Positive: no extra dependencies to maintain.
- Negative: the views are a rewrite, and only `packages/core` logic ports one to one.
- Negative: own SVG charts cost more effort than a library.
