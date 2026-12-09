// Walk a repo for TODO markers. Cheap enough to run when a change opens, but still
// bounded: a huge or slow tree must not hold the request. Skips VCS data, dependency
// and build folders, `openspec/` itself, hidden folders, binaries and big files.

import fs from 'node:fs';
import path from 'node:path';
import { parseMarkers, type MarkerHit } from './markers.ts';

const SKIP = new Set([
  'node_modules', 'dist', 'build', 'out', 'target', 'vendor', 'coverage', '.cache',
  'venv', '.venv', '__pycache__', 'openspec',
]);
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|tar|woff2?|ttf|otf|mp3|mp4|mov|avi|wav|map|lock)$/i;

export interface ScanOptions { budgetMs?: number; maxFiles?: number; maxBytes?: number }

export async function scanMarkers(repoAbs: string, opts: ScanOptions = {}): Promise<MarkerHit[]> {
  const deadline = Date.now() + (opts.budgetMs ?? 3000);
  const maxFiles = opts.maxFiles ?? 20_000;
  const maxBytes = opts.maxBytes ?? 1024 * 1024;
  const hits: MarkerHit[] = [];
  let files = 0;
  let level = [repoAbs];

  const read = async (full: string) => {
    try {
      if ((await fs.promises.stat(full)).size > maxBytes) return;
      const buf = await fs.promises.readFile(full);
      if (buf.includes(0)) return; // binary
      const text = buf.toString('utf8');
      if (!text.includes('TODO-TASK')) return;
      hits.push(...parseMarkers(text, path.relative(repoAbs, full).split(path.sep).join('/')));
    } catch { /* vanished or unreadable */ }
  };

  while (level.length && Date.now() < deadline && files < maxFiles) {
    const next: string[] = [];
    let i = 0;
    const worker = async () => {
      while (i < level.length) {
        if (Date.now() > deadline || files >= maxFiles) return;
        const dir = level[i++];
        let entries: fs.Dirent[];
        try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
        for (const e of entries) {
          if (Date.now() > deadline || files >= maxFiles) return;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
            next.push(full);
          } else if (e.isFile()) {
            if (BINARY.test(e.name)) continue;
            files++;
            await read(full);
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, level.length) }, worker));
    level = next;
  }
  return hits;
}
