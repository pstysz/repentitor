import { type JSX, useLayoutEffect, useRef, useState } from 'react';
import * as frame from '../frame/frame.css.ts';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import * as nav from '../nav/nav.css.ts';
import * as styles from './diagnostics.css.ts';

const DISPLAY_MODES = ['fullscreen', 'standalone', 'minimal-ui', 'browser'] as const;

type Box = { x: number; y: number; width: number; height: number };

type Reading = readonly (readonly [MessageKey, string | number | Box | null])[];

function boxOf(className: string): Box | null {
  const element = document.getElementsByClassName(className)[0];
  if (element === undefined) return null;
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
}

function displayMode(): string | null {
  if (typeof window.matchMedia !== 'function') return null;
  return DISPLAY_MODES.find((mode) => window.matchMedia(`(display-mode: ${mode})`).matches) ?? null;
}

function read(probe: Element): Reading {
  const insets = window.getComputedStyle(probe);
  const viewport = window.visualViewport;
  return [
    ['diagnostics.insetTop', insets.paddingTop],
    ['diagnostics.insetRight', insets.paddingRight],
    ['diagnostics.insetBottom', insets.paddingBottom],
    ['diagnostics.insetLeft', insets.paddingLeft],
    ['diagnostics.innerWidth', window.innerWidth],
    ['diagnostics.innerHeight', window.innerHeight],
    ['diagnostics.screenWidth', window.screen.width],
    ['diagnostics.screenHeight', window.screen.height],
    ['diagnostics.viewportHeight', viewport ? viewport.height : null],
    ['diagnostics.displayMode', displayMode()],
    ['diagnostics.band', boxOf(frame.band)],
    ['diagnostics.tabBar', boxOf(nav.nav)],
  ];
}

export function Diagnostics(): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 2, useGrouping: false });
  const probe = useRef<HTMLDivElement>(null);
  const [reading, setReading] = useState<Reading>([]);

  useLayoutEffect(() => {
    const update = (): void => {
      if (probe.current !== null) setReading(read(probe.current));
    };
    const viewport = window.visualViewport;
    update();
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
    };
  }, []);

  const shown = (value: string | number | Box | null): string => {
    if (value === null) return t('diagnostics.none');
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return number.format(value);
    return t('diagnostics.box', {
      x: number.format(value.x),
      y: number.format(value.y),
      width: number.format(value.width),
      height: number.format(value.height),
    });
  };

  return (
    <ViewFrame title={t('view.diagnostics.title')} back="/profile">
      <div ref={probe} className={styles.probe} aria-hidden="true" />
      <dl className={styles.list}>
        {reading.map(([label, value]) => (
          <div key={label} className={styles.row}>
            <dt className={styles.name}>{t(label)}</dt>
            <dd className={styles.value}>{shown(value)}</dd>
          </div>
        ))}
      </dl>
    </ViewFrame>
  );
}
