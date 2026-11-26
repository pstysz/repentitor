import { type JSX, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { Notice } from '../notices/Notice.tsx';
import { secondary } from '../theme/button.css.ts';
import { HOME_SCREEN_KEY, needsHomeScreenCard } from './home-screen.ts';
import * as styles from './offline.css.ts';

const DISMISSED = 'dismissed';

function shouldShow(): boolean {
  try {
    if (localStorage.getItem(HOME_SCREEN_KEY) === DISMISSED) return false;
  } catch {}
  const standaloneDisplay = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches;
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone;
  return needsHomeScreenCard(
    { userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, ...(standalone === undefined ? {} : { standalone }) },
    standaloneDisplay,
  );
}

export function HomeScreenCard(): JSX.Element | null {
  const t = useT();
  const [visible, setVisible] = useState(shouldShow);
  if (!visible) return null;

  const dismiss = (): void => {
    try {
      localStorage.setItem(HOME_SCREEN_KEY, DISMISSED);
    } catch {}
    setVisible(false);
  };

  return (
    <section aria-label={t('homeScreen.title')}>
      <Notice
        tone="info"
        title={t('homeScreen.title')}
        icon={
          <>
            <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
            <path d="M12 8v8M8 12h8" />
          </>
        }
        actions={
          <button type="button" className={secondary} onClick={dismiss}>
            {t('homeScreen.dismiss')}
          </button>
        }
      >
        <ol className={styles.steps}>
          <li>
            {t('homeScreen.step.share.before')}
            <svg
              className={styles.shareIcon}
              aria-hidden="true"
              viewBox="0 0 20 20"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10 2.5v10M6.5 6L10 2.5 13.5 6M6 9H4.5v8.5h11V9H14" />
            </svg>
            {t('homeScreen.step.share.after')}
          </li>
          <li>{t('homeScreen.step.add')}</li>
          <li>{t('homeScreen.step.open')}</li>
        </ol>
        <p className={styles.reason}>{t('homeScreen.reason')}</p>
      </Notice>
    </section>
  );
}
