import type { SessionCard } from '@repentitor/core/session/card';
import type { Run } from '@repentitor/core/session/run';
import { type JSX, useEffect, useRef } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { ToastSlot } from '../notices/toast.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { useCardLesson } from './card-lesson.ts';
import { gapWords } from './cards.ts';
import { Prompt, promptLang } from './Prompt.tsx';
import { SessionLine } from './SessionLine.tsx';
import * as session from './session.css.ts';
import * as styles from './summary.css.ts';

type Props = { run: Run; minutes: number; redo: number; onRedo: () => void; onDone: () => void };

const redMarked = (run: Run): { card: SessionCard; station: number }[] => {
  const seen = new Set<string>();
  const red: { card: SessionCard; station: number }[] = [];
  run.marks.forEach((mark, index) => {
    const card = run.queue[index] as SessionCard;
    if (mark !== 'again' || seen.has(card.key)) return;
    seen.add(card.key);
    red.push({ card, station: index + 1 });
  });
  return red;
};

function RedCard({ card, station }: { card: SessionCard; station: number }): JSX.Element {
  const t = useT();
  const { line } = useCardLesson(card);
  const native = useProfile().data.nativeLanguage;
  return (
    <li className={styles.card} data-line={line}>
      <Prompt text={card.prompt} lang={promptLang(card, native)} words={gapWords(card)} className={styles.cardPrompt} />
      <p className={styles.cardMeta}>{t('session.summary.card', { n: station, type: t(`session.type.${card.type}`) })}</p>
    </li>
  );
}

export function Summary({ run, minutes, redo, onRedo, onDone }: Props): JSX.Element {
  const t = useT();
  const { line: firstLine, lesson } = useCardLesson(run.queue[0] as SessionCard);
  const line = firstLine === 'translations' ? 'grammar' : firstLine;
  const headRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    headRef.current?.focus();
  }, []);
  const count = (mark: 'pass' | 'again'): number => run.marks.filter((each) => each === mark).length;
  const red = redMarked(run);
  const tallies = [
    { key: 'passed', mark: 'pass', tone: 'ok' },
    { key: 'again', mark: 'again', tone: 'bad' },
  ] as const;
  return (
    <ViewFrame title={t('session.summary.title')} line={line} banner={false} {...(lesson && { roundel: lesson })}>
      <SessionLine marks={run.marks} total={run.queue.length} at={null} line={line} />
      <p ref={headRef} tabIndex={-1} className={styles.head}>
        {t('session.summary.head', { count: count('pass') + count('again'), minutes })}
      </p>
      <ul className={styles.tally}>
        {tallies.map(({ key, mark, tone }) => (
          <li key={key} className={styles.row}>
            <span className={styles.swatch} data-tone={tone} />
            <span>{t(`session.summary.${key}`)}</span>
            <b className={styles.count} data-tone={tone}>
              {count(mark)}
            </b>
          </li>
        ))}
        {red.map(({ card, station }) => (
          <RedCard key={card.key} card={card} station={station} />
        ))}
      </ul>
      <div className={styles.buttons} data-line={line}>
        <ToastSlot />
        {redo > 0 && (
          <button type="button" className={session.action} onClick={onRedo}>
            {t('session.summary.redo')}
          </button>
        )}
        <button type="button" className={styles.done} onClick={onDone}>
          {t('session.summary.done')}
        </button>
      </div>
    </ViewFrame>
  );
}
