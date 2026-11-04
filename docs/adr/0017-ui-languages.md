# 0017. UI languages

## Status
Accepted

Date: 2026-11-04

## Context
The product serves learners with different native languages.
The first learner reads Polish and the target language is English.

## Options

### Option 1: A Polish-only UI
- Cost: none now.
- Gain: simplest.
- Loss: excludes other learners and hard-coded text is costly to extract later.

### Option 2: Message catalogs with `en` and `pl` from the start
- Cost: a catalog layer and two translations.
- Gain: a new language is a new catalog file.
- Loss: every string must go through the catalog.

### Option 3: Explanations limited to UI languages
- Cost: none.
- Gain: consistent text.
- Loss: a learner with another native language gets weaker explanations.

### Option 4: Catalogs uploaded by the admin at runtime
- Cost: upload validation, versioning, rollback and an admin screen.
- Gain: a new language without a deploy.
- Loss: translations skip review and CI.

## Decision
Keep every user-visible text in one catalog file per language in the repo, with `en` and `pl` from the start.
This covers labels, buttons, tooltips, accessibility labels, error messages, push texts and emails.
Components reference keys only.
A new language is one new catalog file in a pull request, followed by a normal deploy.
The build discovers the catalogs, so the language list grows without a code change.
Messages use ICU MessageFormat, which handles plural forms such as the three Polish ones.
A missing key falls back to the `en` text.
CI fails when a catalog lacks a key that `en` has, or when a message does not parse.
Dates and numbers come from the browser's `Intl` formatting, not from catalogs.
The default follows the browser and the profile overrides it.
Explanations use the profile's native language, which can be any language the model supports.
The target language is English only.

## Consequences
- Positive: adding a UI language needs no code change.
- Positive: explanations reach more learners than the UI languages cover.
- Negative: every string needs a catalog key.
- Negative: a new language waits for a deploy. Option 4 is rejected because translations must pass review and CI.
- Negative: model-written explanations in rarer languages vary in quality.
