# Glossary

Terms of this project, one entry each. An `Avoid:` line names a synonym that causes confusion.

## People and accounts

- **Learner**: a person who signs up and practises English. The role is in [Roles](architecture.md#roles).
  Avoid: student (the document), user, owner.
- **Student**: the `students/{uid}` document with the learner profile and, under it, the learning data. Never the person.
  Avoid: student for the person.
- **Account**: one sign-in identity with one `uid`. Its settings live in `users/{uid}`, its learning data under `students/{uid}`.
  Avoid: user for the `users/{uid}` document.
- **Owner**: the project owner, who runs the Google Cloud project and decides the product. Never the learner.
- **Admin**: an account with the `admin` claim. It manages accounts, costs and reports through functions.
  The operator is the person who holds this role. The operator also trains as a learner.
- **Tutor**: the teacher who writes the lesson notes in a Doc and shares it with the learner. The app has no tutor role.
  Avoid: author.

## Sources

- **Source**: a lesson input linked by a learner, stored in `students/{uid}/sources/{sourceId}`.
  The first adapter reads a Doc. Others, such as a Word upload, come later.
  Avoid: Doc for a source in general.
- **Doc**: a Google Doc with the tutor's notes. One Doc links to one account.
  Avoid: document, which means a Firestore document.
- **Section**: one part of the source text, split at a `# Lesson N` or `# HOMEWORK N` heading.
  Core code hashes each section. Only new or changed sections go to the model.
  Avoid: lesson for the raw text.

## Lessons

- **Lesson**: the content generated from one section, stored in `students/{uid}/lessons/{lessonId}`.
  It holds items, grammar and exercises. One section makes one lesson or one homework.
- **Item**: one learnable entry of a lesson, a vocabulary entry or a correction.
  Avoid: word, which means an own word the learner adds to a word page.
- **Exercise**: a task of a lesson of type gap, choice, fix or translate. It may point to an item.
- **Card**: one item, exercise or own word shown for an answer in a training session.
  Avoid: card for the stored content.

## Progress

- **Review state**: the spaced repetition state of one item, exercise or own word.
  Its stored shape is the entry state, in `progress/{lessonId}` or a word page.
  Avoid: SRS record.

## Work

- **Stage**: one step of the work plan in `docs/architecture.md`.
  Avoid: phase, sprint.
