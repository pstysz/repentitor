import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadPrompt } from './request.ts';

const LESSON_VERSIONS = [
  { version: 3, sha256: 'c4ed26bc53d224ab45e878059c1018bd337c1e20e53a90da037d1adb322addd5' },
  { version: 4, sha256: 'a8a22ccbf99fb3ee8d1e7bb7c8a4aa9774dc44cd4e93245393b5f4d1076ca1d0' },
  { version: 5, sha256: '8fafb177d4e6439bbc8f788e7127a24f5e25fc6cda38e6b560f4e73d31c0f1b9' },
  { version: 6, sha256: 'e7c85927c36882609376b3726f2ed2b238849bdc3b873e8a97d1a795a97e5fbf' },
  { version: 7, sha256: '6bdffd28c1eef423c8b84a3df8faaa42a26d192e7f3bd4bbfa6c07812fdb1a3d' },
  { version: 8, sha256: 'b146ba7bc3e04945cee8297e97e1510c5a665fc298e33ebc43885ffb54a6088f' },
];

const prompt = loadPrompt(readFileSync(new URL('../prompts/lesson.md', import.meta.url), 'utf8'));
const last = LESSON_VERSIONS.at(-1);
if (last === undefined) throw new Error('the lesson version list is empty');

describe('lesson prompt', () => {
  test('the version list strictly increases', () => {
    LESSON_VERSIONS.slice(1).forEach((entry, index) => {
      expect(entry.version).toBeGreaterThan(LESSON_VERSIONS[index]?.version ?? Number.POSITIVE_INFINITY);
    });
  });

  test('the prompt file holds the last listed version', () => {
    expect(prompt.version).toBe(last.version);
  });

  test('the prompt text matches the hash of its version', () => {
    expect(createHash('sha256').update(prompt.body).digest('hex')).toBe(last.sha256);
  });

  test('the prompt keeps the prompt rules of ADR 0005', () => {
    expect(prompt.body).toContain('Give extra weight to phrases in CAPITALS and to phrases with a written explanation.');
    expect(prompt.body).toContain('Infer what the lesson practised and add exercises for it.');
    expect(prompt.body).toContain('A homework yields new exercises in the style of the homework or on the same language problem.');
    expect(prompt.body).toContain("The learner's interests from the profile set the topics of generated sentences.");
  });

  test('the prompt keeps the rule of people named in the notes of ADR 0011', () => {
    expect(prompt.body).toContain('Leave out private stories, gossip and offensive content. Keep only the language points.');
  });

  test('the prompt keeps the rule of generated names of ADR 0011', () => {
    expect(prompt.body).toContain("Generated content names nobody outside a language point, except the learner's own first name.");
  });

  test('the prompt keeps grammar examples free of names from the notes', () => {
    expect(prompt.body).toContain('Grammar examples are new sentences. They never copy a note sentence that names someone.');
  });

  test('the prompt has no rule to name the tutor or quote the learner answer in a note', () => {
    expect(prompt.body).not.toContain("names the tutor's form");
    expect(prompt.body).not.toContain("starts by quoting the learner's answer");
  });

  test('the prompt limits a note to what its own item shows', () => {
    expect(prompt.body).toContain(
      "Every `note` explains only what its own item shows: its sentence, its `native` text and its answer. It never names the tutor or the teacher, never quotes or mentions the learner's answer and never refers to the lesson or to other items. The one exception is the remark of the `claude` source rule.",
    );
  });

  test('the prompt keeps the zero answer in alt', () => {
    expect(prompt.body).toContain(
      '`∅` is the zero answer: no word in the gap. When a cloze is also correct with no word, `alt` holds `∅`. The target in `accept` is always a word, so a correction whose only right answer is no word uses `wrong`.',
    );
    expect(prompt.body).toContain(
      'When a `gap` is also correct with no word, `alt` holds `∅`. A gap whose only right answer is no word becomes a `fix`.',
    );
    expect(prompt.body).toContain('`∅` appears only in `alt`.');
  });

  test('the prompt names the native field and no fixed language', () => {
    expect(prompt.body).toContain('native');
    expect(prompt.body).not.toContain('Polish');
    expect(prompt.body).not.toContain('"pl"');
  });
});
