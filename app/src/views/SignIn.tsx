import { type JSX, useState } from 'react';
import { signInErrorKey } from '../auth/sign-in-error.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { primary } from '../theme/button.css.ts';
import * as styles from './sign-in.css.ts';

export function SignIn({ signIn }: { signIn: () => Promise<void> }): JSX.Element {
  const t = useT();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<ReturnType<typeof signInErrorKey>>(null);

  async function start(): Promise<void> {
    setRunning(true);
    setError(null);
    try {
      await signIn();
    } catch (failure) {
      setError(signInErrorKey(failure));
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.column}>
        <div className={styles.line} aria-hidden="true">
          <span className={styles.stop} />
          <span className={styles.bar} />
          <span className={styles.stop} />
        </div>
        <h1 className={styles.title}>RepENtitor</h1>
        <p className={styles.lead}>{t('signIn.lead')}</p>
        <button type="button" className={`${primary} ${styles.action}`} disabled={running} onClick={start}>
          {t('signIn.google')}
        </button>
        <div role="status">{error && <p className={styles.error}>{t(error)}</p>}</div>
        <p className={styles.help}>{t('signIn.recaptcha')}</p>
      </div>
    </main>
  );
}
