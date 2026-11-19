import { describe, expect, test } from 'vitest';
import { estimateInactive, inactiveDays, type LegacyActivity, longestGap, parseSavingInputs, readSavingInputs, trainingDays } from './inactive.ts';

const BERLIN = 'Europe/Berlin';

const at = (iso: string): number => Date.parse(iso);

const answered = (...times: string[]) => ({ history: times.map((time) => ({ t: at(time), o: 'correct' })) });

describe('trainingDays', () => {
  test('unions history dates and stored days with answers', () => {
    const legacy: LegacyActivity = {
      srs: { 'L01:L01-v01': answered('2026-10-05T10:00:00+02:00') },
      days: { '2026-10-01': { n: 3 }, '2026-10-02': { n: 0 } },
    };
    expect(trainingDays(legacy, BERLIN)).toEqual(['2026-10-01', '2026-10-05']);
  });

  test('takes the calendar date of an answer in the given zone', () => {
    const legacy: LegacyActivity = { srs: { 'L01:L01-v01': answered('2026-11-03T23:30:00+01:00') }, days: {} };
    expect(trainingDays(legacy, BERLIN)).toEqual(['2026-11-03']);
  });

  test('counts a day once across history records and stored days', () => {
    const legacy: LegacyActivity = {
      srs: {
        'L01:L01-v01': answered('2026-10-05T08:00:00+02:00', '2026-10-05T09:00:00+02:00'),
        'L01:L01-c01': answered('2026-10-05T20:00:00+02:00'),
      },
      days: { '2026-10-05': { n: 4 } },
    };
    expect(trainingDays(legacy, BERLIN)).toEqual(['2026-10-05']);
  });

  test('adds nothing for an entry without history or with an empty one', () => {
    const legacy: LegacyActivity = { srs: { 'L01:L01-v01': { box: 0 }, 'L01:L01-c01': { history: [] } }, days: {} };
    expect(trainingDays(legacy, BERLIN)).toEqual([]);
  });

  test('counts an own entry like any other entry', () => {
    const legacy: LegacyActivity = { srs: { 'own:abc': answered('2026-10-07T12:00:00+02:00') }, days: {} };
    expect(trainingDays(legacy, BERLIN)).toEqual(['2026-10-07']);
  });

  test('returns the days sorted', () => {
    const legacy: LegacyActivity = {
      srs: { 'L01:L01-v01': answered('2026-10-20T12:00:00+02:00', '2026-10-03T12:00:00+02:00') },
      days: { '2026-10-11': { n: 1 } },
    };
    expect(trainingDays(legacy, BERLIN)).toEqual(['2026-10-03', '2026-10-11', '2026-10-20']);
  });

  test('throws on a history record without a finite time, naming the entry', () => {
    const legacy: LegacyActivity = { srs: { 'L01:L01-v01': { history: [{ t: 'soon', o: 'correct' }] } }, days: {} };
    expect(() => trainingDays(legacy, BERLIN)).toThrow('L01:L01-v01');
  });

  test('throws on a history that is not a list, naming the entry', () => {
    const legacy: LegacyActivity = { srs: { 'L01:L01-c01': { history: { t: 1 } } }, days: {} };
    expect(() => trainingDays(legacy, BERLIN)).toThrow('L01:L01-c01');
  });

  test('throws on a stored day key that is not a calendar date, naming the key', () => {
    const legacy: LegacyActivity = { srs: {}, days: { '2026-02-30': { n: 1 } } };
    expect(() => trainingDays(legacy, BERLIN)).toThrow('2026-02-30');
  });
});

describe('longestGap', () => {
  test('returns the largest difference between neighbouring days', () => {
    expect(longestGap(['2026-10-01', '2026-10-15', '2026-10-16'])).toBe(14);
  });

  test('sorts the days first', () => {
    expect(longestGap(['2026-10-16', '2026-10-01', '2026-10-15'])).toBe(14);
  });

  test('counts whole days across the end of daylight saving time', () => {
    expect(longestGap(['2026-10-20', '2026-10-27'])).toBe(7);
  });

  test('throws for fewer than two days', () => {
    expect(() => longestGap(['2026-10-01'])).toThrow();
    expect(() => longestGap([])).toThrow();
  });
});

describe('inactiveDays', () => {
  test('rounds the gap up to whole weeks', () => {
    expect(inactiveDays(14)).toBe(14);
    expect(inactiveDays(15)).toBe(21);
    expect(inactiveDays(1)).toBe(7);
  });
});

const row = (name: string, value: string): string => `| ${name} | ${value} | 2026-11-05 | x | x | table edit |`;

const parameters = ({
  sectionRow = row('Typical learner, model cost', 'about 0.1 USD a month of interactive calls and about 6 new or changed sections a month on Sonnet'),
  scale = true,
}: {
  sectionRow?: string;
  scale?: boolean;
} = {}): string =>
  [
    '# Parameters',
    '',
    '## Measured sizes',
    '',
    '| Parameter | Value | As of | Source | Decided in | Change by |',
    '|---|---|---|---|---|---|',
    row('Lesson document', 'about 20 KB'),
    sectionRow,
    '',
    ...(scale
      ? [
          '## Cost at scale',
          '',
          '| Parameter | 10 learners | 40 learners | Source |',
          '|---|---|---|---|',
          '| Model spend | 1 | 4 | x |',
          '',
          '| Parameter | 7 learners | Source |',
          '|---|---|---|',
          '',
        ]
      : []),
    '## Project limits',
    '',
    '| Parameter | 3 learners | Source |',
    '|---|---|---|',
    '',
  ].join('\n');

describe('parseSavingInputs', () => {
  test('reads the changed sections a month and the learner counts', () => {
    expect(parseSavingInputs(parameters())).toEqual({ sectionsPerMonth: 6, learnerCounts: [10, 40] });
  });

  test('throws when the typical learner row is missing', () => {
    expect(() => parseSavingInputs(parameters({ sectionRow: row('Other learner', 'about 6 new or changed sections a month') }))).toThrow(
      'Typical learner, model cost',
    );
  });

  test('throws when the row has no changed sections phrase', () => {
    expect(() => parseSavingInputs(parameters({ sectionRow: row('Typical learner, model cost', 'about 0.52 USD a month') }))).toThrow(
      'Typical learner, model cost',
    );
  });

  test('throws when the Cost at scale section is missing', () => {
    expect(() => parseSavingInputs(parameters({ scale: false }))).toThrow('Cost at scale');
  });
});

test('readSavingInputs reads docs/parameters.md', () => {
  const { sectionsPerMonth, learnerCounts } = readSavingInputs();
  expect(sectionsPerMonth).toBeGreaterThan(0);
  expect(learnerCounts.length).toBeGreaterThan(0);
});

describe('estimateInactive', () => {
  const legacy: LegacyActivity = {
    srs: { 'L01:L01-v01': answered('2026-10-01T10:00:00+02:00', '2026-10-16T10:00:00+02:00') },
    days: { '2026-10-15': { n: 2 } },
  };

  test('gives the gap, the proposed days and the saving per learner', () => {
    const estimate = estimateInactive(legacy, BERLIN, 0.05, { sectionsPerMonth: 6, learnerCounts: [10, 40] });
    expect(estimate.longestGap).toBe(14);
    expect(estimate.inactiveDays).toBe(14);
    expect(estimate.savingPerLearner).toBeCloseTo(0.3);
  });

  test('labels the share table a sensitivity check', () => {
    const estimate = estimateInactive(legacy, BERLIN, 0.05, { sectionsPerMonth: 6, learnerCounts: [10, 40] });
    expect(estimate.sensitivity.label).toBe('sensitivity check');
  });

  test('gives a row for each learner count and each 10% share', () => {
    const { rows } = estimateInactive(legacy, BERLIN, 0.05, { sectionsPerMonth: 6, learnerCounts: [10, 40] }).sensitivity;
    expect(rows.map(({ learners, sharePercent }) => [learners, sharePercent])).toEqual(
      [10, 40].flatMap((learners) => [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((share) => [learners, share])),
    );
    const row = rows.find(({ learners, sharePercent }) => learners === 10 && sharePercent === 30);
    expect(row?.inactiveLearners).toBe(3);
    expect(row?.saving).toBeCloseTo(0.9);
  });

  test('keeps a fractional count of inactive learners', () => {
    const { rows } = estimateInactive(legacy, BERLIN, 0.05, { sectionsPerMonth: 6, learnerCounts: [15] }).sensitivity;
    expect(rows.find(({ sharePercent }) => sharePercent === 50)?.inactiveLearners).toBe(7.5);
  });

  test('throws on a negative or non-finite section cost', () => {
    const inputs = { sectionsPerMonth: 6, learnerCounts: [10] };
    expect(() => estimateInactive(legacy, BERLIN, -0.01, inputs)).toThrow();
    expect(() => estimateInactive(legacy, BERLIN, Number.NaN, inputs)).toThrow();
    expect(() => estimateInactive(legacy, BERLIN, Number.POSITIVE_INFINITY, inputs)).toThrow();
  });
});
