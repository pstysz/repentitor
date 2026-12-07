import { z } from 'zod';
import { parseKey } from '../entry/key.ts';

export const MONTH_KEY = /^\d{4}-(?:0[1-9]|1[0-2])$/;
export const DAY_OF_MONTH = /^(?:0[1-9]|[12]\d|3[01])$/;
export const PAGE_ID = /^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:[2-9]|[1-9]\d+))?$/;
export const REPORT_ID = /^r[1-9]\d*$/;
export const DOC_LINK_KEY = /^[0-9a-f]{64}$/;
export const docLinkKey = async (docId: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(docId));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
};

export const CONSENT_KEY = /^[^_/]+_[^_/]+$/;
export const LANGUAGE_CODE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export const epochMs = z.int().nonnegative();

export const serverTime = z.unknown().refine((value) => value !== undefined, 'is required');

export const isCalendarDate = (date: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const parsed = new Date(0);
  parsed.setUTCFullYear(year, month - 1, day);
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
};

const isEntryKey = (key: string): boolean => {
  try {
    parseKey(key);
    return true;
  } catch {
    return false;
  }
};

export const entryKey = z.string().refine(isEntryKey, 'must be an entry key');
