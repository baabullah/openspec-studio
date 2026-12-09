// TODO markers in code (hybrid schema): the agent writes them, a human flips
// "open" to "done" when the code is written, and Studio turns that into tasks.md
// progress. The marker carries the change name so ids never collide between changes.

export const MARKER = /TODO-TASK\[([^\]\s]+)\]\s+(open|done)\b/g;

export type MarkerState = 'open' | 'done';

export interface MarkerHit {
  /** path relative to the repo, forward slashes */
  file: string;
  line: number; // 1-based
  change: string;
  task: string;
  state: MarkerState;
}

/** All markers in one file's text. A marker is `TODO-TASK[<change>/<task>] open|done`. */
export function parseMarkers(text: string, file: string): MarkerHit[] {
  const out: MarkerHit[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    MARKER.lastIndex = 0;
    for (let m = MARKER.exec(lines[i]); m; m = MARKER.exec(lines[i])) {
      const [change, task] = splitRef(m[1]);
      if (!change || !task) continue;
      out.push({ file, line: i + 1, change, task, state: m[2] as MarkerState });
    }
  }
  return out;
}

/** `add-hello/1.2` → ['add-hello', '1.2']; taken from the last slash so names may contain one. */
export function splitRef(ref: string): [string | null, string | null] {
  const i = ref.lastIndexOf('/');
  if (i <= 0 || i === ref.length - 1) return [null, null];
  return [ref.slice(0, i), ref.slice(i + 1)];
}

export interface TaskProgress { total: number; done: number }

/** Per-task marker counts for one change. */
export function progressByTask(hits: MarkerHit[], change: string): Map<string, TaskProgress> {
  const out = new Map<string, TaskProgress>();
  for (const h of hits) {
    if (h.change !== change) continue;
    const p = out.get(h.task) ?? { total: 0, done: 0 };
    p.total++;
    if (h.state === 'done') p.done++;
    out.set(h.task, p);
  }
  return out;
}

/** A task is ready for the human's checkbox only when every marker for it is done. */
export const markersDone = (p: TaskProgress | undefined): boolean => !!p && p.total > 0 && p.done === p.total;
