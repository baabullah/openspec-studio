import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-tasks-data-'));
process.env.STUDIO_DATA = DATA;
const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-tasks-'));
const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-tasks-bin-'));
const bin = path.join(binDir, 'openspec');
// the CLI is always run with the repo as cwd, so $PWD is the repo
fs.writeFileSync(bin, `#!/bin/sh
printf '{"tasks":[{"id":"1","description":"1.1 First","done":false,"sourcePath":"%s/openspec/changes/c1/tasks.md","line":3},{"id":"2","description":"1.2 Second","done":false,"sourcePath":"%s/openspec/changes/c1/tasks.md","line":4},{"id":"3","description":"1.3 Third","done":false,"sourcePath":"%s/openspec/changes/c1/tasks.md","line":5}]}' "$PWD" "$PWD" "$PWD"
`, { mode: 0o755 });
process.env.OPENSPEC_BIN = bin;

const markers = await import('../src/tasks/markers.ts');
const sync = await import('../src/tasks/sync.ts');

const mk = (...p: string[]) => { const d = path.join(...p); fs.mkdirSync(d, { recursive: true }); return d; };
const changeDir = mk(repo, 'openspec', 'changes', 'c1');
const tasksFile = path.join(changeDir, 'tasks.md');
const writeTasks = () => fs.writeFileSync(tasksFile, '# Tasks\n\n- [ ] 1.1 First\n- [ ] 1.2 Second\n- [ ] 1.3 Third\n');
const write = (name: string, text: string) => fs.writeFileSync(path.join(repo, name), text);

describe.skipIf(process.platform === 'win32')('TODO markers', () => {
  it('parses the marker and splits the change from the task', () => {
    const hits = markers.parseMarkers('// TODO-TASK[add-auth/1.2] open — x\n// TODO-TASK[add-auth/1.2] done\n', 'src/a.ts');
    expect(hits).toEqual([
      { file: 'src/a.ts', line: 1, change: 'add-auth', task: '1.2', state: 'open' },
      { file: 'src/a.ts', line: 2, change: 'add-auth', task: '1.2', state: 'done' },
    ]);
    expect(markers.splitRef('ns/add-auth/1.2')).toEqual(['ns/add-auth', '1.2']);
    expect(markers.splitRef('nope')).toEqual([null, null]);
  });

  it('needs every marker of a task to be done', () => {
    const hits = markers.parseMarkers(
      'TODO-TASK[c/1] done\nTODO-TASK[c/1] open\nTODO-TASK[c/2] done\nTODO-TASK[other/3] done\n', 'a.js',
    );
    const p = markers.progressByTask(hits, 'c');
    expect(markers.markersDone(p.get('1'))).toBe(false);
    expect(markers.markersDone(p.get('2'))).toBe(true);
    expect(markers.markersDone(p.get('3'))).toBe(false); // belongs to another change
    expect(markers.markersDone(undefined)).toBe(false);
  });

  it('ticks only the line that still holds the task id', () => {
    const text = '# T\n- [ ] 1.1 One\n- [x] 1.2 Two\n';
    expect(sync.tickLine(text, 2, '1.1')).toBe('# T\n- [x] 1.1 One\n- [x] 1.2 Two\n');
    expect(sync.tickLine(text, 2, '9.9')).toBeNull();
    expect(sync.tickLine(text, 1, '1.1')).toBeNull();
    expect(sync.tickLine(text, 3, '1.2')).toBeNull(); // already done
  });

  it('uses the task number a human sees, not OpenSpec\'s ordinal id', () => {
    expect(sync.visibleTaskId({ id: '1', description: '1.1 Add the route' })).toBe('1.1');
    expect(sync.visibleTaskId({ id: '2', description: '1.2.3 Deep task' })).toBe('1.2.3');
    expect(sync.visibleTaskId({ id: '7', description: 'No number here' })).toBe('7');
  });
});

describe.skipIf(process.platform === 'win32')('marker sync', () => {
  it('ticks tasks whose markers are done, and nothing else', async () => {
    writeTasks();
    write('a.js', '// TODO-TASK[c1/1.1] done\nexport const a = 1;\n');
    write('b.js', '// TODO-TASK[c1/1.2] open\n// TODO-TASK[c1/1.2] done\n');
    write('c.js', '// nothing here\n');
    const r = await sync.syncTaskMarkers(repo, 'c1', { kind: 'handoff', budgetMs: 2000 });
    expect(r).toMatchObject({ state: 'changed', changed: 1, tasks: 3 });
    expect(fs.readFileSync(tasksFile, 'utf8')).toContain('- [x] 1.1 First');
    expect(fs.readFileSync(tasksFile, 'utf8')).toContain('- [ ] 1.2 Second');
    expect(fs.readFileSync(tasksFile, 'utf8')).toContain('- [ ] 1.3 Third');
  });

  it('does nothing on a second run, while the agent works, or for another schema kind', async () => {
    expect((await sync.syncTaskMarkers(repo, 'c1', { kind: 'handoff' })).changed).toBe(0);
    expect((await sync.syncTaskMarkers(repo, 'c1', { kind: 'handoff', busy: true })).state).toBe('busy');
    expect((await sync.syncTaskMarkers(repo, 'c1', { kind: null })).state).toBe('not-handoff');
  });

  it('never unticks a task when a marker goes back to open', async () => {
    write('a.js', '// TODO-TASK[c1/1.1] open\n');
    await sync.syncTaskMarkers(repo, 'c1', { kind: 'handoff' });
    expect(fs.readFileSync(tasksFile, 'utf8')).toContain('- [x] 1.1 First');
  });

  it('finishes the remaining tasks once their markers are done', async () => {
    write('b.js', '// TODO-TASK[c1/1.2] done\n');
    write('c.js', '// TODO-TASK[c1/1.3] done\n// TODO-TASK[c1/1.3] done\n');
    const r = await sync.syncTaskMarkers(repo, 'c1', { kind: 'handoff' });
    expect(r.changed).toBe(2);
    expect(fs.readFileSync(tasksFile, 'utf8')).not.toContain('- [ ]');
  });
});
