import { mulberry32 } from '@repentitor/core/hint/ladder';
import type { SessionCard } from '@repentitor/core/session/card';
import { ownSet } from '@repentitor/core/session/sets';
import type { Word } from '@repentitor/core/store/words';
import { type JSX, useState } from 'react';
import { Link } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { trainable } from '../learner/apply.ts';
import { useLearnerData, useTimeZone, useTraining } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { ChevronIcon, SearchIcon } from '../nav/icons.tsx';
import { primary, secondary } from '../theme/button.css.ts';
import { cardsOf } from '../training/cards.ts';
import { TrainingSession } from '../training/TrainingSession.tsx';
import { LibrarySwitch } from './Library.tsx';
import * as library from './library.css.ts';
import * as removed from './removed.css.ts';
import * as styles from './words.css.ts';

type Entry = { id: string; word: Word };

const entriesOf = (data: LearnerData): Entry[] =>
  Object.values(data.words)
    .flatMap((page) => Object.entries(page.words ?? {}).map(([id, word]) => ({ id, word })))
    .sort((a, b) => b.word.at - a.word.at);

const matchesWord = (word: Word, query: string): boolean => {
  const needle = query.trim().toLocaleLowerCase();
  return [word.native, word.en].some((text) => text.toLocaleLowerCase().includes(needle));
};

function Glyph({ path }: { path: string }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}

function WordRow({ id, word }: Entry): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const english = trainable(word);
  return (
    <li>
      <Link href={`/library/words/${id}`} className={styles.row}>
        <span>
          <span className={english ? library.title : `${library.title} ${styles.missing}`}>{english ? word.en : t('words.noEnglish')}</span>
          <span className={library.sub}>{word.native}</span>
          <span className={styles.metaLine}>
            {t('words.added', { date: formatRemovalDate(word.at, timeZone, language) })}
            {!english && <span className={styles.warnChip}>{t('words.outOfReview')}</span>}
          </span>
        </span>
        <span className={library.chevron}>
          <ChevronIcon />
        </span>
      </Link>
    </li>
  );
}

export function MyWords(): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const trainer = useTraining();
  const [query, setQuery] = useState('');
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const [started, setStarted] = useState<SessionCard[] | null>(null);

  if (started !== null) {
    return (
      <TrainingSession
        cards={started}
        mode="own"
        onExit={() => {
          setSeed(Math.floor(Math.random() * 2 ** 32));
          setStarted(null);
        }}
      />
    );
  }

  const data = learner.status === 'loading' ? undefined : learner.data;
  const entries = data === undefined ? [] : entriesOf(data);
  const add = (className: string): JSX.Element => (
    <Link href="/library/words/new" className={`${className} ${styles.wide}`}>
      <Glyph path="M12 5v14M5 12h14" />
      {t('words.add')}
    </Link>
  );

  if (data === undefined || (learner.status === 'cached' && entries.length === 0)) {
    return (
      <ViewFrame title={t('view.library.title')}>
        <LibrarySwitch current="words" />
        <Loading />
      </ViewFrame>
    );
  }

  if (entries.length === 0) {
    return (
      <ViewFrame title={t('view.library.title')}>
        <LibrarySwitch current="words" />
        <p className={removed.lead}>{t('words.empty')}</p>
        {add(primary)}
      </ViewFrame>
    );
  }

  const set = ownSet(cardsOf(data), mulberry32(seed));
  const shown = entries.filter((entry) => matchesWord(entry.word, query));
  return (
    <ViewFrame title={t('view.library.title')}>
      <LibrarySwitch current="words" />
      <div className={styles.actions}>
        <button type="button" className={`${primary} ${styles.wide}`} disabled={trainer === null || set.length === 0} onClick={() => setStarted(set)}>
          {t('words.practise')}
          <Glyph path="M5 12h14M13 6l6 6-6 6" />
        </button>
        {add(secondary)}
      </div>
      <div className={library.searchBox}>
        <span className={library.searchMark}>
          <SearchIcon />
        </span>
        <input
          type="search"
          className={library.search}
          aria-label={t('words.search')}
          placeholder={t('words.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {shown.length === 0 ? (
        <p role="status" className={library.empty}>
          {t('words.noMatch', { query: query.trim() })}
        </p>
      ) : (
        <ul className={library.list}>
          {shown.map((entry) => (
            <WordRow key={entry.id} {...entry} />
          ))}
        </ul>
      )}
      <p className={styles.note}>{t('words.note')}</p>
    </ViewFrame>
  );
}
