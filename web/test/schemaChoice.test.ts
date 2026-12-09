// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultSchema, setDefaultSchema, useStore } from '../src/store.ts';
import type { WorkflowSchema } from '../../shared/protocol.ts';

const schemas: WorkflowSchema[] = [
  { name: 'spec-driven', description: 'Default', artifacts: ['proposal', 'specs', 'design', 'tasks'], source: 'package', kind: null },
  { name: 'hybrid-sdlc-schema', description: 'Hybrid', artifacts: ['proposal', 'specs', 'design', 'tasks'], source: 'user', kind: 'handoff' },
];

beforeEach(() => {
  localStorage.clear();
  useStore.setState({ repo: '/repo', schemas, projectSchema: 'spec-driven' });
});

describe('new change schema', () => {
  it('starts from the project default when nothing was chosen for the repo', () => {
    expect(defaultSchema()).toBe('spec-driven');
  });

  it('remembers the choice per repo, and ignores a schema that is gone', () => {
    setDefaultSchema('hybrid-sdlc-schema');
    expect(localStorage.getItem('schema:/repo')).toBe('hybrid-sdlc-schema');
    expect(defaultSchema()).toBe('hybrid-sdlc-schema');

    localStorage.setItem('schema:/repo', 'removed-schema');
    expect(defaultSchema()).toBe('spec-driven');
  });

  it('falls back to the first schema when the project names none', () => {
    useStore.setState({ projectSchema: null, repo: '/other' });
    expect(defaultSchema()).toBe('spec-driven');
    useStore.setState({ schemas: [] });
    expect(defaultSchema()).toBeNull();
  });
});
