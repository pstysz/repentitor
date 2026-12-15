import type { ModelFeatures } from '@repentitor/core/store/platform-config';
import { act, render } from '@testing-library/react';
import { FunctionsError } from 'firebase/functions';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import parameters from '../../../docs/parameters.md?raw';
import { type ServiceState, type ServiceStatePort, ServiceStateProvider } from '../service/ServiceState.tsx';
import {
  MODEL_CALL_TIMEOUT_MS,
  type ModelAvailability,
  ModelCallsProvider,
  type ModelPort,
  type ModelResult,
  useCallable,
  useModel,
} from './ModelCalls.tsx';

type Model = ReturnType<typeof useModel>;

const T = Date.UTC(2026, 11, 2, 12, 0, 0);

let hint: Model | undefined;
let other: Model | undefined;
let exporter: ReturnType<typeof useCallable> | undefined;

function Probe(): null {
  hint = useModel('hint');
  other = useModel('other');
  exporter = useCallable('exportData', 70_000);
  return null;
}

function setup(request: (data: unknown) => Promise<{ data: unknown }>): { callable: ReturnType<typeof vi.fn> } {
  const callable = vi.fn(() => request);
  const port: ModelPort = { callable };
  render(
    <ModelCallsProvider port={port}>
      <Probe />
    </ModelCallsProvider>,
  );
  return { callable };
}

function availability(model: Model | undefined): ModelAvailability | undefined {
  return model?.availability;
}

async function call(model: Model | undefined): Promise<ModelResult<unknown> | undefined> {
  let result: ModelResult<unknown> | undefined;
  await act(async () => {
    result = await model?.call({ q: 1 });
  });
  return result;
}

function refusal(details: Record<string, unknown>): FunctionsError {
  return new FunctionsError('resource-exhausted', String(details.limit), details);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('the timeout constant matches the documented model call timeout', () => {
  expect(parameters).toContain(`| Model call timeout | ${MODEL_CALL_TIMEOUT_MS / 60_000} minutes |`);
});

test('a call passes the name and the timeout to the port and returns the data', async () => {
  const request = vi.fn(() => Promise.resolve({ data: { text: 'hint' } }));
  const { callable } = setup(request);
  expect(await call(hint)).toEqual({ ok: true, data: { text: 'hint' } });
  expect(callable).toHaveBeenCalledWith('hint', MODEL_CALL_TIMEOUT_MS);
  expect(request).toHaveBeenCalledWith({ q: 1 });
});

test('a limit refusal without a retry time turns every name off', async () => {
  const request = vi.fn(() => Promise.reject(refusal({ limit: 'day' })));
  setup(request);
  expect(await call(hint)).toEqual({ ok: false, reason: 'off' });
  expect(availability(hint)).toEqual({ status: 'off' });
  expect(availability(other)).toEqual({ status: 'off' });
  expect(await call(other)).toEqual({ ok: false, reason: 'off' });
  expect(request).toHaveBeenCalledTimes(1);
});

test('a burst refusal makes every name wait until the retry time', async () => {
  const request = vi.fn(() => Promise.reject(refusal({ limit: 'burst', retryAt: T + 30_000 })));
  setup(request);
  expect(await call(hint)).toEqual({ ok: false, reason: 'wait' });
  expect(availability(hint)).toEqual({ status: 'wait', until: T + 30_000 });
  expect(availability(other)).toEqual({ status: 'wait', until: T + 30_000 });
  expect(await call(other)).toEqual({ ok: false, reason: 'wait' });
  expect(request).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(30_000));
  expect(availability(hint)).toEqual({ status: 'on' });
  expect(availability(other)).toEqual({ status: 'on' });
});

test('a refusal with no details turns every name off', async () => {
  setup(() => Promise.reject(new FunctionsError('resource-exhausted', 'x')));
  expect(await call(hint)).toEqual({ ok: false, reason: 'off' });
  expect(availability(hint)).toEqual({ status: 'off' });
  expect(availability(other)).toEqual({ status: 'off' });
});

test('an offline event blocks calls until the online event', async () => {
  const request = vi.fn(() => Promise.resolve({ data: 1 }));
  setup(request);
  expect(availability(hint)).toEqual({ status: 'on' });
  act(() => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
  });
  expect(availability(hint)).toEqual({ status: 'offline' });
  expect(await call(hint)).toEqual({ ok: false, reason: 'offline' });
  expect(request).not.toHaveBeenCalled();
  act(() => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
  });
  expect(availability(hint)).toEqual({ status: 'on' });
});

test('an internal error fails the call and keeps the availability on', async () => {
  setup(() => Promise.reject(new FunctionsError('internal', 'internal')));
  expect(await call(hint)).toEqual({ ok: false, reason: 'failed' });
  expect(availability(hint)).toEqual({ status: 'on' });
});

test('without a port availability is off and every call fails', async () => {
  render(
    <ModelCallsProvider>
      <Probe />
    </ModelCallsProvider>,
  );
  expect(availability(hint)).toEqual({ status: 'off' });
  expect(await call(hint)).toEqual({ ok: false, reason: 'failed' });
});

test('an ungated callable still calls the port after a refusal turns the model off', async () => {
  const request = vi.fn((data: unknown) => (data === 'export' ? Promise.resolve({ data: { done: 1 } }) : Promise.reject(refusal({ limit: 'day' }))));
  const { callable } = setup(request);
  await call(hint);
  expect(availability(hint)).toEqual({ status: 'off' });
  let result: unknown;
  await act(async () => {
    result = await exporter?.call?.('export');
  });
  expect(result).toEqual({ done: 1 });
  expect(callable).toHaveBeenCalledWith('exportData', 70_000);
  expect(request).toHaveBeenLastCalledWith('export');
});

test('an ungated callable follows the offline and online events', () => {
  setup(() => Promise.resolve({ data: 1 }));
  expect(exporter?.online).toBe(true);
  act(() => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
  });
  expect(exporter?.online).toBe(false);
  act(() => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
  });
  expect(exporter?.online).toBe(true);
});

function serviceSetup(request: (data: unknown) => Promise<{ data: unknown }>): { emit(state: ServiceState, features?: ModelFeatures): void } {
  let listener: ((state: ServiceState, features: ModelFeatures) => void) | undefined;
  const service: ServiceStatePort = {
    watch: (next) => {
      listener = next;
      return () => undefined;
    },
  };
  render(
    <ServiceStateProvider port={service}>
      <ModelCallsProvider port={{ callable: vi.fn(() => request) }}>
        <Probe />
      </ModelCallsProvider>
    </ServiceStateProvider>,
  );
  return { emit: (state, features = 'on') => act(() => listener?.(state, features)) };
}

test.each(['maintenance', 'hardStop'] as const)('availability is off with the service flag in %s and on again in normal', (state) => {
  const { emit } = serviceSetup(() => Promise.resolve({ data: 1 }));
  expect(availability(hint)).toEqual({ status: 'on' });
  emit(state);
  expect(availability(hint)).toEqual({ status: 'off', service: true });
  emit('normal');
  expect(availability(hint)).toEqual({ status: 'on' });
});

test('availability is off with the service flag while the model features switch is off and on again with it on', () => {
  const { emit } = serviceSetup(() => Promise.resolve({ data: 1 }));
  emit('normal', 'off');
  expect(availability(hint)).toEqual({ status: 'off', service: true });
  emit('normal', 'on');
  expect(availability(hint)).toEqual({ status: 'on' });
});

test('a call is refused as off while the model features switch is off', async () => {
  const request = vi.fn(() => Promise.resolve({ data: 1 }));
  const { emit } = serviceSetup(request);
  emit('normal', 'off');
  expect(await call(hint)).toEqual({ ok: false, reason: 'off' });
  expect(request).not.toHaveBeenCalled();
});

test('a call is refused as off while the service state pauses the model', async () => {
  const request = vi.fn(() => Promise.resolve({ data: 1 }));
  const { emit } = serviceSetup(request);
  emit('hardStop');
  expect(await call(hint)).toEqual({ ok: false, reason: 'off' });
  expect(request).not.toHaveBeenCalled();
});

test('a sticky refusal stays off after the service state returns to normal', async () => {
  const { emit } = serviceSetup(() => Promise.reject(refusal({ limit: 'day' })));
  await call(hint);
  emit('maintenance');
  expect(availability(hint)).toEqual({ status: 'off', service: true });
  emit('normal');
  expect(availability(hint)).toEqual({ status: 'off' });
});

test('without a port the ungated callable has no call', () => {
  render(
    <ModelCallsProvider>
      <Probe />
    </ModelCallsProvider>,
  );
  expect(exporter?.call).toBeNull();
});
