import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import type { Plugin } from 'vite';
import { parseFirebaseConfig } from './src/boot/firebase-config.ts';

type PolicyEnv = { VITE_EMULATORS?: string; VITE_FIREBASE_CONFIG?: string };
type EmulatorPorts = { auth: number; firestore: number; functions: number };
type BuildHosts = { auth: string; functions: string; emulators: string[] };

export const LEGAL_PAGE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'";

const RECAPTCHA = 'https://www.google.com/recaptcha/';
const GOOGLE_IDENTITY = 'https://accounts.google.com/gsi/';
const CHARSET_META = /<meta charset="[^"]*"\s*\/?>/i;
const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi;

export function emulatorPorts(): EmulatorPorts {
  const { emulators } = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8')) as {
    emulators: Record<keyof EmulatorPorts, { port: number }>;
  };
  return { auth: emulators.auth.port, firestore: emulators.firestore.port, functions: emulators.functions.port };
}

function buildHosts(env: PolicyEnv, ports: EmulatorPorts): BuildHosts {
  if (env.VITE_EMULATORS === '1') {
    const local = (port: number) => `http://127.0.0.1:${port}`;
    return { auth: local(ports.auth), functions: local(ports.functions), emulators: [local(ports.firestore), local(ports.auth)] };
  }
  const { authDomain, projectId } = parseFirebaseConfig(env.VITE_FIREBASE_CONFIG);
  return { auth: `https://${authDomain}`, functions: `https://${FUNCTIONS_REGION}-${projectId}.cloudfunctions.net`, emulators: [] };
}

export function contentPolicy(env: PolicyEnv, ports: EmulatorPorts, scriptHashes: string[]): string {
  const hosts = buildHosts(env, ports);
  const directives = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      ...scriptHashes.map((hash) => `'sha256-${hash}'`),
      RECAPTCHA,
      'https://www.gstatic.com/recaptcha/',
      'https://apis.google.com',
      `${GOOGLE_IDENTITY}client`,
    ],
    'style-src': ["'self'", "'unsafe-inline'", `${GOOGLE_IDENTITY}style`],
    'img-src': ["'self'"],
    'font-src': ["'self'"],
    'connect-src': ["'self'", 'https://*.googleapis.com', hosts.functions, RECAPTCHA, GOOGLE_IDENTITY, ...hosts.emulators],
    'frame-src': [hosts.auth, RECAPTCHA, 'https://recaptcha.google.com/recaptcha/', GOOGLE_IDENTITY, 'https://docs.google.com'],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
}

export function policyMeta(policy: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
}

export function contentPolicyPlugin(): Plugin {
  let env: PolicyEnv = {};
  return {
    name: 'content-policy',
    apply: 'build',
    configResolved(config) {
      env = config.env;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!CHARSET_META.test(html)) throw new Error('index.html must hold a charset meta for the content policy.');
        const hashes = [...html.matchAll(INLINE_SCRIPT)].map((match) =>
          createHash('sha256')
            .update(match[1] ?? '')
            .digest('base64'),
        );
        const meta = policyMeta(contentPolicy(env, emulatorPorts(), hashes));
        return html.replace(CHARSET_META, (charset) => `${charset}\n    ${meta}`);
      },
    },
  };
}
