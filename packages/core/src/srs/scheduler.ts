import { DefaultScheduler } from 'ts-fsrs';

export type Scheduler = DefaultScheduler<'FSRS-7'>;

export const createScheduler = (): Promise<Scheduler> => DefaultScheduler({ desiredRetention: 0.9, enableFuzz: true });
