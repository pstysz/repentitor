import { AlertDialog } from '@base-ui/react/alert-dialog';
import { consentKeyOf, type LegalVersions } from '@repentitor/core/store/platform-config';
import { type JSX, useEffect, useId, useState } from 'react';
import { useHashLocation } from 'wouter/use-hash-location';
import { useT } from '../i18n/LanguageProvider.tsx';
import { LegalLinks } from '../legal/LegalLinks.tsx';
import { ChevronIcon, OfflineIcon } from '../nav/icons.tsx';
import { SignOut } from '../offline/SignOut.tsx';
import * as dialog from '../offline/sign-out.css.ts';
import { useProfile } from '../profile/ProfileGate.tsx';
import { primary, spinner } from '../theme/button.css.ts';
import { pressProps } from '../theme/press.ts';
import * as form from '../views/form.css.ts';
import * as signIn from '../views/sign-in.css.ts';
import * as styles from './consent.css.ts';
import { useRecordConsent } from './record-consent.ts';

const HIDDEN_ROUTES = new Set(['/profile', '/export']);

export function ConsentDialog(): JSX.Element {
  const t = useT();
  const id = useId();
  const { data, port, onboarded } = useProfile();
  const { online, record } = useRecordConsent();
  const [location] = useHashLocation();
  const [versions, setVersions] = useState<LegalVersions | undefined>();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    port.legalVersions().then(
      (next) => {
        if (live) setVersions(next);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [port]);

  const missing = versions !== undefined && !(data.consents ?? []).includes(consentKeyOf(versions));
  const open = missing && !onboarded && !HIDDEN_ROUTES.has(location.replace(/\/$/, ''));

  async function accept(): Promise<void> {
    if (versions === undefined || record === null || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await record(versions);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <AlertDialog.Root open={open}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={dialog.scrim} />
        <AlertDialog.Viewport className={dialog.viewport}>
          <AlertDialog.Popup className={styles.popup}>
            <AlertDialog.Title className={dialog.title}>{t('consent.title')}</AlertDialog.Title>
            <AlertDialog.Description className={dialog.text}>{t('consent.text')}</AlertDialog.Description>
            <LegalLinks />
            <label className={styles.check}>
              <input className={form.checkbox} type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
              {t('consent.check')}
            </label>
            <div role="status" className={styles.status}>
              {!online && (
                <p id={`${id}-offline`} className={form.status}>
                  <span className={form.statusIcon}>
                    <OfflineIcon />
                  </span>
                  {t('consent.offline')}
                </p>
              )}
            </div>
            <div className={dialog.actions}>
              <button
                type="button"
                className={`${primary} ${form.submit}`}
                {...pressProps(!checked || !online || record === null || busy, accept)}
                aria-busy={busy || undefined}
                aria-describedby={[!checked && `${id}-unchecked`, !online && `${id}-offline`].filter(Boolean).join(' ') || undefined}
              >
                {busy && <span className={spinner} aria-hidden="true" />}
                {t('consent.accept')}
              </button>
              {!checked && (
                <p id={`${id}-unchecked`} hidden>
                  {t('consent.unchecked')}
                </p>
              )}
              <div role="alert" className={styles.alert}>
                {failed && <p className={signIn.error}>{t('consent.error')}</p>}
              </div>
              <SignOut className={styles.signOut} />
              <a className={styles.dataLink} href="#/profile">
                {t('consent.data')}
                <span className={styles.chevron}>
                  <ChevronIcon />
                </span>
              </a>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Viewport>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
