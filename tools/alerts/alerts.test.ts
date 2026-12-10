import { readdirSync, readFileSync } from 'node:fs';
import { parameterCell } from '@repentitor/pipeline/models';
import { describe, expect, test } from 'vitest';
import { SYNC_EVENTS } from '../../functions/src/sync/log.ts';

interface LogMetric {
  name: string;
  description: string;
  filter: string;
  labelExtractors?: Record<string, string>;
  metricDescriptor: { metricKind: string; valueType: string; labels?: { key: string; valueType: string }[] };
}

interface Condition {
  displayName?: string;
  conditionMatchedLog?: { filter: string; labelExtractors?: Record<string, string> };
  conditionThreshold?: {
    filter: string;
    aggregations: { alignmentPeriod: string; perSeriesAligner: string; crossSeriesReducer: string; groupByFields?: string[] }[];
    comparison: string;
    thresholdValue: number;
    duration: string;
    trigger: { count: number };
  };
}

interface UptimeCheck {
  displayName: string;
  protocol: string;
  path: string;
  periodMinutes: number;
  regions: string[];
  validateSsl: boolean;
}

interface Policy {
  displayName: string;
  documentation: { content: string; mimeType: string };
  conditions: Condition[];
  combiner: string;
  alertStrategy?: { notificationRateLimit?: { period: string }; autoClose?: string };
}

const parameters = readFileSync(new URL('../../docs/parameters.md', import.meta.url), 'utf8');

const filesOf = (folder: string): { file: string; text: string }[] =>
  readdirSync(new URL(`./${folder}/`, import.meta.url))
    .filter((file) => file.endsWith('.json'))
    .map((file) => ({ file, text: readFileSync(new URL(`./${folder}/${file}`, import.meta.url), 'utf8') }));

const metricFiles = filesOf('metrics');
const policyFiles = filesOf('policies');
const uptimeText = readFileSync(new URL('./uptime.json', import.meta.url), 'utf8');
const uptime = JSON.parse(uptimeText) as UptimeCheck;
const GCLOUD_REGIONS = ['europe', 'usa-virginia', 'usa-oregon', 'usa-iowa', 'south-america', 'asia-pacific'];
const metrics = metricFiles.map(({ text }) => JSON.parse(text) as LogMetric);
const policies = policyFiles.map(({ text }) => JSON.parse(text) as Policy);

const policy = (displayName: string): Policy => {
  const found = policies.find((candidate) => candidate.displayName === displayName);
  if (found === undefined) throw new Error(`no policy "${displayName}"`);
  return found;
};

const metric = (name: string): LogMetric => {
  const found = metrics.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`no metric "${name}"`);
  return found;
};

const matchedFilter = (displayName: string): string => policy(displayName).conditions[0]?.conditionMatchedLog?.filter ?? '';

const thresholds = (displayName: string): NonNullable<Condition['conditionThreshold']>[] =>
  policy(displayName).conditions.flatMap(({ conditionThreshold }) => (conditionThreshold === undefined ? [] : [conditionThreshold]));

const messageOf = (filter: string): string[] => [...filter.matchAll(/jsonPayload\.message="([^"]+)"/g)].map((found) => found[1] ?? '');

const numbers = (name: string, pattern: RegExp): number[] => {
  const found = pattern.exec(parameterCell(parameters, name));
  if (found === null) throw new Error(`cannot read the "${name}" row`);
  return found.slice(1).map(Number);
};

describe('alert files', () => {
  test('every file parses', () => {
    expect(metricFiles).toHaveLength(2);
    expect(policyFiles).toHaveLength(6);
  });

  test('the policies carry the display names of the spec table and the uptime check', () => {
    expect(policies.map(({ displayName }) => displayName).sort()).toEqual([
      'Function errors',
      'Model call failures',
      'Silent sync failure',
      'Sync failures',
      'Sync paused',
      'Uptime check failed',
    ]);
  });

  test('every policy has markdown documentation and the OR combiner', () => {
    for (const { documentation, combiner } of policies) {
      expect(documentation.mimeType).toBe('text/markdown');
      expect(documentation.content).not.toBe('');
      expect(combiner).toBe('OR');
    }
  });

  test('the sync log match filters name an event of the code constant', () => {
    expect(messageOf(matchedFilter('Silent sync failure'))).toEqual([SYNC_EVENTS.docFailed]);
    expect(messageOf(matchedFilter('Sync paused'))).toEqual([SYNC_EVENTS.paused]);
  });

  test('the metric filters name an event of the code constant', () => {
    expect(messageOf(metric('sync-failed-runs').filter)).toEqual([SYNC_EVENTS.run]);
    expect(metric('sync-failed-runs').filter).toContain('jsonPayload.result="failed"');
    expect(messageOf(metric('model-call-failures').filter)).toEqual([SYNC_EVENTS.modelCall]);
    expect(metric('model-call-failures').filter).toContain('NOT jsonPayload.result="ok"');
  });

  test('the model call metric is labelled by failure class', () => {
    const { labelExtractors, metricDescriptor } = metric('model-call-failures');
    expect(labelExtractors).toEqual({ failureClass: 'EXTRACT(jsonPayload.result)' });
    expect(metricDescriptor.labels).toMatchObject([{ key: 'failureClass', valueType: 'STRING' }]);
  });

  test('every event name in a file belongs to the code constant', () => {
    const events = new Set<string>(Object.values(SYNC_EVENTS));
    const filters = [
      ...metrics.map(({ filter }) => filter),
      ...policies.flatMap(({ conditions }) => conditions.flatMap(({ conditionMatchedLog }) => conditionMatchedLog?.filter ?? [])),
    ];
    for (const name of filters.flatMap(messageOf)) expect(events.has(name)).toBe(true);
  });

  test('the function errors filter keeps errors and leaves out the client errors', () => {
    const filter = matchedFilter('Function errors');
    expect(filter).toContain('severity>=ERROR');
    expect(filter).toContain('NOT jsonPayload.serviceContext.service="app"');
    expect(messageOf(filter)).toEqual([]);
  });

  test('every log filter matches both resource types of a 2nd gen function', () => {
    const types = '(resource.type="cloud_run_revision" OR resource.type="cloud_function")';
    const filters = [...metrics.map(({ filter }) => filter), ...['Function errors', 'Silent sync failure', 'Sync paused'].map(matchedFilter)];
    for (const filter of filters) expect(filter.startsWith(`${types} AND `)).toBe(true);
  });

  test('each threshold policy reads its metric once per resource type', () => {
    const metricNames = new Set(metrics.map(({ name }) => name));
    for (const [displayName, name] of [
      ['Sync failures', 'sync-failed-runs'],
      ['Model call failures', 'model-call-failures'],
    ] as const) {
      expect(metricNames.has(name)).toBe(true);
      expect(thresholds(displayName).map(({ filter }) => filter)).toEqual([
        `metric.type="logging.googleapis.com/user/${name}" AND resource.type="cloud_run_revision"`,
        `metric.type="logging.googleapis.com/user/${name}" AND resource.type="cloud_function"`,
      ]);
    }
  });

  test('no file holds a notification channel', () => {
    for (const { text } of [...metricFiles, ...policyFiles, { text: uptimeText }]) {
      expect(text).not.toContain('notificationChannels');
      expect(text).not.toMatch(/@[\w-]+\.\w+/);
    }
  });

  test('the uptime check file holds no host', () => {
    expect(Object.keys(uptime).sort()).toEqual(['displayName', 'path', 'periodMinutes', 'protocol', 'regions', 'validateSsl']);
    expect(uptime.protocol).toBe('https');
    expect(uptime.path).toBe('/');
  });

  test('the uptime check validates the certificate', () => {
    expect(uptime.validateSsl).toBe(true);
  });

  test('the uptime check runs from at least 3 regions', () => {
    expect(uptime.regions.length).toBeGreaterThanOrEqual(3);
    for (const region of uptime.regions) expect(GCLOUD_REGIONS).toContain(region);
  });

  test('the uptime policy counts failed regions', () => {
    const conditions = thresholds('Uptime check failed');
    expect(conditions).toHaveLength(1);
    const condition = conditions[0];
    expect(condition?.filter).toBe('metric.type="monitoring.googleapis.com/uptime_check/check_passed" AND resource.type="uptime_url"');
    expect(condition?.aggregations[0]?.perSeriesAligner).toBe('ALIGN_NEXT_OLDER');
    expect(condition?.aggregations[0]?.crossSeriesReducer).toBe('REDUCE_COUNT_FALSE');
    expect(condition?.aggregations[0]?.groupByFields).toEqual(['resource.label.*']);
    expect(condition?.comparison).toBe('COMPARISON_GT');
    expect(condition?.trigger.count).toBe(1);
  });
});

describe('alert values against docs/parameters.md', () => {
  test('the sync failures threshold and window', () => {
    const [count = 0, hours = 0] = numbers('Sync failures alert threshold', /^(\d+) failed runs within (\d+) hours/);
    for (const { thresholdValue, aggregations, comparison, duration, trigger } of thresholds('Sync failures')) {
      expect(comparison).toBe('COMPARISON_GT');
      expect(thresholdValue).toBe(count - 1);
      expect(aggregations[0]?.alignmentPeriod).toBe(`${hours * 3600}s`);
      expect(aggregations[0]?.perSeriesAligner).toBe('ALIGN_SUM');
      expect(aggregations[0]?.crossSeriesReducer).toBe('REDUCE_SUM');
      expect(duration).toBe('0s');
      expect(trigger.count).toBe(1);
    }
  });

  test('the model failures threshold and window', () => {
    const [count = 0, hours = 0] = numbers('Model failures alert threshold', /^(\d+) failed model calls within (\d+) hours?/);
    for (const { thresholdValue, aggregations, comparison, duration, trigger } of thresholds('Model call failures')) {
      expect(comparison).toBe('COMPARISON_GT');
      expect(thresholdValue).toBe(count - 1);
      expect(aggregations[0]?.alignmentPeriod).toBe(`${hours * 3600}s`);
      expect(aggregations[0]?.perSeriesAligner).toBe('ALIGN_SUM');
      expect(aggregations[0]?.crossSeriesReducer).toBe('REDUCE_SUM');
      expect(duration).toBe('0s');
      expect(trigger.count).toBe(1);
    }
  });

  test('the uptime check period', () => {
    const [minutes = 0] = numbers('Uptime check period', /^every (\d+) minutes/);
    expect(uptime.periodMinutes).toBe(minutes);
  });

  test('the uptime alert condition', () => {
    const [failing = 0, regions = 0, minutes = 0] = numbers('Uptime alert condition', /^(\d+) of (\d+) regions fail for (\d+) minutes/);
    const [condition] = thresholds('Uptime check failed');
    expect(condition?.thresholdValue).toBe(failing - 1);
    expect(condition?.duration).toBe(`${minutes * 60}s`);
    expect(uptime.regions).toHaveLength(regions);
  });

  test('the function errors notification period', () => {
    expect(parameterCell(parameters, 'Function error notification period')).toMatch(/^at most one email an hour/);
    expect(policy('Function errors').alertStrategy?.notificationRateLimit?.period).toBe('3600s');
  });

  test('the sync log match notification period', () => {
    const [minutes = 0] = numbers('Log match notification limits', /^at least (\d+) minutes between notifications/);
    for (const displayName of ['Silent sync failure', 'Sync paused']) {
      expect(policy(displayName).alertStrategy?.notificationRateLimit?.period).toBe(`${minutes * 60}s`);
    }
  });

  test('log match policies close incidents after the 30 minute minimum', () => {
    for (const displayName of ['Function errors', 'Silent sync failure', 'Sync paused']) {
      expect(policy(displayName).alertStrategy?.autoClose).toBe('1800s');
    }
  });
});
