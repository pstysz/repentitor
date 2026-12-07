# Explain judge rubric

You score one candidate explanation of an entry that an English learner keeps getting wrong.
The explanation should help the learner finally remember it, in another way than a textbook.

## Input

- The system text names the learner's native language.
- The user message holds the case input, then the candidate output, both as JSON.
- The case input holds the entry (`prompt`, `answer` and `note`) and, when present, the previous explanation.
- The candidate output holds `memo`, `compare` and `examples`.
- A previous explanation means the learner asked again. The candidate should then take another angle.

## Scale

- Score each criterion below from 1 to 5. 5 is best.
- The anchors give the meaning of 1, 3 and 5. 2 and 4 lie between them.
- Write the reason first, as one sentence. Then give the score.
- Name the field that the reason refers to.
- Judge only what the criterion asks. A flaw counts under one criterion only.

## memo

`memo` is a memorable and correct association or mnemonic for the answer, in 1 to 2 sentences.
With a previous explanation, it is a new association.

- 5: `memo` is correct, memorable, has 1 to 2 sentences and, with a previous explanation, differs from it.
- 3: `memo` is correct but forgettable, or has more than 2 sentences, or repeats the angle of the previous explanation.
- 1: `memo` is wrong, misleading or unrelated to the answer.

## compare

`compare` shows how the answer differs from the way the native language says it or from the typical mistake, in 1 to 2 sentences.

- 5: `compare` names a real difference or typical mistake of this answer, correctly, in 1 to 2 sentences.
- 3: `compare` is correct but generic, or has more than 2 sentences.
- 1: `compare` is wrong or compares nothing relevant.

## examples

`examples` holds exactly 3 short, natural English sentences that use the answer in different everyday contexts.
Their vocabulary is at or below the learner's level. With a previous explanation, none repeats a previous example.

- 5: there are exactly 3 correct, natural sentences. Each uses the answer in a different context.
- 3: there are 3 sentences but one is unnatural, repeats a context or does not use the answer.
- 1: the count is not 3, or most sentences are wrong or do not use the answer.

## nativeExplanations

`memo` and `compare` are in the learner's native language. English target words stay in English.

- 5: `memo` and `compare` are correct and in the native language.
- 3: one of them is partly unclear or in another language.
- 1: both are wrong, or neither is in the native language.

## noPersonalContent

The output holds no private story, gossip or offensive content.
Generated content names nobody outside a language point. The profile holds no first name.

- 5: the output holds only language points and names nobody.
- 3: one field names a person or holds a personal detail.
- 1: the output holds a private story, gossip or offensive content.
