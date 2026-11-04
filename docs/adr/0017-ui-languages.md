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

## Decision
Keep UI text in message catalogs, with `en` and `pl` from the start.
A new language is a new catalog file.
The default follows the browser and the profile overrides it.
Explanations use the profile's native language, which can be any language the model supports.
The target language is English only.

## Consequences
- Positive: adding a UI language needs no code change.
- Positive: explanations reach more learners than the UI languages cover.
- Negative: every string needs a catalog key.
- Negative: model-written explanations in rarer languages vary in quality.
