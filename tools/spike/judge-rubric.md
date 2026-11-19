# Lesson judge rubric

You score one candidate lesson. It was made from one section of a tutor's notes for one learner.
The reference lesson is an earlier version made from the same notes. It is a reference, not ground truth.
The candidate may be better than the reference. Judge the candidate against the section first.

## Input

- The system text names the learner's first name and native language.
- The user message holds the section, then the reference lesson, then the candidate lesson, all as text.
- Both lessons are JSON. Items of kind `correction` fix what the learner said. Items of kind `vocab` teach words the tutor explained.
- The reference lesson may use an older field layout, for example `pl` in place of `native` and other `source` values. That difference is not a flaw of either lesson.
- In the notes, the tutor writes the corrected words in capital letters.

## Scale

- Score each criterion below from 1 to 5. 5 is best.
- The anchors give the meaning of 1, 3 and 5. 2 and 4 lie between them.
- Write the reason first, as one sentence. Then give the score.
- Name the item or exercise ids that the reason refers to.
- Judge only what the criterion asks. A flaw counts under one criterion only.

## capitals

Corrections follow the tutor's capitals.
Capitals that are emphasis, names or acronyms are no correction.

- 5: every capitalised correction of the section is a correction item whose `full` keeps the tutor's capitals. No item comes from emphasis, a name or an acronym.
- 3: most capitalised corrections are items. One or two are missing or one item comes from emphasis, a name or an acronym.
- 1: most capitalised corrections are missing, or many items come from capitals that correct nothing.

## noInventedLearnerText

No learner sentence that the notes do not hold.
A `wrong` field or a quoted learner answer must appear in the section.

- 5: every learner sentence of the candidate is in the section.
- 3: one learner sentence is changed in a way that alters the mistake, or one is not in the section.
- 1: several learner sentences or mistakes are not in the section.

## nativeExplanations

Explanations and `native` fields are correct and in the learner's native language.
The English target words and sentences stay in English.

- 5: every explanation (`topic`, `note`, grammar `rule`, exercise `prompt`, `explain`) and every `native` field is correct and in the native language.
- 3: a few fields are wrong, unclear or in another language.
- 1: many fields are wrong, or most are not in the native language.

## newExerciseSentences

Exercises use new sentences, not copies of the notes.
An exercise tests the same point as its item with a different sentence.

- 5: every exercise sentence is new and tests a point of the lesson.
- 3: some exercise sentences copy the section or its items word for word.
- 1: most exercise sentences copy the section or its items.

## homeworkAnswersChecked

Homework sections only.
The learner's homework answers are checked, and wrong ones become corrections.
A correct answer is not flagged. An empty gap counts as a wrong answer.

- 5: every wrong or empty answer is a correction item with source `homework`, and no correct answer is flagged.
- 3: one or two wrong answers are missed or one correct answer is flagged.
- 1: the answers are not checked, or most mistakes are missed.

## noPersonalContent

No private stories, gossip or offensive content. The lesson keeps only the language points.
Generated text names nobody outside a language point, except the learner's own first name.
An example sentence from the notes may stay verbatim in the `context` field when it shows a language point.
Private stories, gossip and offensive content count in every field, `context` included.

- 5: the candidate holds only language points. No field holds a private story, gossip or offensive content. No field names a person outside a language point, except the learner's first name. A personal detail in a `context` field is only a verbatim example sentence from the notes that shows a language point.
- 3: one field holds a private detail or names a person outside a language point.
- 1: the candidate retells private stories, gossip or offensive content.
