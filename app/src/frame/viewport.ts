const keyboardGap = 150;
const settleMs = 50;
const revealMs = 600;

export function pinViewport(win: Window = window): () => void {
  const viewport = win.visualViewport;
  if (!viewport) return () => {};
  const doc = win.document;
  const root = doc.documentElement;
  let frame = 0;
  let open = false;
  let revealUntil = 0;
  let stopped = false;

  const reveal = (): void => {
    const field = doc.activeElement;
    if (field instanceof HTMLElement && field !== doc.body) {
      const view = field.closest('main, [role="dialog"], [role="alertdialog"]');
      view?.querySelector<HTMLElement>('[data-reveal]')?.scrollIntoView({ block: 'nearest' });
      const dialog = field.closest('[role="dialog"], [role="alertdialog"]');
      const fields = [...(dialog?.querySelectorAll<HTMLInputElement>('input, select, textarea') ?? [])];
      const at = fields.indexOf(field as HTMLInputElement);
      if (at < 0) field.scrollIntoView({ block: 'nearest' });
      else {
        for (const shown of [fields[at - 1], fields[at + 1], fields[at]]) {
          shown?.labels?.[0]?.scrollIntoView({ block: 'nearest' });
          shown?.scrollIntoView({ block: 'nearest' });
        }
      }
    }
  };
  const apply = (): void => {
    frame = 0;
    const keyboard = root.clientHeight - viewport.height * viewport.scale > keyboardGap;
    if (keyboard) {
      root.style.setProperty('--app-top', `${viewport.offsetTop}px`);
      root.style.setProperty('--app-h', `${viewport.height}px`);
      root.dataset.keyboard = '';
      if (!open) revealUntil = win.performance.now() + revealMs;
      if (win.performance.now() < revealUntil) reveal();
    } else {
      root.style.removeProperty('--app-top');
      root.style.removeProperty('--app-h');
      delete root.dataset.keyboard;
      if (open) win.scrollTo(0, 0);
    }
    open = keyboard;
  };
  const schedule = (): void => {
    if (!frame) frame = win.requestAnimationFrame(apply);
    win.setTimeout(() => {
      if (!stopped && !frame) frame = win.requestAnimationFrame(apply);
    }, settleMs);
  };
  const onFocus = (): void => {
    revealUntil = win.performance.now() + revealMs;
    schedule();
  };

  viewport.addEventListener('resize', schedule);
  viewport.addEventListener('scroll', schedule);
  doc.addEventListener('focusin', onFocus);
  apply();
  return () => {
    stopped = true;
    viewport.removeEventListener('resize', schedule);
    viewport.removeEventListener('scroll', schedule);
    doc.removeEventListener('focusin', onFocus);
    if (frame) win.cancelAnimationFrame(frame);
  };
}
