import { beforeEach, expect, test, vi } from 'vitest';
import { createPerfOptIn, PERF_KEY, type PerfControl } from './opt-in.ts';

let control: PerfControl;
let load: ReturnType<typeof vi.fn<() => Promise<PerfControl>>>;

beforeEach(() => {
  localStorage.clear();
  control = { instrumentationEnabled: true, dataCollectionEnabled: true };
  load = vi.fn(() => Promise.resolve(control));
});

function optIn() {
  return createPerfOptIn({ storage: localStorage, load });
}

test('the opt-in is off by default', async () => {
  const perf = optIn();
  expect(perf.enabled()).toBe(false);
  await perf.start();
  expect(load).not.toHaveBeenCalled();
});

test('start loads the SDK when stored on', async () => {
  localStorage.setItem(PERF_KEY, '1');
  const perf = optIn();
  expect(perf.enabled()).toBe(true);
  await perf.start();
  expect(load).toHaveBeenCalledOnce();
});

test('set(true) stores on and loads once', async () => {
  const perf = optIn();
  await perf.set(true);
  expect(localStorage.getItem(PERF_KEY)).toBe('1');
  await perf.set(false);
  await perf.set(true);
  expect(load).toHaveBeenCalledOnce();
  expect(control).toEqual({ instrumentationEnabled: true, dataCollectionEnabled: true });
});

test('set(false) turns both flags off at once and stores off', async () => {
  const perf = optIn();
  await perf.set(true);
  await perf.set(false);
  expect(control).toEqual({ instrumentationEnabled: false, dataCollectionEnabled: false });
  expect(localStorage.getItem(PERF_KEY)).toBeNull();
  expect(perf.enabled()).toBe(false);
});

test('set(false) before any load does not load the SDK', async () => {
  localStorage.setItem(PERF_KEY, '1');
  await optIn().set(false);
  expect(load).not.toHaveBeenCalled();
  expect(localStorage.getItem(PERF_KEY)).toBeNull();
});

test('a stored value other than on reads as off', () => {
  localStorage.setItem(PERF_KEY, 'yes');
  expect(optIn().enabled()).toBe(false);
});

test('a failed load is retried by the next set(true)', async () => {
  load.mockRejectedValueOnce(new Error('offline'));
  const perf = optIn();
  await expect(perf.set(true)).rejects.toThrow('offline');
  await perf.set(true);
  expect(load).toHaveBeenCalledTimes(2);
  expect(control).toEqual({ instrumentationEnabled: true, dataCollectionEnabled: true });
});
