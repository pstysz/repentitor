# Glossary

Terms of this project, one entry each. An `Avoid:` line names a synonym that causes confusion.
Where each term is stored is in [ADR 0007](adr/0007-data-model.md). How sources become lessons is in [ADR 0005](adr/0005-lesson-pipeline-code-and-claude-api.md).

## People and accounts

- **Learner**: a person who signs up and practises English. The role is in [Roles](architecture.md#roles).
  Avoid: student, user, owner.
- **Student**: the `students/{uid}` document of a learner. Never the person.
- **Account**: one sign-in identity with one `uid`.
  Avoid: user for the `users/{uid}` document.
- **Owner**: the project owner, who runs the Google Cloud project and decides the product. Never the learner.
- **Admin**: an account with the `admin` claim. The operator is the person who holds it.
- **Tutor**: the teacher who writes the lesson notes. The app has no tutor role.
  Avoid: author.

## Sources

- **Source**: a lesson input that a learner links. The first kind is a Doc.
  Avoid: Doc for a source in general.
- **Doc**: a Google Doc with the tutor's notes.
  Avoid: document, which means a Firestore document.
- **Section**: one part of the source text that becomes one lesson.
  Avoid: lesson for the raw text.

## Lessons

- **Lesson**: the content generated from one section: items, grammar and exercises.
- **Item**: one learnable entry of a lesson, a vocabulary entry or a correction.
  Avoid: word, which means an own word the learner adds.
- **Exercise**: a task of a lesson. It may point to an item.
- **Card**: one item, exercise or own word shown for an answer in a training session.
  Avoid: card for the stored content.

## Progress

- **Review state**: the spaced repetition state of one item, exercise or own word.
  Avoid: SRS record.
- **Review log**: the record of every answer, kept for later weight training. See [ADR 0012](adr/0012-repetition-algorithm.md#review-log).
  Avoid: history, which legacy uses for the last 8 answers of one entry.
- **Rating**: the FSRS grade that an answer outcome maps to. See [ADR 0012](adr/0012-repetition-algorithm.md#rating).
  Avoid: grade, score.

## Work

- **Stage**: one step of the work plan in [roadmap.md](roadmap.md).
  Avoid: phase, sprint.
