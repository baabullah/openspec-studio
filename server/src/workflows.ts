// OpenSpec 2.x workflow schemas: discovery, installation and the per-change choice.
//
// A schema lives in `openspec/schemas/<name>/` (project), in the user schema dir
// (installed for every project on this machine), or inside the CLI package. Studio
// never keeps its own list: it asks the CLI, so a schema added tomorrow works here
// without a release. The bundled schemas are copied into the user dir so every
// project gets them, and each change records its schema in .openspec.yaml.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STUDIO_DIR } from './repos.ts';
import { run, runJson, openspecSignature, changeSchemaName } from './openspec.ts';

export interface WorkflowSchema {
  name: string;
  description: string;
  artifacts: string[];
  source: string; // project | user | package
  /** Studio-specific behaviour from `x-studio-kind` in schema.yaml (e.g. "handoff"). */
  kind: string | null;
}

interface SchemasJson { name?: unknown; description?: unknown; artifacts?: unknown; source?: unknown }

/** Where OpenSpec looks for user-level schemas (the second place, after the project). */
export function userSchemaDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(local, 'openspec', 'schemas');
  }
  return path.join(env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'openspec', 'schemas');
}

export const bundledSchemaNames = (): string[] => {
  try {
    return fs.readdirSync(path.join(STUDIO_DIR, 'schemas'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(STUDIO_DIR, 'schemas', e.name, 'schema.yaml')))
      .map((e) => e.name);
  } catch { return []; }
};

/** Are Studio's bundled schemas already in the machine-wide folder? */
export function bundledInstalled(target = userSchemaDir()): boolean {
  const names = bundledSchemaNames();
  return names.length > 0 && names.every((n) => fs.existsSync(schemaFile(target, n)));
}

const schemaFile = (dir: string, name: string) => path.join(dir, name, 'schema.yaml');

/** `x-studio-kind: handoff` in schema.yaml; unknown keys are ignored by OpenSpec. */
export function kindOfSchemaFile(file: string): string | null {
  try {
    const m = fs.readFileSync(file, 'utf8').match(/^x-studio-kind:\s*["']?([\w-]+)/m);
    return m ? m[1] : null;
  } catch { return null; }
}

/** Project copy first, then the user copy (package schemas ship without Studio metadata). */
export function schemaKind(repoAbs: string, name: string): string | null {
  for (const file of [schemaFile(path.join(repoAbs, 'openspec', 'schemas'), name), schemaFile(userSchemaDir(), name)]) {
    const kind = kindOfSchemaFile(file);
    if (kind) return kind;
  }
  return null;
}

export const isHandoff = (kind: string | null | undefined) => kind === 'handoff';

const schemaCache = new Map<string, { sig: string; list: WorkflowSchema[] }>();

/** Changes when a project schema is added or a schema is installed on this machine. */
const schemaSignature = (repoAbs: string) => {
  let stamp = 0;
  try { stamp = fs.statSync(userSchemaDir()).mtimeMs; } catch { /* no user dir yet */ }
  return `${openspecSignature(repoAbs)}|${stamp}`;
};

export async function listSchemas(repoAbs: string): Promise<WorkflowSchema[]> {
  const sig = schemaSignature(repoAbs);
  const hit = schemaCache.get(repoAbs);
  if (hit?.sig === sig) return hit.list;
  const raw = await runJson<SchemasJson[]>(['schemas'], repoAbs);
  if (!Array.isArray(raw)) return [];
  const list = raw
    .filter((s) => s && typeof s.name === 'string')
    .map((s) => ({
      name: String(s.name),
      description: typeof s.description === 'string' ? s.description : '',
      artifacts: Array.isArray(s.artifacts) ? s.artifacts.filter((a): a is string => typeof a === 'string') : [],
      source: typeof s.source === 'string' ? s.source : 'package',
      kind: schemaKind(repoAbs, String(s.name)),
    }));
  schemaCache.set(repoAbs, { sig, list });
  return list;
}

export async function schemaExists(repoAbs: string, name: string): Promise<boolean> {
  if (!/^[\w.-]+$/.test(name)) return false;
  return (await listSchemas(repoAbs)).some((s) => s.name === name);
}

// ---- installing the bundled schemas ------------------------------------------------

/** Every file under `dir` as `relative path -> contents`, for a cheap equality check. */
function readTree(dir: string): Map<string, string> | null {
  const out = new Map<string, string>();
  const walk = (d: string, rel: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else if (e.isFile()) out.set(r, fs.readFileSync(path.join(d, e.name), 'utf8'));
    }
  };
  try { walk(dir, ''); return out; } catch { return null; }
}

const sameTree = (a: Map<string, string>, b: Map<string, string>) =>
  a.size === b.size && [...a].every(([rel, text]) => b.get(rel) === text);

export interface InstalledSchema { name: string; status: 'added' | 'updated' | 'unchanged' | 'conflict' }
export interface InstallResult { target: string; installed: InstalledSchema[]; validation: { name: string; ok: boolean; output: string }[] }

/**
 * Copy Studio's bundled schemas into the user schema dir, where OpenSpec finds them
 * in every project. An edited copy already there is left alone unless `force`, so a
 * teammate's local changes are never silently overwritten.
 */
export async function installSchemas(opts: {
  target?: string; repoAbs?: string; force?: boolean; validate?: boolean;
} = {}): Promise<InstallResult> {
  const target = opts.target ?? userSchemaDir();
  fs.mkdirSync(target, { recursive: true });
  const installed: InstalledSchema[] = [];
  for (const name of bundledSchemaNames()) {
    const from = path.join(STUDIO_DIR, 'schemas', name);
    const to = path.join(target, name);
    const source = readTree(from);
    const existing = fs.existsSync(to) ? readTree(to) : null;
    if (!source) { installed.push({ name, status: 'conflict' }); continue; }
    if (!existing) {
      fs.cpSync(from, to, { recursive: true });
      installed.push({ name, status: 'added' });
    } else if (sameTree(source, existing)) {
      installed.push({ name, status: 'unchanged' });
    } else if (opts.force) {
      fs.rmSync(to, { recursive: true, force: true });
      fs.cpSync(from, to, { recursive: true });
      installed.push({ name, status: 'updated' });
    } else {
      installed.push({ name, status: 'conflict' });
    }
  }
  const validation: InstallResult['validation'] = [];
  if (opts.validate !== false && opts.repoAbs) {
    for (const s of installed) {
      if (s.status === 'conflict') continue;
      const r = await run(['schema', 'validate', s.name], opts.repoAbs, 30_000);
      validation.push({ name: s.name, ok: r.ok, output: r.out.trim() });
    }
  }
  return { target, installed, validation };
}

// ---- the change's schema -----------------------------------------------------------

export const changeMetaFile = (repoAbs: string, change: string) => path.join(repoAbs, 'openspec', 'changes', change, '.openspec.yaml');

/** The schema recorded in the change's .openspec.yaml, or null. */
export const changeSchema = (repoAbs: string, change: string): string | null => changeSchemaName(repoAbs, change);

/** The project default from openspec/config.yaml, read-only (this value is OpenSpec's). */
export function projectSchema(repoAbs: string): string | null {
  try {
    const m = fs.readFileSync(path.join(repoAbs, 'openspec', 'config.yaml'), 'utf8').match(/^schema:\s*["']?([^"'\s#]+)/m);
    return m ? m[1] : null;
  } catch { return null; }
}

/** A change may switch schema only while it holds nothing but its metadata. */
export function canRetarget(repoAbs: string, change: string): boolean {
  const dir = path.join(repoAbs, 'openspec', 'changes', change);
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).every((e) => e.name.startsWith('.') || e.name === 'README.md');
  } catch { return false; }
}

/**
 * Point a not-yet-written change at another schema by rewriting the `schema:` line,
 * keeping every other line (created, goal, x-* keys) as it was.
 */
export function setChangeSchema(repoAbs: string, change: string, schema: string): { ok: boolean; error?: string } {
  if (!/^[\w.-]+$/.test(schema)) return { ok: false, error: 'invalid schema name' };
  if (!canRetarget(repoAbs, change)) return { ok: false, error: 'this change already has artifacts' };
  const file = changeMetaFile(repoAbs, change);
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return { ok: false, error: 'change metadata not found' }; }
  const lines = text.split('\n');
  const i = lines.findIndex((l) => /^schema:\s*/.test(l));
  if (i >= 0) lines[i] = `schema: ${schema}`;
  else lines.unshift(`schema: ${schema}`);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, lines.join('\n'));
  fs.renameSync(tmp, file);
  return { ok: true };
}

/**
 * The propose prompt asks for a schema by name, which the openspec-propose skill
 * handles explicitly (`openspec new change <name> --schema <name>`).
 */
export function proposePrompt(text: string, schema: string | null): string {
  if (!schema) return text;
  return `${text}\n\nUse the "${schema}" workflow schema for this change: run \`openspec new change <name> --schema ${schema}\` (or pass --schema ${schema} when the change is created).`;
}
