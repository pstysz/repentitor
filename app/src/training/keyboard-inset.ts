import { useEffect, useState } from 'react';

const zoomTolerance = 0.01;

const zoomed = (viewport: VisualViewport): boolean => Math.abs(((viewport as Partial<VisualViewport>).scale ?? 1) - 1) > zoomTolerance;

const insetOf = (viewport: VisualViewport): number =>
  zoomed(viewport) ? 0 : Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));

export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = (): void => setInset(insetOf(viewport));
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);

  return inset;
}
