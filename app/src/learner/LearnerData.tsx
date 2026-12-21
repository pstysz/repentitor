import { placeOf } from '@repentitor/core/entry/key';
import { createScheduler, type Scheduler } from '@repentitor/core/srs/scheduler';
import type { EntryState } from '@repentitor/core/srs/state';
import type { Word } from '@repentitor/core/store/words';
import { createContext, type JSX, type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useReport } from '../errors/ReportContext.tsx';
import { requestPersist } from '../offline/persist.ts';
import { createUnsynced, type Unsynced } from '../offline/unsynced.ts';
import { useProfile } from '../profile/ProfileGate.tsx';
import { pageOfWord, type Removals, withNewer, withRemovals, withWord } from './apply.ts';
import type { LearnerData, LearnerPort, LearnerState } from './port.ts';
import { createTrainer, type Trainer } from './trainer.ts';

const LearnerContext = createContext<LearnerState | null>(null);
const TrainingContext = createContext<Trainer | null>(null);
const PortContext = createContext<LearnerPort | null>(null);
const UnsyncedContext = createContext<Unsynced | null>(null);
const LatestContext = createContext<(() => LearnerData | null) | null>(null);

const unavailable = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined } as unknown as Storage;

export function deviceStorage(): Storage {
  try {
    return localStorage;
  } catch {
    return unavailable;
  }
}

export function useLearnerData(): LearnerState {
  const state = useContext(LearnerContext);
  if (state === null) throw new Error('useLearnerData outside LearnerDataProvider');
  return state;
}

export function useLearnerPort(): LearnerPort {
  const port = useContext(PortContext);
  if (port === null) throw new Error('useLearnerPort outside LearnerDataProvider');
  return port;
}

export function useLatestLearnerData(): () => LearnerData | null {
  const read = useContext(LatestContext);
  if (read === null) throw new Error('useLatestLearnerData outside LearnerDataProvider');
  return read;
}

export function useUnsyncedCount(): number {
  const unsynced = useContext(UnsyncedContext);
  if (unsynced === null) throw new Error('useUnsyncedCount outside LearnerDataProvider');
  return useSyncExternalStore(unsynced.subscribe, unsynced.count);
}

export function useTraining(): Trainer | null {
  return useContext(TrainingContext);
}

function knownZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone });
    return timeZone;
  } catch {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
}

export function useTimeZone(): string {
  return knownZone(useProfile().data.timezone);
}

const sameWord = (a: Word, b: Word): boolean =>
  a.native === b.native &&
  a.en === b.en &&
  a.example === b.example &&
  a.note === b.note &&
  a.at === b.at &&
  a.accept.length === b.accept.length &&
  a.accept.every((each, i) => each === b.accept[i]);

const splitKey = (key: string): [string, string] => {
  const slash = key.indexOf('/');
  return [key.slice(0, slash), key.slice(slash + 1)];
};

function unconfirmedWords(data: LearnerData, words: Readonly<Record<string, Word | null>>): Record<string, Word | null> {
  return Object.fromEntries(
    Object.entries(words).filter(([key, word]) => {
      const [pageId, id] = splitKey(key);
      const stored = data.words[pageId]?.words?.[id];
      return word === null ? stored !== undefined : stored === undefined || !sameWord(stored, word);
    }),
  );
}

const withWords = (data: LearnerData, words: Readonly<Record<string, Word | null>>): LearnerData =>
  Object.entries(words).reduce((current, [key, word]) => withWord(current, ...splitKey(key), word), data);

function unconfirmed(data: LearnerData, removals: Removals): Record<string, number | null> {
  return Object.fromEntries(
    Object.entries(removals).filter(([key, at]) => {
      const place = placeOf(key);
      return place.collection !== 'progress' || data.removed[place.doc]?.[place.map]?.[place.id] !== (at ?? undefined);
    }),
  );
}

export function LearnerDataProvider({ port, children }: { port: LearnerPort; children?: ReactNode }): JSX.Element {
  const { uid, data } = useProfile();
  const report = useReport();
  const timezone = knownZone(data.timezone);
  const [state, setState] = useState<LearnerState>({ status: 'loading' });
  const [scheduler, setScheduler] = useState<Scheduler | null>(null);
  const [trainer, setTrainer] = useState<Trainer | null>(null);
  const latest = useRef<LearnerData | null>(null);
  const [readLatest] = useState(() => () => latest.current);
  const [unsynced, setUnsynced] = useState(() => createUnsynced(deviceStorage(), report));
  const [owner, setOwner] = useState(uid);
  if (owner !== uid) {
    setOwner(uid);
    setUnsynced(createUnsynced(deviceStorage(), report));
  }
  const written = useRef<Record<string, EntryState>>({});
  const removals = useRef<Record<string, number | null>>({});
  const words = useRef<Record<string, Word | null>>({});
  const started = useRef(false);
  const afterReread = useRef<(() => void) | null>(null);
  const loaded = state.status !== 'loading';

  useEffect(() => {
    void createScheduler().then(setScheduler);
  }, []);

  useEffect(() => {
    void requestPersist(navigator.storage);
  }, []);

  useEffect(() => {
    written.current = {};
    removals.current = {};
    words.current = {};
    started.current = false;
    return port.watch(uid, timezone, (next) => {
      if (next.status === 'loading') return setState(next);
      removals.current = unconfirmed(next.data, removals.current);
      words.current = unconfirmedWords(next.data, words.current);
      latest.current = withRemovals(withNewer(withWords(next.data, words.current), written.current), removals.current);
      setState({ status: next.status, data: latest.current });
      if (next.status !== 'fresh') return;
      const run = afterReread.current;
      afterReread.current = null;
      run?.();
    });
  }, [port, uid, timezone]);

  useEffect(() => {
    port.pendingWrites().then(unsynced.synced, () => undefined);
  }, [port, unsynced]);

  useEffect(() => {
    if (scheduler === null || !loaded) return;
    const created = createTrainer({
      uid,
      timeZone: timezone,
      scheduler,
      now: Date.now,
      newId: () => crypto.randomUUID(),
      randomBytes: () => crypto.getRandomValues(new Uint8Array(12)),
      write: (ops) => port.write(ops),
      track: unsynced.track,
      data: () => latest.current as LearnerData,
      update: (change) => {
        latest.current = change(latest.current as LearnerData);
        const next = latest.current;
        setState((current) => ({ ...current, data: next }) as LearnerState);
      },
    });
    setTrainer({
      ...created,
      answer: (card, outcome, hinted, ms) => {
        const states = created.answer(card, outcome, hinted, ms);
        Object.assign(written.current, states);
        return states;
      },
      override: (card) => {
        const states = created.override(card);
        Object.assign(written.current, states);
        return states;
      },
      setHard: (key, on) => {
        const states = created.setHard(key, on);
        Object.assign(written.current, states);
        return states;
      },
      remove: (key) => {
        const marked = created.remove(key);
        Object.assign(removals.current, marked);
        return marked;
      },
      restore: (key) => {
        const restored = created.restore(key);
        Object.assign(removals.current, restored);
        return restored;
      },
      saveWord: (id, fields) => {
        const saved = created.saveWord(id, fields);
        const data = latest.current as LearnerData;
        const pageId = pageOfWord(data, saved) as string;
        words.current[`${pageId}/${saved}`] = data.words[pageId]?.words?.[saved] as Word;
        return saved;
      },
      deleteWord: (id) => {
        const pageId = pageOfWord(latest.current as LearnerData, id);
        created.deleteWord(id);
        if (pageId !== undefined) words.current[`${pageId}/${id}`] = null;
      },
    });
    return () => setTrainer(null);
  }, [port, uid, timezone, scheduler, loaded, unsynced]);

  useEffect(() => {
    if (trainer === null || started.current || (state.status !== 'fresh' && state.status !== 'offline')) return;
    started.current = true;
    trainer.start();
  }, [trainer, state.status]);

  useEffect(() => {
    if (trainer === null) return;
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        trainer.hide();
        return;
      }
      if (started.current) afterReread.current = () => trainer.start();
      port.reread();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      afterReread.current = null;
    };
  }, [port, trainer]);

  return (
    <PortContext value={port}>
      <UnsyncedContext value={unsynced}>
        <LatestContext value={readLatest}>
          <LearnerContext value={state}>
            <TrainingContext value={trainer}>{children}</TrainingContext>
          </LearnerContext>
        </LatestContext>
      </UnsyncedContext>
    </PortContext>
  );
}
