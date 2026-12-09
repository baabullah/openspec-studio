// Marker → tasks.md: the human marks the TODO done in the code, Studio checks the
// task off. OpenSpec only reads checkboxes, so this keeps `openspec status`, the
// change stage and archive working without asking the human to edit two files.
//
// Rules: only tick (never untick), only for tasks whose every marker is done, and
// only while no agent is working on the change.

import fs from 'node:fs';
import path from 'node:path';
import { runJson } from '../openspec.ts';
import { isHandoff } from '../workflows.ts';
import { markersDone, progressByTask } from './markers.ts';
import { scanMarkers } from './scan.ts';

export interface ApplyTask { id: string; description?: string; done: boolean; sourcePath: string; line: number }

/**
 * The task number a human sees at the start of the description ("1.2 Add the route").
 * OpenSpec's own `id` is the ordinal in the tracked file, not `1.2`, so markers use
 * the visible number and this maps back to it.
 */
export const visibleTaskId = (t: Pick<ApplyTask, 'id' | 'description'>): string =>
  t.description?.match(/^(\d+(?:\.\d+)*)\b/)?.[1] ?? t.id;

/** Tasks as OpenSpec sees them, with the file and line each checkbox lives on. */
export async function applyTasks(repoAbs: string, change: string): Promise<ApplyTask[] | null> {
  const r = await runJson<{ tasks?: ApplyTask[] }>(['instructions', 'apply', '--change', change], repoAbs);
  if (!r || !Array.isArray(r.tasks)) return null;
  return r.tasks.filter((t) => t && typeof t.id === 'string' && typeof t.sourcePath === 'string' && typeof t.line === 'number');
}

const TASK_LINE = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+)\[ \](\s+)(\S+)(.*)$/;

/** Tick the checkbox at `line` when it still holds task `id`; null when it does not. */
export function tickLine(text: string, line: number, id: string): string | null {
  const lines = text.split('\n');
  const i = line - 1;
  const row = lines[i];
  if (row === undefined) return null;
  const m = row.match(TASK_LINE);
  if (!m || m[3] !== id) return null;
  lines[i] = `${m[1]}[x]${m[2]}${m[3]}${m[4]}`;
  return lines.join('\n');
}

export type SyncState = 'changed' | 'done' | 'skipped' | 'busy' | 'not-handoff' | 'no-tasks';

export interface SyncResult {
  state: SyncState;
  /** tasks whose checkbox Studio just ticked */
  changed: number;
  tasks: number;
  /** markers that match this change */
  markers: number;
}

const empty = (state: SyncState): SyncResult => ({ state, changed: 0, tasks: 0, markers: 0 });

/** Turn the human's marker flips into tasks.md checkboxes for one change. */
export async function syncTaskMarkers(
  repoAbs: string,
  change: string,
  opts: { kind: string | null; busy?: boolean; runningRound?: boolean; budgetMs?: number },
): Promise<SyncResult> {
  if (!isHandoff(opts.kind)) return empty('not-handoff');
  if (opts.busy || opts.runningRound) return empty('busy');
  const tasks = await applyTasks(repoAbs, change);
  if (!tasks?.length) return empty('no-tasks');

  const hits = await scanMarkers(repoAbs, { budgetMs: opts.budgetMs });
  const progress = progressByTask(hits, change);
  const pending = tasks.filter((t) => !t.done && markersDone(progress.get(visibleTaskId(t))));

  const byFile = new Map<string, { line: number; id: string }[]>();
  for (const t of pending) {
    const abs = path.resolve(repoAbs, t.sourcePath);
    if (abs !== repoAbs && !abs.startsWith(repoAbs + path.sep)) continue;
    const list = byFile.get(abs) ?? [];
    list.push({ line: t.line, id: visibleTaskId(t) });
    byFile.set(abs, list);
  }

  let changed = 0;
  for (const [file, edits] of byFile) {
    let text: string;
    try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    let fileChanged = 0;
    // bottom-up, so an earlier edit cannot shift a later line
    for (const e of edits.sort((a, b) => b.line - a.line)) {
      const next = tickLine(text, e.line, e.id);
      if (next !== null) { text = next; fileChanged++; }
    }
    if (!fileChanged) continue;
    try { fs.writeFileSync(file, text); changed += fileChanged; } catch { /* read-only file: leave it */ }
  }
  return { state: changed ? 'changed' : 'done', changed, tasks: tasks.length, markers: hits.filter((h) => h.change === change).length };
}
