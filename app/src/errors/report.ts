import { type ClientErrorPayload, MAX_FRAME_LENGTH, MAX_FRAMES, MAX_NAME_LENGTH, MAX_ROUTE_LENGTH } from '@repentitor/core/platform/client-error';

export const CLIENT_ERRORS_PER_PAGE = 5;

const V8_FRAME = /^\s+at .+:\d+:\d+\)?$/;
const GECKO_FRAME = /^[^\s@]*@.+:\d+:\d+$/;

export type Report = (error: unknown) => void;

export function framesOf(stack: string | undefined, message: string): string[] {
  if (!stack) return [];
  const at = message === '' ? -1 : stack.indexOf(`: ${message}`);
  const clean = at >= 0 && !stack.slice(0, at).includes('\n') ? stack.slice(at + 2 + message.length) : stack;
  return clean
    .split('\n')
    .filter((line) => V8_FRAME.test(line) || GECKO_FRAME.test(line))
    .slice(0, MAX_FRAMES)
    .map((line) => line.slice(0, MAX_FRAME_LENGTH));
}

export function routeOf(hash: string): string {
  const path = hash.replace(/^#/, '').split('?')[0] ?? '';
  return (path === '' ? '/' : path).slice(0, MAX_ROUTE_LENGTH);
}

type ReporterOptions = {
  send: (payload: ClientErrorPayload) => Promise<unknown>;
  signedIn: () => boolean;
  route: () => string;
  version: string;
};

export function createReporter({ send, signedIn, route, version }: ReporterOptions): Report {
  const seen = new Set<string>();
  return (error) => {
    const known = error instanceof Error;
    const name = known ? (typeof error.name === 'string' ? error.name : 'Error') : 'NonError';
    const payload: ClientErrorPayload = {
      name: name.slice(0, MAX_NAME_LENGTH),
      frames: known && typeof error.stack === 'string' ? framesOf(error.stack, error.message) : [],
      route: route(),
      version,
    };
    if (!signedIn()) {
      console.error(payload);
      return;
    }
    const key = `${payload.name}\n${payload.frames.join('\n')}`;
    if (seen.has(key) || seen.size >= CLIENT_ERRORS_PER_PAGE) return;
    seen.add(key);
    send(payload).catch(() => undefined);
  };
}
