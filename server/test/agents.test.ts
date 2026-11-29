import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-agents-'));
process.env.STUDIO_DATA = DATA;
const { agents, getAgent } = await import('../src/agents.ts');
const file = path.join(DATA, 'agents.json');

describe('built-in agents', () => {
  it('opencode runs `opencode acp` and invokes OpenSpec 2 skills', () => {
    const oc = getAgent('opencode')!;
    expect(oc).toMatchObject({ cmd: 'opencode', args: ['acp'], openspecTool: 'opencode' });
    expect(oc.command('propose', 'add a greeting')).toBe('/openspec-propose add a greeting');
    expect(oc.command('apply', 'c1')).toBe('/openspec-apply-change c1');
    expect(oc.command('archive', 'c1')).toBe('/openspec-archive-change c1');
  });
  it('uses shared skills for slash agents and skill syntax for Codex', () => {
    expect(getAgent('claude')?.command('verify', 'c1')).toBe('/openspec-verify-change c1');
    expect(getAgent('codebuddy')?.command('update', 'c1')).toBe('/openspec-update-change c1');
    expect(getAgent('codex')?.command('sync', 'c1')).toBe('$openspec-sync-specs c1');
  });
  it('uses legacy commands when a repo has OpenSpec 1.x workflows', () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-legacy-'));
    for (const tool of ['claude', 'codebuddy']) {
      const dir = path.join(repo, `.${tool}`, 'commands', 'opsx');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'apply.md'), '#');
      expect(getAgent(tool)?.command('apply', 'c1', repo)).toBe('/opsx:apply c1');
    }
    const dir = path.join(repo, '.opencode', 'commands');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'opsx-apply.md'), '#');
    fs.mkdirSync(path.join(repo, '.opencode', 'skills', 'openspec-apply-change'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.opencode', 'skills', 'openspec-apply-change', 'SKILL.md'), '#');
    expect(getAgent('opencode')?.command('apply', 'c1', repo)).toBe('/opsx-apply c1');
    fs.mkdirSync(path.join(repo, '.agents', 'skills', 'openspec-apply-change'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.agents', 'skills', 'openspec-apply-change', 'SKILL.md'), '#');
    expect(getAgent('claude')?.command('apply', 'c1', repo)).toBe('/openspec-apply-change c1');
  });
});

describe('custom agents', () => {
  it('reads agents.json once and again only after it changes', () => {
    expect(getAgent('gemini')).toBeNull();
    fs.writeFileSync(file, JSON.stringify([{ id: 'gemini', cmd: 'gemini', style: '/x:{action} {args}' }]));
    const read = vi.spyOn(fs, 'readFileSync');
    expect(getAgent('gemini')?.command('apply', 'c1')).toBe('/x:apply c1');
    agents(); agents();
    expect(read).toHaveBeenCalledTimes(1);

    fs.writeFileSync(file, JSON.stringify([{ id: 'gemini', label: 'Gemini 2', cmd: 'gemini' }]));
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000)); // coarse mtime on some filesystems
    expect(getAgent('gemini')?.label).toBe('Gemini 2');
    expect(read).toHaveBeenCalledTimes(2);

    fs.rmSync(file);
    expect(getAgent('gemini')).toBeNull();
    read.mockRestore();
  });
});
