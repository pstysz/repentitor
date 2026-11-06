import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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

/**
 * Checks relative links, anchors and backticked repository paths in the Markdown files under rootDir.
 * @param {string} rootDir
 * @returns {Promise<string[]>} one message per broken link
 */
export async function checkLinks(rootDir) {
  const root = resolve(rootDir);
  const messages = [];
  const anchorCache = new Map();
  const anchorsFor = (file) => {
    if (!anchorCache.has(file)) anchorCache.set(file, anchorsOf(readFileSync(file, 'utf8')));
    return anchorCache.get(file);
  };

  for (const file of findMarkdown(root)) {
    const rel = relative(root, file).split(sep).join('/');
    const checkBackticks = !rel.startsWith(BACKTICK_EXEMPT_PREFIX) && !BACKTICK_EXEMPT_FILES.has(rel);
    const report = (number, text) => messages.push(`${rel}:${number}: ${text}`);

    for (const { line, number } of proseLines(readFileSync(file, 'utf8'))) {
      const withoutCode = line.replace(/`[^`]*`/g, '');
      for (const match of withoutCode.matchAll(/\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
        const target = match[1];
        if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
        const hash = target.indexOf('#');
        const path = hash === -1 ? target : target.slice(0, hash);
        const anchor = hash === -1 ? '' : target.slice(hash + 1);
        const resolved = path === '' ? file : path.startsWith('/') ? join(root, path) : resolve(dirname(file), decodeURI(path));
        if (!existsSync(resolved)) {
          report(number, `broken link target ${target}`);
        } else if (anchor && resolved.endsWith('.md') && statSync(resolved).isFile() && !anchorsFor(resolved).has(decodeURI(anchor).toLowerCase())) {
          report(number, `broken anchor ${target}`);
        }
      }

      if (!checkBackticks) continue;
      for (const match of line.matchAll(/`([^`]+)`/g)) {
        const token = match[1].replace(/#.*$/, '');
        if (!isBacktickedPath(token)) continue;
        const first = token.split('/')[0];
        if (first === '' || !existsSync(join(root, first))) continue;
        if (!existsSync(join(root, token))) report(number, `missing repository path ${token}`);
      }
    }
  }
  return messages;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const messages = await checkLinks(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
  for (const message of messages) console.error(message);
  process.exit(messages.length > 0 ? 1 : 0);
}
