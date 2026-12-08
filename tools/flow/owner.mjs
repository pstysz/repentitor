const CLEAR = '\x1b[2J\x1b[H';

/**
 * @param {(name: string) => void} rename
 * @param {(text: string) => void} warn
 * @returns {(count: number) => void}
 */
function renamer(rename, warn) {
  /** @type {number | undefined} */
  let named;
  /** @type {string | undefined} */
  let warned;
  return (count) => {
    if (count === named) return;
    try {
      rename(`owner ${count}`);
      named = count;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== warned) warn(`warning: owner tab not renamed: ${message}`);
      warned = message;
    }
  };
}

/**
 * @param {{
 *   read: () => string | undefined,
 *   render: (text: string | undefined) => { text: string, count: number },
 *   print: (text: string) => void,
 *   warn: (text: string) => void,
 *   rename?: (name: string) => void,
 *   sleep: (ms: number) => void,
 *   pollMs: number,
 * }} options
 * @returns {never}
 */
export function ownerWatch({ read, render, print, warn, rename, sleep, pollMs }) {
  const name = rename === undefined ? () => {} : renamer(rename, warn);
  let shown = false;
  /** @type {string | undefined} */
  let last;
  let count = 0;
  for (;;) {
    const text = read();
    if (!shown || text !== last) {
      const screen = render(text);
      print(`${CLEAR}${screen.text}`);
      shown = true;
      last = text;
      count = screen.count;
    }
    name(count);
    sleep(pollMs);
  }
}
