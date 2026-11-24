import { readFileSync } from 'node:fs';
import { loadPrompt } from '@repentitor/pipeline/request';
import { describe, expect, test } from 'vitest';

describe('lesson prompt', () => {
  const prompt = loadPrompt(readFileSync(new URL('./lesson-prompt.md', import.meta.url), 'utf8'));

  test('loadPrompt reads version 3 and strips the front matter of the lesson prompt', () => {
    expect(prompt.version).toBe(3);
    expect(prompt.body.startsWith('---')).toBe(false);
  });

  test('loadPrompt keeps a lesson prompt that names the native field and no fixed language', () => {
    expect(prompt.body).toContain('native');
    expect(prompt.body).not.toContain('Polish');
    expect(prompt.body).not.toContain('"pl"');
  });
});
