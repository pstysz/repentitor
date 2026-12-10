import { describe, expect, test } from 'vitest';
import { AUDIT_ACTORS, auditDetailsSchema, auditEntrySchema, auditResultSchema, MAX_ID_LENGTH } from './audit-log.ts';

const at = { seconds: 1, nanoseconds: 0 };
const admin = {
  at,
  action: 'setServiceState',
  actor: 'admin',
  actorUid: 'u1',
  subjectUid: 'u2',
  details: { state: 'hardStop', limit: 3 },
  result: 'ok',
};

describe('auditEntrySchema', () => {
  test.each([
    ['admin', admin],
    ['admin without a subject', { ...admin, subjectUid: undefined }],
    ['budget', { at, action: 'setServiceState', actor: 'budget', details: {}, result: 'ok' }],
    ['self', { at, action: 'deleteAccount', actor: 'self', details: { passes: 1 }, result: 'pending' }],
    ['trigger', { at, action: 'deleteAccount', actor: 'trigger', details: {}, result: { failed: 'internal' } }],
  ])('accepts an entry of %s', (_name, input) => {
    const entry = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
    expect(auditEntrySchema.parse(entry)).toEqual(entry);
  });

  test('lists the four actors', () => {
    expect(AUDIT_ACTORS).toEqual(['admin', 'budget', 'self', 'trigger']);
  });

  test.each([
    ['an extra field', { ...admin, email: 'a@b.c' }],
    ['a missing at', { ...admin, at: undefined }],
    ['an unknown actor', { ...admin, actor: 'cron' }],
    ['an action with a capital first letter', { ...admin, action: 'SetState' }],
    ['a one-letter action', { ...admin, action: 'a' }],
    ['an action with a dash', { ...admin, action: 'set-state' }],
    ['an empty actorUid', { ...admin, actorUid: '' }],
    ['an actorUid over the id length', { ...admin, actorUid: 'u'.repeat(MAX_ID_LENGTH + 1) }],
    ['an empty subjectUid', { ...admin, subjectUid: '' }],
    ['a subjectUid over the id length', { ...admin, subjectUid: 'u'.repeat(MAX_ID_LENGTH + 1) }],
    ['an actorUid without the admin actor', { ...admin, actor: 'self' }],
    ['the admin actor without an actorUid', { ...admin, actorUid: undefined }],
    ['a missing details', { ...admin, details: undefined }],
    ['a missing result', { ...admin, result: undefined }],
  ])('rejects %s', (_name, input) => {
    expect(auditEntrySchema.safeParse(input).success).toBe(false);
  });

  test('accepts an actorUid of the id length', () => {
    const entry = { ...admin, actorUid: 'u'.repeat(MAX_ID_LENGTH), subjectUid: 's'.repeat(MAX_ID_LENGTH) };
    expect(auditEntrySchema.safeParse(entry).success).toBe(true);
  });
});

describe('auditDetailsSchema', () => {
  test('accepts a string of the id length', () => {
    expect(auditDetailsSchema.safeParse({ id: 'x'.repeat(MAX_ID_LENGTH) }).success).toBe(true);
  });

  test.each([
    ['a string over the id length', { id: 'x'.repeat(MAX_ID_LENGTH + 1) }],
    ['an empty string', { id: '' }],
    ['a nested object', { nested: { id: 'x' } }],
    ['an array', { ids: ['x'] }],
    ['a boolean', { flag: true }],
    ['null', { id: null }],
    ['a non-finite number', { count: Infinity }],
    ['NaN', { count: Number.NaN }],
    ['a key with a capital first letter', { Id: 'x' }],
    ['a key with a dash', { 'a-b': 'x' }],
    ['a key over 64 characters', { ['k'.repeat(65)]: 'x' }],
  ])('rejects %s', (_name, input) => {
    expect(auditDetailsSchema.safeParse(input).success).toBe(false);
  });

  test('accepts a key of 64 characters and a negative number', () => {
    expect(auditDetailsSchema.safeParse({ ['k'.repeat(64)]: -1.5 }).success).toBe(true);
  });
});

describe('auditResultSchema', () => {
  test.each([['ok'], ['pending'], [{ failed: 'permission-denied' }], [{ failed: 'internal' }]])('accepts %j', (input) => {
    expect(auditResultSchema.parse(input)).toEqual(input);
  });

  test.each([['failed'], [{ failed: '' }], [{ failed: 'Internal Error' }], [{ failed: 'internal', extra: 1 }], [{}], [1]])('rejects %j', (input) => {
    expect(auditResultSchema.safeParse(input).success).toBe(false);
  });
});
