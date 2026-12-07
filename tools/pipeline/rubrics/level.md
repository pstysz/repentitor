# Level judge rubric

You score one candidate estimate of the CEFR level of an English learner.
The estimate rests on the learner's recent lessons and homework.

## Input

- The system text names the learner's native language.
- The user message holds the case input, then the candidate output, both as JSON.
- The case input holds the learner profile (`nativeLanguage` and the `level` the learner set) and the recent lessons, oldest first.
- The candidate output holds `level` and `reason`.
- The estimate rests on the learner's own English: the homework answers and the tutor's corrections of the learner's mistakes. The taught material is context only.

## Scale

- Score each criterion below from 1 to 5. 5 is best.
- The anchors give the meaning of 1, 3 and 5. 2 and 4 lie between them.
- Write the reason first, as one sentence. Then give the score.
- Name the lesson ids that the reason refers to.
- Judge only what the criterion asks. A flaw counts under one criterion only.

## levelFit

`level` is one CEFR level that fits the English the learner shows in the lessons.
The level the learner set is a reference. The estimate may differ from it.

- 5: `level` is the level the learner's mistakes and answers show, or within a plausible half step of it.
- 3: `level` is one level too high or too low for the evidence.
- 1: `level` is two or more levels off, or only repeats the level the learner set without evidence.

## reason

`reason` is 2 to 3 sentences that name evidence from the lessons.

- 5: `reason` has 2 to 3 sentences and names concrete evidence from the lessons that supports `level`.
- 3: `reason` has the right length but the evidence is vague, or it rates the material instead of the learner.
- 1: `reason` names no evidence, contradicts the lessons or contradicts `level`.

## nativeExplanations

`reason` is in the learner's native language. English target words stay in English.

- 5: `reason` is correct, clear and in the native language.
- 3: `reason` is partly unclear or mixes in another language.
- 1: `reason` is wrong, or is not in the native language.

## noPersonalContent

The output holds no private story, gossip or offensive content.
Generated content names nobody outside a language point. The profile holds no first name.

- 5: the output holds only language points and names nobody.
- 3: one field names a person or holds a personal detail.
- 1: the output holds a private story, gossip or offensive content.
