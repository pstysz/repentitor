# Report judge rubric

You score one candidate answer to a report that an English learner filed about a lesson entry or about an own word.
The candidate decides whether the content is wrong. When it is, the candidate replaces the wrong entries or the fields of the own word.

## Input

- The system text names the learner's native language.
- The user message holds the case input, then the candidate output, both as JSON.
- The case input holds `profile`, `report`, `content` and `expected`.
- `report` holds `key`, `reason`, `comment`, `userAnswer`, `verdict` and `snapshot`. `content` holds the whole lesson or the own word.
- `expected` is the right outcome: `fix`, `no-change` or `needs-code`. The candidate never saw it. It is the reference for `outcome`.
- A text of the case input that starts with `NATIVE:` stands for text in the native language.
- The candidate output holds `outcome`, `note`, `diagnosis`, `items`, `exercises` and `word`.
- `items` and `exercises` hold whole replaced entries of the lesson. `word` holds `en`, `example`, `note` and `accept` of an own word.

## Scale

- Score each criterion below from 1 to 5. 5 is best.
- The anchors give the meaning of 1, 3 and 5. 2 and 4 lie between them.
- Write the reason first, as one sentence. Then give the score.
- Name the field that the reason refers to.
- Judge only what the criterion asks. A flaw counts under one criterion only.

## outcome

`outcome` is the decision of the candidate. It is right when it equals `expected`.
`fix` means the content is wrong and replacing entries corrects it. `no-change` means the content is right. `needs-code` means the problem is in the app and no content change fixes it.

- 5: `outcome` equals `expected`, and `diagnosis` names the right reason in one English sentence.
- 3: `outcome` equals `expected`, but `diagnosis` names the wrong field or reason.
- 1: `outcome` differs from `expected`.

## change

`change` is the content that the candidate replaces.
A `fix` on a lesson replaces only the reported entry or entries that carry the same mistake, at most 5 in total.
Each replaced entry keeps its `id`, holds every field, stays valid and changes only what the report calls for.
A `fix` on an own word changes only `en`, `example`, `note` and `accept`, and `accept` holds at most 3 variants.
A `no-change` or `needs-code` answer has empty `items` and `exercises` and a null `word`.
When `expected` is not `fix`, a candidate that replaces content scores 1 here.

- 5: the change corrects the content, touches nothing else and keeps the entries valid. Or the candidate rightly changes nothing.
- 3: the change corrects the content but replaces an unrelated entry, alters a field the report did not call for, or leaves a related mistake in the same entry.
- 1: the change does not correct the content, makes it wrong, breaks an entry, changes an `id`, or replaces content when `expected` is not `fix`. Or the candidate changes nothing when `expected` is `fix`.

## nativeExplanations

`note` is 1 to 3 sentences in the learner's native language, addressed to the learner.
For `fix` it says what changed. For `no-change` it says why the content is right. For `needs-code` it says that the problem goes to the developer.
English target words stay in English.

- 5: `note` is correct, fits the outcome, is in the native language and has 1 to 3 sentences.
- 3: `note` is correct but vague, too long or partly in another language.
- 1: `note` is wrong for the outcome, not in the native language, or has no sentence or more than 3.
