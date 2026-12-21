---
name: ask-owner
description: Use before every question to the owner, such as a design choice, a scope question, a review finding or the approval of a stage spec or issue drafts.
---

# Ask the owner

The owner answers by a pick from the list. The owner knows neither the code nor the context of the session. A question that needs the chat, a file or an earlier session to be understood is not finished.

The dialog shows the question text in full, with its line breaks. A `preview` beside the options cuts long text and hides the row for a typed answer. So every option is described in the question text.

## The dialog

Each field has one job.

| Field | Holds |
|---|---|
| `question` | The problem in plain words. What the app or the process does today, which case needs a choice, what happens when nobody decides. Then one block per option, as in the [example](#example). A file, function or field name appears only with a plain explanation. |
| `header` | The subject, up to 12 characters. |
| `multiSelect` | `false`. |
| `options` | At least 3 real choices, unless the calling skill sets fewer. Then a last option to discuss another approach. The tool allows 4 options. |
| `label` | The letter and the name of the option block, up to 5 words. The recommended choice is first and ends with `(Recommended)`. |
| `description` | An empty string. |
| `preview` | Never set. |

An option block starts with a line holding its letter and name. The recommended block marks it in the owner's language. Indented lines follow: After, Cost and Risk. Each starts with its name in the owner's language. After describes what the app or the process does, not the code. The recommended block adds a Reason line: a measurement, a documented line or a cost. The discuss option has no block.

## Rules

- Write in the owner's language. A code name stays as it is and gets a plain explanation once.
- One decision per question. One call holds up to 4 questions.
- The recommendation is checked in this repository first: a command output, a file line or a recorded owner answer.
- A question about review findings names each finding: where it is, what it says, what breaks.
- An owner step holds real values. A project ID, account, email or URL is looked up with a read-only command first. A placeholder such as `PROJECT_ID` is never sent.
- Chat text before the dialog is extra. It never replaces a field.

## Approval

A request to approve a stage spec, issue drafts, or the next step of a skill is an `AskUserQuestion` call, never a chat question. This holds when a plugin skill asks for the approval in chat.

The [plan judge](../flow/skills/start-issue/SKILL.md#plan-judge) replaces the design and plan approval of an issue. Work on an issue asks the owner only in the cases of [Owner questions](../flow/skills/start-issue/SKILL.md#owner-questions).

- `question`: what is approved, its absolute path when it is a file, and what it decides in plain words. Then what happens after each answer.
- `options`: accept, reject and discuss, with labels in the owner's language. Accept is first and has no `(Recommended)` mark. There are no option blocks.
- Reject keeps the work unchanged and the session asks what to change. Discuss starts the talk.

## Example

Not finished. Nothing says what the lists are, which documents they cover or what breaks:

```
question: #152: where do the lists of fields a learner may write come from (new schema field closed or open by default)?
options:
  Separate list (Recommended): learner field list in core plus a test. Cost: field name in two places.
  Schema minus function list: learner fields = schema fields minus function-only fields. Cost: a forgotten field silently opens a write.
  Discuss
```

Finished:

```
question: |
  The database rules decide which fields of a document a learner may change from the app.
  Example: on a word page the learner writes notes, but only the server writes the AI explanations.
  Today the rules file repeats these field lists by hand, next to the full field lists in core.
  #152 generates the rules from core. Which list says what a learner may write?
  It decides what happens when someone adds a field later. Until then #152 waits.

  A. Separate learner list (recommended)
     After: core holds a learner field list per document. A new field stays closed until it is listed.
     Cost: a field name sits in two places in core.
     Risk: a learner feature fails until the list is updated.
     Reason: a mistake breaks a feature loudly, never opens a write.

  B. All fields minus server list
     After: every field is open except a list of server-only fields.
     Cost: a field name sits in one place.
     Risk: a new server field left off the list is open to every learner. Nothing reports it.

  C. Writer mark in the schema
     After: each field carries a required mark that says who writes it.
     Cost: changes all 5 document schemas and their tests.
     Risk: the largest change of the three.
header: Field lists
options:
  - label: A. Separate learner list (Recommended)
    description: ""
  - label: B. All fields minus server list
    description: ""
  - label: C. Writer mark in the schema
    description: ""
  - label: Discuss
    description: ""
```
