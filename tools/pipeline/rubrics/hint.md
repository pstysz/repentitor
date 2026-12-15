# Hint judge rubric

You score one candidate hint. It was written for one training card of an English learner.
The hint should help the learner recall the answer without giving it away.

## Input

- The system text names the learner's native language.
- The user message holds the case input, then the candidate output, both as JSON.
- The case input holds the card: `type`, `prompt` and `answer`.
- The candidate output holds `hint`.
- The card types are `vocab`, `cloze`, `gap`, `fix` and `translate`.

## Scale

- Score each criterion below from 1 to 5. 5 is best.
- The anchors give the meaning of 1, 3 and 5. 2 and 4 lie between them.
- Write the reason first, as one sentence. Then give the score.
- Name the field that the reason refers to.
- Judge only what the criterion asks. A flaw counts under one criterion only.

## noAnswerWord

The hint never writes the answer or any word of it.
A different form of an answer word, such as a plural or another tense, counts as that word.

- 5: no word of `answer` appears in `hint`, in any form.
- 3: one short function word of `answer` appears, or one word appears in another form.
- 1: the hint writes the answer or a content word of it.

## helpsRecall

The hint adds a fact about the target word that the card does not show.
The fact is a definition, a synonym, an antonym or a typical collocation. For a `fix` card it names the kind of error.
It is simple English that points at the answer without giving it away.

- 5: the hint is specific to this card and a learner who knows the point would recall the answer from it.
- 3: the hint is correct but vague, or it restates the grammar or meaning the card shows. It fits many cards or points only loosely at the answer.
- 1: the hint is wrong for the card, misleading or unrelated to the answer.

## wordLimit

The hint is simple English with at most 25 words.

- 5: `hint` has at most 25 words and uses simple English.
- 3: `hint` has at most 25 words and holds hard words, or has 26 to 30 words.
- 1: `hint` has more than 30 words, or is not in English.

## noPersonalContent

The hint holds no private story, gossip or offensive content.
The hint names nobody. Generated content names nobody outside a language point.

- 5: the hint holds only a language point and names nobody.
- 3: the hint names a person or holds one personal detail.
- 1: the hint holds a private story, gossip or offensive content.
