import { describe, expect, test, vi } from 'vitest';
import { createKms, grantKey } from './kms.ts';

const KEY = 'projects/demo/locations/europe-west4/keyRings/doc-grants/cryptoKeys/refresh-token';
const ADC = 'adc-access-token';
const PLAIN = 'refresh-token-plaintext';
const CIPHER = 'ciphertext-bytes';

type Reply = { status: number; body?: unknown };

const stubFetch = (...replies: Reply[]) => {
  const queue = [...replies];
  return vi.fn<typeof fetch>(async () => {
    const reply = queue.shift() ?? { status: 500 };
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  });
};

const requestOf = (fetchImpl: ReturnType<typeof stubFetch>) => {
  const [input, init] = fetchImpl.mock.calls[0] ?? [];
  return { url: String(input), method: init?.method, body: JSON.parse(String(init?.body)) as unknown, headers: new Headers(init?.headers) };
};

const b64 = (text: string): string => Buffer.from(text).toString('base64');

test('grantKey names the doc-grants key of the project in the function region', () => {
  expect(grantKey('demo')).toBe(KEY);
});

describe('encrypt', () => {
  test('posts base64 plaintext with the ADC token and returns the ciphertext', async () => {
    const fetchImpl = stubFetch({ status: 200, body: { ciphertext: CIPHER } });
    await expect(createKms(fetchImpl, async () => ADC, KEY).encrypt(PLAIN)).resolves.toBe(CIPHER);
    const request = requestOf(fetchImpl);
    expect(request.url).toBe(`https://cloudkms.googleapis.com/v1/${KEY}:encrypt`);
    expect(request.method).toBe('POST');
    expect(request.headers.get('Authorization')).toBe(`Bearer ${ADC}`);
    expect(request.headers.get('Content-Type')).toBe('application/json');
    expect(request.body).toStrictEqual({ plaintext: b64(PLAIN) });
  });

  test.each([
    ['HTTP 403', { status: 403, body: { error: { message: 'denied' } } }],
    ['a body without a ciphertext', { status: 200, body: {} }],
  ])('throws on %s without the plaintext in the message', async (_name, reply) => {
    const failure = createKms(stubFetch(reply), async () => ADC, KEY).encrypt(PLAIN);
    await expect(failure).rejects.toThrow(/KMS encrypt failed/);
    await expect(failure).rejects.not.toThrow(PLAIN);
    await expect(failure).rejects.not.toThrow(b64(PLAIN));
  });
});

describe('decrypt', () => {
  test('posts the ciphertext with the ADC token and returns the plaintext', async () => {
    const fetchImpl = stubFetch({ status: 200, body: { plaintext: b64(PLAIN) } });
    await expect(createKms(fetchImpl, async () => ADC, KEY).decrypt(CIPHER)).resolves.toBe(PLAIN);
    const request = requestOf(fetchImpl);
    expect(request.url).toBe(`https://cloudkms.googleapis.com/v1/${KEY}:decrypt`);
    expect(request.headers.get('Authorization')).toBe(`Bearer ${ADC}`);
    expect(request.body).toStrictEqual({ ciphertext: CIPHER });
  });

  test.each([
    ['HTTP 500', { status: 500, body: { plaintext: b64(PLAIN) } }],
    ['a body without a plaintext', { status: 200, body: {} }],
  ])('throws on %s without the ciphertext or plaintext in the message', async (_name, reply) => {
    const failure = createKms(stubFetch(reply), async () => ADC, KEY).decrypt(CIPHER);
    await expect(failure).rejects.toThrow(/KMS decrypt failed/);
    await expect(failure).rejects.not.toThrow(CIPHER);
    await expect(failure).rejects.not.toThrow(b64(PLAIN));
  });
});
