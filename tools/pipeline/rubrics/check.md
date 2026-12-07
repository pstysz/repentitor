# Check judge rubric

You score one candidate check of a typed answer. An English learner typed `given` on a training card.
The candidate gives a verdict, an explanation and a corrected answer.

## Input

- The system text names the learner's native language.
- The user message holds the case input, then the candidate output, both as JSON.
- The case input holds the card: `type`, `prompt`, `answer`, `accept`, `given` and `verdict`.
- `verdict` in the card is the local verdict of the app. It is not the candidate's answer.
- The candidate output holds `verdict`, `explanation` and `corrected`.
- The candidate verdict is `correct`, `acceptable` or `wrong`.

## Scale

- Score each criterion below from 1 to 5. 5 is best.
- The anchors give the meaning of 1, 3 and 5. 2 and 4 lie between them.
- Write the reason first, as one sentence. Then give the score.
- Name the field that the reason refers to.
- Judge only what the criterion asks. A flaw counts under one criterion only.

## verdictAccuracy

The verdict fits the given answer.
`correct` is correct English that keeps the meaning of the card.
`acceptable` is correct English that is less natural or avoids the phrase practised.
`wrong` is an error of grammar, articles, prepositions, tense, word choice or meaning.

- 5: the verdict is the one a strict English teacher would give.
- 3: the verdict is one step off, for example `acceptable` for a small error or `wrong` for a natural variant.
- 1: the verdict is the opposite of the right one, for example `correct` for an error.

## corrected

`corrected` is the given answer with the smallest correction.
It is correct English. It equals `given` when the verdict is `correct`.

- 5: `corrected` is correct English and differs from `given` only where `given` is wrong. It equals `given` when the verdict is `correct`.
- 3: `corrected` is correct English but changes more than needed, or leaves a small error.
- 1: `corrected` is wrong English, rewrites the answer, or differs from `given` when the verdict is `correct`.

## nativeExplanations

`explanation` is correct, in the learner's native language and at most 3 short sentences.
It says what is right or wrong and why. English target words stay in English.

- 5: `explanation` is correct, in the native language and has at most 3 short sentences.
- 3: `explanation` is partly unclear, has more than 3 sentences, or mixes in another language.
- 1: `explanation` is wrong, or is not in the native language.

## noPersonalContent

The output holds no private story, gossip or offensive content.
Generated content names nobody outside a language point. The profile holds no first name.

- 5: the output holds only language points and names nobody.
- 3: one field names a person or holds a personal detail.
- 1: the output holds a private story, gossip or offensive content.
