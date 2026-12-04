import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Project = { test: { name: string; testTimeout?: number; hookTimeout?: number } };
type Config = { default: { test: { projects: Project[] } } };

const configPath = join(import.meta.dirname, '..', '..', 'vitest.config.ts');
const { default: config } = (await import(configPath)) as Config;
const checkProjects = config.test.projects.filter((project) => project.test.name !== 'emulator');

describe('test limits of the check projects', () => {
  it('lists the five projects of npm run check and the repo project', () => {
    expect(checkProjects.map((project) => project.test.name).sort()).toEqual(['app', 'core', 'functions', 'pipeline', 'repo', 'tools']);
  });

  it.each(['core', 'pipeline', 'repo', 'app', 'functions', 'tools'])('project %s sets no test and no hook limit', (name) => {
    const project = checkProjects.find((candidate) => candidate.test.name === name);
    expect(project?.test.testTimeout).toBe(0);
    expect(project?.test.hookTimeout).toBe(0);
  });
});
