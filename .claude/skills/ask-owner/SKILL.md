---
name: ask-owner
description: Use before every AskUserQuestion call to the owner, such as a design choice, a scope question or a review finding. The action question of task-end-report follows that skill instead.
---

# Ask the owner

The owner may see only the dialog. It hides the chat while it is open. The owner knows neither the code nor the context of the session. A question that needs the chat, a file or an earlier session to be understood is not finished.

## The dialog

Each field has one job.

| Field | Holds |
|---|---|
| `question` | The problem in plain words. What the app or the process does today, which case needs a choice, what happens when nobody decides. A file, function or field name appears only with a plain explanation. |
| `header` | The subject, up to 12 characters. |
| `multiSelect` | `false`, unless the calling skill sets `true`. `preview` renders only for a single choice. With `true`, options have no `preview` and the `description` is the whole summary. |
| `options` | At least 3 real choices, unless the calling skill sets fewer. Then a last option to discuss another approach. The tool allows 4 options. |
| `label` | The choice, up to 5 words. The recommended choice is first and ends with `(Recommended)`. |
| `description` | One line: what the choice does. The recommended choice adds its reason: a measurement, a documented line or a cost. |
| `preview` | Five blocks: Now, After, Cost, Gain, Risk. Each starts with its name in the owner's language. Now and After describe what the app or the process does, not the code. The discuss option has none. |

## Rules

- Write in the owner's language. A code name stays as it is and gets a plain explanation once.
- One decision per question. One call holds up to 4 questions.
- The recommendation is checked in this repository first: a command output, a file line or a recorded owner answer.
- A question about review findings names each finding: where it is, what it says, what breaks.
- Chat text before the dialog is extra. It never replaces a field.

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
question: The database rules decide which fields of a document a learner may change from the app.
  Example: on a word page the learner writes notes, but only the server writes the AI explanations.
  Today the rules file repeats these field lists by hand, next to the full field lists in core.
  #152 generates the rules from core. Which list says what a learner may write?
  It decides what happens when someone adds a field later. Until then #152 waits.
header: Field lists
options:
  - label: Separate learner list (Recommended)
    description: Core lists the learner fields per document. A new field stays closed. Reason: a mistake breaks a feature loudly, never opens a write.
    preview: |
      Now    The rules file lists learner fields by hand.
      After  Core holds a learner field list per document.
             A test checks each name is a real field.
             A new field stays closed until it is listed.
      Cost   A field name sits in two places in core.
      Gain   A forgotten field breaks a feature visibly.
      Risk   A learner feature fails until the list is updated.
  - label: All fields minus server list
    description: The learner may write every field except a list of server-only fields.
    preview: |
      Now    The rules file lists learner fields by hand.
      After  Every field is open except the server-only list.
      Cost   A field name sits in one place.
      Gain   Less to maintain.
      Risk   A new server field left off the list is open
             to every learner. Nothing reports it.
  - label: Writer mark in the schema
    description: Each schema field says who writes it, learner or server.
    preview: |
      Now    The rules file lists learner fields by hand.
      After  Each field carries a required writer mark.
      Cost   Changes all 5 document schemas and their tests.
      Gain   One place per field, closed unless marked.
      Risk   The largest change of the three.
  - label: Discuss
    description: Another approach.
```
