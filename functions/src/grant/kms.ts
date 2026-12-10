import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { applicationDefault } from 'firebase-admin/app';

const KMS_URL = 'https://cloudkms.googleapis.com/v1';

export type Kms = {
  encrypt(plaintext: string): Promise<string>;
  decrypt(ciphertext: string): Promise<string>;
};

export const grantKey = (project: string): string => `projects/${project}/locations/${FUNCTIONS_REGION}/keyRings/doc-grants/cryptoKeys/refresh-token`;

export const adcAccessToken = async (): Promise<string> => (await applicationDefault().getAccessToken()).access_token;

export const createKms = (fetchImpl: typeof fetch, accessToken: () => Promise<string>, keyName: string): Kms => {
  const call = async (operation: 'encrypt' | 'decrypt', body: Record<string, string>, field: string): Promise<string> => {
    const response = await fetchImpl(`${KMS_URL}/${keyName}:${operation}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const value = result[field];
    if (!response.ok || typeof value !== 'string') throw new Error(`KMS ${operation} failed with HTTP ${response.status}`);
    return value;
  };
  return {
    encrypt: (plaintext) => call('encrypt', { plaintext: Buffer.from(plaintext).toString('base64') }, 'ciphertext'),
    decrypt: async (ciphertext) => Buffer.from(await call('decrypt', { ciphertext }, 'plaintext'), 'base64').toString(),
  };
};
