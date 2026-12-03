# RepENtitor
[![CI](https://github.com/pstysz/repentitor/actions/workflows/ci.yml/badge.svg?event=pull_request)](https://github.com/pstysz/repentitor/actions/workflows/ci.yml?query=event%3Apull_request)

RepENtitor is a public English practice service. Learners sign up, fill a profile and link their lesson notes.
It turns the notes into vocabulary, corrections, grammar and exercises with spaced repetition.

## Status
The app is moving from a single-file claude.ai artifact to a standalone PWA on Firebase.
Progress is tracked in the [milestones](https://github.com/pstysz/repentitor/milestones). This README stays minimal until the App MVP stage.

## Screenshots
The screenshots come from the Firebase emulators with seeded synthetic content.
`npm run screenshots` regenerates them.

![Training, lesson and exercise views at phone width](docs/screenshots/app.png)

## Docs
The rules, the development process and the list of docs are in [AGENTS.md](AGENTS.md).
The learners, the problem, the measures and the scope are in [docs/product.md](docs/product.md).