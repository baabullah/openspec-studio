import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// isolated data dir; OPENSPEC_BIN must be set before importing the modules that read it
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-wf-data-'));
process.env.STUDIO_DATA = DATA;
const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-wf-repo-'));
const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-wf-bin-'));
const bin = path.join(binDir, 'openspec');
fs.writeFileSync(bin, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi
if [ "$1" = "schemas" ]; then
  echo '[{"name":"spec-driven","description":"Default","artifacts":["proposal","specs","design","tasks"],"source":"package"},{"name":"hybrid-sdlc-schema","description":"Hybrid","artifacts":["proposal","specs","design","tasks"],"source":"user"}]'
  exit 0
fi
echo "ok"
`, { mode: 0o755 });
process.env.OPENSPEC_BIN = bin;

const wf = await import('../src/workflows.ts');
const { STUDIO_DIR } = await import('../src/repos.ts');
const combined = await import('../src/openspec.ts');

const mk = (...p: string[]) => { const d = path.join(...p); fs.mkdirSync(d, { recursive: true }); return d; };

describe('user schema dir', () => {
  it('follows XDG_DATA_HOME on Linux and LOCALAPPDATA on Windows', () => {
    expect(wf.userSchemaDir({ XDG_DATA_HOME: '/xdg' }, 'linux')).toBe('/xdg/openspec/schemas');
    expect(wf.userSchemaDir({}, 'linux')).toBe(path.join(os.homedir(), '.local', 'share', 'openspec', 'schemas'));
    expect(wf.userSchemaDir({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'win32'))
      .toBe(path.join('C:\\Users\\me\\AppData\\Local', 'openspec', 'schemas'));
  });
});

describe('bundled schemas', () => {
  const names = wf.bundledSchemaNames();

  it('ships the two Studio schemas with every template they reference', () => {
    expect(names).toEqual(expect.arrayContaining(['general-sdlc-schema', 'hybrid-sdlc-schema']));
    for (const name of names) {
      const dir = path.join(STUDIO_DIR, 'schemas', name);
      const text = fs.readFileSync(path.join(dir, 'schema.yaml'), 'utf8');
      expect(text).toMatch(new RegExp(`^name: ${name}$`, 'm'));
      expect(text).toMatch(/^artifacts:$/m);
      expect(text).toMatch(/^apply:\n\s+requires:/m);
      for (const [, template] of text.matchAll(/^\s+template:\s*(\S+)$/gm)) {
        expect(fs.existsSync(path.join(dir, 'templates', template)), `${name}: ${template}`).toBe(true);
      }
    }
    expect(fs.readFileSync(path.join(STUDIO_DIR, 'schemas', 'hybrid-sdlc-schema', 'schema.yaml'), 'utf8'))
      .toMatch(/^x-studio-kind: handoff$/m);
    expect(fs.readFileSync(path.join(STUDIO_DIR, 'schemas', 'general-sdlc-schema', 'schema.yaml'), 'utf8'))
      .not.toMatch(/x-studio-kind/);
  });

  it('never declares an artifact requirement that does not exist', () => {
    for (const name of names) {
      const text = fs.readFileSync(path.join(STUDIO_DIR, 'schemas', name, 'schema.yaml'), 'utf8');
      const lines = text.split('\n');
      const ids = new Set(lines.map((l) => l.match(/^\s+- id:\s*(\S+)$/)?.[1]).filter((x): x is string => !!x));
      const required: string[] = [];
      let inRequires = false;
      for (const line of lines) {
        const bracket = line.match(/^\s+requires:\s*\[([^\]]*)\]/);
        if (bracket) { inRequires = false; required.push(...bracket[1].split(',').map((s) => s.trim()).filter(Boolean)); continue; }
        if (/^\s+requires:\s*$/.test(line)) { inRequires = true; continue; }
        const item = inRequires && line.match(/^\s+-\s+(\S+)\s*$/);
        if (item) required.push(item[1]);
        else if (inRequires && line.trim()) inRequires = false;
      }
      for (const id of required) expect(ids.has(id), `${name}: requires ${id}`).toBe(true);
      expect(ids.has('proposal')).toBe(true);
      expect(ids.has('tasks')).toBe(true);
    }
  });
});

describe('schema discovery and change metadata', () => {
  it('lists the CLI schemas and reads the x-studio kind from the project copy', async () => {
    mk(repo, 'openspec', 'schemas', 'hybrid-sdlc-schema');
    fs.writeFileSync(path.join(repo, 'openspec', 'schemas', 'hybrid-sdlc-schema', 'schema.yaml'), 'x-studio-kind: handoff\n');
    const list = await wf.listSchemas(repo);
    expect(list.map((s) => s.name)).toEqual(['spec-driven', 'hybrid-sdlc-schema']);
    expect(list.find((s) => s.name === 'hybrid-sdlc-schema')?.kind).toBe('handoff');
    expect(list.find((s) => s.name === 'spec-driven')?.kind).toBeNull();
    expect(await wf.schemaExists(repo, 'hybrid-sdlc-schema')).toBe(true);
    expect(await wf.schemaExists(repo, '../nope')).toBe(false);
  });

  it('names the schema in the propose prompt', () => {
    expect(wf.proposePrompt('add caching', 'hybrid-sdlc-schema'))
      .toContain('Use the "hybrid-sdlc-schema" workflow schema');
    expect(wf.proposePrompt('add caching', 'hybrid-sdlc-schema')).toContain('--schema hybrid-sdlc-schema');
    expect(wf.proposePrompt('add caching', null)).toBe('add caching');
  });

  it('switches a change schema only while it has no artifacts, keeping the other lines', () => {
    const r = mk(repo, 'openspec', 'changes', 'c1');
    const meta = path.join(r, '.openspec.yaml');
    fs.writeFileSync(meta, 'schema: spec-driven\ncreated: 2026-01-01\nx-owner: me\n');
    expect(wf.canRetarget(repo, 'c1')).toBe(true);
    expect(wf.setChangeSchema(repo, 'c1', 'general-sdlc-schema')).toEqual({ ok: true });
    expect(fs.readFileSync(meta, 'utf8')).toBe('schema: general-sdlc-schema\ncreated: 2026-01-01\nx-owner: me\n');
    fs.writeFileSync(path.join(r, 'proposal.md'), '# Proposal\n');
    expect(wf.canRetarget(repo, 'c1')).toBe(false);
    expect(wf.setChangeSchema(repo, 'c1', 'hybrid-sdlc-schema').ok).toBe(false);
  });

  it('adds a schema line when the metadata has none', () => {
    const r = mk(repo, 'openspec', 'changes', 'c2');
    fs.writeFileSync(path.join(r, '.openspec.yaml'), 'created: 2026-01-01\n');
    expect(wf.setChangeSchema(repo, 'c2', 'general-sdlc-schema')).toEqual({ ok: true });
    expect(fs.readFileSync(path.join(r, '.openspec.yaml'), 'utf8')).toBe('schema: general-sdlc-schema\ncreated: 2026-01-01\n');
  });

  it('reads the project default from config.yaml', () => {
    mk(repo, 'openspec');
    fs.writeFileSync(path.join(repo, 'openspec', 'config.yaml'), 'schema: general-sdlc-schema\ncontext: hi\n');
    expect(wf.projectSchema(repo)).toBe('general-sdlc-schema');
  });
});

describe('installing bundled schemas', () => {
  it('adds, then leaves identical copies alone, then refuses to overwrite local edits', async () => {
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-wf-user-'));
    const first = await wf.installSchemas({ target, validate: false });
    expect(first.installed.map((s) => s.status)).toEqual(['added', 'added']);
    const second = await wf.installSchemas({ target, validate: false });
    expect(second.installed.every((s) => s.status === 'unchanged')).toBe(true);

    const edited = path.join(target, 'general-sdlc-schema', 'templates', 'proposal.md');
    fs.appendFileSync(edited, '\n<!-- local edit -->\n');
    const third = await wf.installSchemas({ target, validate: false });
    expect(third.installed.find((s) => s.name === 'general-sdlc-schema')?.status).toBe('conflict');
    expect(fs.readFileSync(edited, 'utf8')).toContain('local edit');

    const forced = await wf.installSchemas({ target, validate: false, force: true });
    expect(forced.installed.find((s) => s.name === 'general-sdlc-schema')?.status).toBe('updated');
    expect(fs.readFileSync(edited, 'utf8')).not.toContain('local edit');
  });
});

describe('OpenSpec 2.x gate', () => {
  it('accepts 2.x and rejects 1.x', () => {
    expect(combined.supportedVersion('2.1.0')).toBe(true);
    expect(combined.supportedVersion('1.14.1')).toBe(false);
    expect(combined.supportedVersion(null)).toBe(true); // unknown: let the CLI report its own error
  });

  it('reads the version from the CLI', async () => {
    expect(await combined.cliVersion(repo)).toBe('2.1.0');
  });
});
