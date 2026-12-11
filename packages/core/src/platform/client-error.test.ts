import { describe, expect, test } from 'vitest';
import { CLIENT_ERROR_CALLABLE, clientErrorSchema, FUNCTIONS_REGION, TASK_QUEUE_REGION } from './client-error.ts';

const payload = {
  name: 'TypeError',
  frames: ['    at f (https://x/app.js:1:2)'],
  route: '/lesson/L01',
  version: '0.2.0',
};

describe('client error constants', () => {
  test('name the regions and the callable', () => {
    expect(FUNCTIONS_REGION).toBe('europe-west4');
    expect(TASK_QUEUE_REGION).toBe('europe-west1');
    expect(CLIENT_ERROR_CALLABLE).toBe('clientError');
  });
});

describe('clientErrorSchema', () => {
  test('accepts a full payload', () => {
    expect(clientErrorSchema.parse(payload)).toEqual(payload);
  });

  test.each([
    ['a name of 101 chars', { name: 'n'.repeat(101) }],
    ['51 frames', { frames: Array.from({ length: 51 }, () => 'f') }],
    ['a frame of 501 chars', { frames: ['f'.repeat(501)] }],
    ['a route of 201 chars', { route: 'r'.repeat(201) }],
    ['a version of 33 chars', { version: 'v'.repeat(33) }],
    ['an extra message key', { message: 'secret' }],
  ])('refuses %s', (_name, override) => {
    expect(clientErrorSchema.safeParse({ ...payload, ...override }).success).toBe(false);
  });

  test('accepts the largest allowed fields', () => {
    const largest = {
      name: 'n'.repeat(100),
      frames: Array.from({ length: 50 }, () => 'f'.repeat(500)),
      route: 'r'.repeat(200),
      version: 'v'.repeat(32),
    };
    expect(clientErrorSchema.safeParse(largest).success).toBe(true);
  });
});
