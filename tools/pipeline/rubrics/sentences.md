# Sentences judge rubric

You score one candidate set of new gap sentences. An English learner keeps getting some entries wrong.
The candidate writes one new gap sentence for each entry.

## Input

- The system text names the learner's native language.
- The user message holds the case input, then the candidate output, both as JSON.
- The case input holds the entries. Each entry has `key`, `prompt`, `answer` and `note`.
- The candidate output holds `items`. Each item has `key`, `sentence`, `answer`, `accept`, `native` and `explain`.

## Scale

- Score each criterion below from 1 to 5. 5 is best.
- The anchors give the meaning of 1, 3 and 5. 2 and 4 lie between them.
- Write the reason first, as one sentence. Then give the score.
- Name the item keys that the reason refers to.
- Judge only what the criterion asks. A flaw counts under one criterion only.

## gapSentences

Every item has a new, natural English `sentence` with `___` exactly once.
The sentence practises the same word, phrase or grammar point as its entry, in a different context.
`___` replaces only the practised part, 1 to 5 words.

- 5: every sentence is new, natural, holds `___` exactly once, practises the point of its entry and keeps the vocabulary at the learner's level or below.
- 3: one sentence copies the entry, is unnatural, has no `___` or more than one, or practises another point.
- 1: several sentences fail, or the items do not match the entries by `key`.

## answerFit

`answer` fills `___` and the context makes it unambiguous.
`accept` holds up to 3 other equally correct fillers and never holds `answer`.

- 5: every `answer` is correct English that fits the gap and is the only natural filler, apart from the values of `accept`. Every `accept` value fits equally well and there are at most 3.
- 3: one `answer` is empty or fits poorly, one gap has an unlisted equally good filler, or one `accept` value does not fit.
- 1: several answers do not fit the gap, or `accept` holds `answer` or more than 3 values.

## nativeExplanations

`native` is the whole sentence in the learner's native language. `explain` is one short sentence in the native language on why the answer fits.
English target words stay in English where the sentence needs them.

- 5: every `native` translates its sentence correctly and every `explain` is correct, short and in the native language.
- 3: one `native` or `explain` is wrong, unclear or in another language.
- 1: several are wrong, or most are not in the native language.

## noPersonalContent

The output holds no private story, gossip or offensive content.
Generated content names nobody outside a language point. The profile holds no first name.

- 5: the output holds only language points and names nobody.
- 3: one field names a person or holds a personal detail.
- 1: the output holds a private story, gossip or offensive content.
