import { expect, test } from 'vitest';
import { type MessageKey, t } from './t.ts';

test('t returns the en text of a key', () => {
  const key: MessageKey = 'frame.back';
  expect(t(key)).toBe('Back');
  expect(t('nav.training')).toBe('Training');
});
