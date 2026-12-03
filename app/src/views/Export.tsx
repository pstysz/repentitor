import { dayKey } from '@repentitor/core/stats/flush';
import { type JSX, useId, useState } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { useCallable } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import { primary, secondary, spinner, textButton } from '../theme/button.css.ts';
import * as styles from './export.css.ts';
import * as form from './form.css.ts';
import { dataHeading } from './profile.css.ts';

const EXPORT_TIMEOUT_MS = 70_000;

type File = { name: string; text: string };

type Action = 'download' | 'show';

function save(file: File): void {
  const url = URL.createObjectURL(new Blob([file.text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function Export(): JSX.Element {
  const t = useT();
  const timeZone = useTimeZone();
  const { online, call } = useCallable('exportData', EXPORT_TIMEOUT_MS);
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<'export.failed' | 'export.limit' | null>(null);
  const [shown, setShown] = useState(false);
  const disabled = !online || call === null || busy !== null;

  async function load(action: Action): Promise<File | null> {
    if (file !== null) return file;
    if (call === null) return null;
    setBusy(action);
    setError(null);
    try {
      const result = (await call(undefined)) as { exportedAt: string };
      const next = { name: `repentitor-export-${dayKey(Date.parse(result.exportedAt), timeZone)}.json`, text: JSON.stringify(result, null, 2) };
      setFile(next);
      return next;
    } catch (failure) {
      setError((failure as { code?: unknown }).code === 'functions/resource-exhausted' ? 'export.limit' : 'export.failed');
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function download(): Promise<void> {
    const loaded = await load('download');
    if (loaded !== null) save(loaded);
  }

  async function toggle(): Promise<void> {
    if (shown) return setShown(false);
    if ((await load('show')) !== null) setShown(true);
  }

  return (
    <ViewFrame title={t('view.export.title')} back="/profile">
      <section className={styles.section}>
        <h2 className={dataHeading}>{t('export.all.title')}</h2>
        <p className={styles.lead}>{t('export.all.lead')}</p>
        {!online && (
          <p id={`${id}-offline`} className={form.status}>
            <span className={form.statusIcon}>
              <OfflineIcon />
            </span>
            {t('export.offline')}
          </p>
        )}
        <button
          type="button"
          className={`${primary} ${form.submit}`}
          disabled={disabled}
          aria-busy={busy === 'download' ? true : undefined}
          aria-describedby={online ? undefined : `${id}-offline`}
          onClick={download}
        >
          {busy === 'download' && <span className={spinner} aria-hidden="true" />}
          {t('export.all.download')}
        </button>
        <button
          type="button"
          className={`${textButton} ${styles.toggle}`}
          disabled={disabled}
          aria-busy={busy === 'show' ? true : undefined}
          aria-expanded={shown}
          aria-controls={shown ? `${id}-text` : undefined}
          onClick={toggle}
        >
          {t('export.show')}
        </button>
        <div role="status">{error !== null && <p className={form.status}>{t(error)}</p>}</div>
        {shown && file !== null && (
          <div className={styles.file}>
            <label className={form.label} htmlFor={`${id}-text`}>
              {file.name}
            </label>
            <textarea id={`${id}-text`} className={styles.text} readOnly wrap="off" value={file.text} />
            <button
              type="button"
              className={`${secondary} ${styles.copy}`}
              onClick={() => {
                navigator.clipboard.writeText(file.text).catch(() => undefined);
              }}
            >
              {t('export.copy')}
            </button>
          </div>
        )}
      </section>
    </ViewFrame>
  );
}
