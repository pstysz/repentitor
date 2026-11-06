import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIPPED_DIRS = new Set(['node_modules', '.git', 'private', '.superpowers', 'coverage', '.tsbuild']);
const SKIPPED_PATHS = new Set(['.claude/worktrees']);
const BACKTICK_EXEMPT_PREFIX = 'docs/superpowers/';
const BACKTICK_EXEMPT_FILES = new Set(['docs/roadmap.md']);

function findMarkdown(rootDir, dir = rootDir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = relative(rootDir, full).split(sep).join('/');
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name) && !SKIPPED_PATHS.has(rel)) findMarkdown(rootDir, full, found);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      found.push(full);
    }
  }
  return found;
}

/** Yields the lines of a Markdown text outside code fences, with 1-based numbers. */
function* proseLines(text) {
  let fence = null;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const marker = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
    } else if (marker) {
      fence = marker[1];
    } else {
      yield { line, number: i + 1 };
    }
  }
}

function slugify(heading) {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-');
}

function anchorsOf(text) {
  const anchors = new Set();
  const seen = new Map();
  for (const { line } of proseLines(text)) {
    const match = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const slug = slugify(match[1]);
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return anchors;
}

function isBacktickedPath(token) {
  return token.includes('/') && !/[*{<\s]/.test(token) && !token.includes('://') && !token.startsWith('/');
}

function toPosix(root, file) {
  return relative(root, file).split(sep).join('/');
}

/** Percent-decodes a link part, or returns null when it holds an invalid escape such as a stray `%`. */
function decode(text) {
  try {
    return decodeURI(text);
  } catch {
    return null;
  }
}

function resolveTarget(path, file, root) {
  if (path === '') return file;
  return path.startsWith('/') ? join(root, path) : resolve(dirname(file), path);
}

function hasBrokenAnchor(resolved, anchor, anchorsFor) {
  if (!anchor || !resolved.endsWith('.md') || !statSync(resolved).isFile()) return false;
  const decoded = decode(anchor);
  return decoded === null || !anchorsFor(resolved).has(decoded.toLowerCase());
}

function linkProblem(target, file, root, anchorsFor) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
  const hash = target.indexOf('#');
  const path = decode(hash === -1 ? target : target.slice(0, hash));
  const anchor = hash === -1 ? '' : target.slice(hash + 1);
  if (path === null) return `broken link target ${target}`;
  const resolved = resolveTarget(path, file, root);
  if (!existsSync(resolved)) return `broken link target ${target}`;
  return hasBrokenAnchor(resolved, anchor, anchorsFor) ? `broken anchor ${target}` : null;
}

function linkProblems(line, file, root, anchorsFor) {
  const withoutCode = line.replace(/`[^`]*`/g, '');
  const targets = [...withoutCode.matchAll(/\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)].map((match) => match[1]);
  return targets.map((target) => linkProblem(target, file, root, anchorsFor)).filter(Boolean);
}

function isMissingRepositoryPath(token, root) {
  if (!isBacktickedPath(token)) return false;
  const first = token.split('/')[0];
  if (first === '' || !existsSync(join(root, first))) return false;
  return !existsSync(join(root, token));
}

function pathProblems(line, root) {
  const tokens = [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1].replace(/#.*$/, ''));
  return tokens.filter((token) => isMissingRepositoryPath(token, root)).map((token) => `missing repository path ${token}`);
}

function fileMessages(file, root, anchorsFor) {
  const rel = toPosix(root, file);
  const checkBackticks = !rel.startsWith(BACKTICK_EXEMPT_PREFIX) && !BACKTICK_EXEMPT_FILES.has(rel);
  const messages = [];
  for (const { line, number } of proseLines(readFileSync(file, 'utf8'))) {
    const problems = linkProblems(line, file, root, anchorsFor);
    if (checkBackticks) problems.push(...pathProblems(line, root));
    for (const problem of problems) messages.push(`${rel}:${number}: ${problem}`);
  }
  return messages;
}

/**
 * Checks relative links, anchors and backticked repository paths in the Markdown files under rootDir.
 * @param {string} rootDir
 * @returns {Promise<string[]>} one message per broken link
 */
export async function checkLinks(rootDir) {
  const root = resolve(rootDir);
  const anchorCache = new Map();
  const anchorsFor = (file) => {
    if (!anchorCache.has(file)) anchorCache.set(file, anchorsOf(readFileSync(file, 'utf8')));
    return anchorCache.get(file);
  };
  return findMarkdown(root).flatMap((file) => fileMessages(file, root, anchorsFor));
}

function isMainModule() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const messages = await checkLinks(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
  for (const message of messages) console.error(message);
  process.exit(messages.length > 0 ? 1 : 0);
}
