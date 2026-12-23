import { parseKey } from '@repentitor/core/entry/key';
import { type JSX, useEffect, useEffectEvent, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { pageOfWord } from '../learner/apply.ts';
import { deviceStorage, useLearnerData, useTimeZone } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { chip } from '../lessons/chip.css.ts';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { type LessonTask, tasksOf } from '../lessons/tasks.ts';
import { OfflineIcon } from '../nav/icons.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import type { ReportRow } from '../profile/port.ts';
import { readSeen, type Seen, writeSeen } from '../reports/seen.ts';
import * as form from './form.css.ts';
import * as library from './library.css.ts';
import * as removed from './removed.css.ts';
import * as styles from './reports.css.ts';

type Title = { text: string; native: boolean; place?: { lesson: LessonTask['lesson']; type: LessonTask['type'] } };

const SNAPSHOT_FIELDS = ['full', 'en', 'sentence', 'native'] as const;

function liveTitle(key: string, data: LearnerData): Title | null {
  const entry = parseKey(key);
  if (entry.kind === 'own') {
    const page = pageOfWord(data, entry.id);
    const word = page === undefined ? undefined : data.words[page]?.words?.[entry.id];
    if (word === undefined) return null;
    return word.en === '' ? { text: word.native, native: true } : { text: word.en, native: false };
  }
  const lesson = data.lessons[entry.lessonId];
  const task = lesson === undefined ? undefined : tasksOf(lesson).find((each) => each.key === key);
  return task === undefined ? null : { text: task.title, native: task.nativeTitle === true, place: { lesson: task.lesson, type: task.type } };
}

function snapshotTitle(snapshot: ReportRow['snapshot']): Title | null {
  for (const field of SNAPSHOT_FIELDS) {
    const value = snapshot?.[field];
    if (typeof value === 'string' && value !== '') return { text: value, native: field === 'native' };
  }
  return null;
}

function ReportItem({ row, data, seen }: { row: ReportRow; data: LearnerData; seen: Seen | null }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const { data: profile } = useProfile();
  const title = liveTitle(row.key, data) ?? snapshotTitle(row.snapshot);
  const { resolution } = row;
  const isNew = seen !== null && resolution !== undefined && resolution.at > seen.at;
  const date = (at: number): string => formatRemovalDate(at, timeZone, language);
  return (
    <li className={styles.row}>
      <span className={library.title} lang={title === null ? undefined : title.native ? profile.nativeLanguage : 'en'} dir="auto">
        {title === null ? t('reports.gone') : title.text}
      </span>
      <span className={styles.chips}>
        <span className={row.status === 'fixed' ? chip.ok : chip.plain}>{t(`report.status.${row.status}`)}</span>
        {isNew && <span className={styles.fresh}>{t('reports.new')}</span>}
      </span>
      {resolution?.code !== undefined && <span className={styles.code}>{t(`report.code.${resolution.code}`)}</span>}
      {resolution?.note !== undefined && (
        <span className={styles.note} lang={profile.nativeLanguage} dir="auto">
          {resolution.note}
        </span>
      )}
      {title?.place !== undefined && (
        <span className={removed.meta}>
          {t('removed.place', { kind: title.place.lesson.kind, number: title.place.lesson.number, type: title.place.type })}
        </span>
      )}
      <span className={removed.meta}>{t('reports.sent', { date: date(row.createdAt) })}</span>
      {resolution !== undefined && <span className={removed.meta}>{t('reports.answered', { date: date(resolution.at) })}</span>}
    </li>
  );
}

export function Reports(): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const { uid, data: profile, port } = useProfile();
  const [seen] = useState(() => readSeen(deviceStorage(), uid));
  const [read, setRead] = useState<{ rows: ReportRow[]; answered: Seen } | 'failed' | null>(null);
  const loaded = learner.status !== 'loading';

  const resolved = useEffectEvent((rows: ReportRow[]) => {
    setRead({ rows, answered: { count: profile.answeredReports, at: Date.now() } });
  });

  useEffect(() => {
    let live = true;
    port.reports(uid).then(
      (list) => {
        if (live) resolved(list);
      },
      () => {
        if (live) setRead('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [port, uid]);

  useEffect(() => {
    if (read !== null && read !== 'failed' && loaded) writeSeen(deviceStorage(), uid, read.answered);
  }, [read, loaded, uid]);

  const rows = read === null || read === 'failed' ? read : read.rows;

  return (
    <ViewFrame title={t('view.reports.title')} back="/profile">
      {rows === null || !loaded ? (
        <Loading />
      ) : rows === 'failed' ? (
        <div role="status" className={styles.failure}>
          <p className={form.status}>
            <span className={form.statusIcon}>
              <OfflineIcon />
            </span>
            {t('reports.failed')}
          </p>
        </div>
      ) : (
        <>
          <p className={removed.lead}>{t('reports.lead')}</p>
          {rows.length === 0 ? (
            <p role="status" className={library.empty}>
              {t('reports.empty')}
            </p>
          ) : (
            <ul className={library.list}>
              {rows.map((row) => (
                <ReportItem key={row.id} row={row} data={learner.data} seen={seen} />
              ))}
            </ul>
          )}
        </>
      )}
    </ViewFrame>
  );
}
