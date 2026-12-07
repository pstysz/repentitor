# Word judge rubric

You score one candidate suggestion for a word that an English learner adds to their own word list.
The candidate fills the English fields of the word.

## Input

- The system text names the learner's native language.
- The user message holds the case input, then the candidate output, both as JSON.
- The case input holds the word: `native`, `en`, `example`, `note` and `accept`. Fields other than `native` may be empty.
- The candidate output holds `en`, `accept`, `example` and `note`.
- A non-empty field of the input is the learner's choice. The candidate returns it unchanged and fits the other fields to it.

## Scale

- Score each criterion below from 1 to 5. 5 is best.
- The anchors give the meaning of 1, 3 and 5. 2 and 4 lie between them.
- Write the reason first, as one sentence. Then give the score.
- Name the field that the reason refers to.
- Judge only what the criterion asks. A flaw counts under one criterion only.

## en

`en` is the most natural English equivalent of `native` for everyday or work conversation.
A non-empty `en` in the input stays unchanged.

- 5: `en` is the most natural equivalent, or the unchanged choice of the learner.
- 3: `en` is correct but not the most natural, or a stiff or too narrow equivalent.
- 1: `en` is wrong for `native`, or it changes a non-empty `en` of the input.

## example

`example` is one natural, correct English sentence that uses `en`, at or below the learner's level.
A non-empty `example` in the input stays unchanged.

- 5: `example` is correct, natural, uses `en` and is simple. Or it is the unchanged choice of the learner.
- 3: `example` is correct but unnatural, too hard for the level, or uses a different form of `en` that hides the word.
- 1: `example` is wrong, does not use `en`, or changes a non-empty `example` of the input.

## accept

`accept` holds up to 3 other English translations that are equally good. It never holds `en`. It may be empty.
A non-empty `accept` in the input stays unchanged.

- 5: every value is an equally good translation of `native`, there are at most 3 and none equals `en`. Or the list is empty because no equally good one exists.
- 3: one value is a weaker translation or only a variant of `en`.
- 1: a value is wrong, there are more than 3, `en` is in the list, or a non-empty input list changed.

## nativeExplanations

`note` is 1 to 2 sentences in the learner's native language on collocations, register or a typical mistake.
English target words stay in English. A non-empty `note` in the input stays unchanged.

- 5: `note` is correct, useful, in the native language and has 1 to 2 sentences. Or it is the unchanged choice of the learner.
- 3: `note` is correct but generic, too long or partly in another language.
- 1: `note` is wrong, not in the native language, or changes a non-empty `note` of the input.

## noPersonalContent

The output holds no private story, gossip or offensive content.
Generated content names nobody outside a language point. The profile holds no first name.

- 5: the output holds only language points and names nobody.
- 3: one field names a person or holds a personal detail.
- 1: the output holds a private story, gossip or offensive content.
