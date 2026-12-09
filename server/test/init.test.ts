import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-init-'));
const bin = path.join(repo, 'openspec');
const log = path.join(repo, 'args');
fs.writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$@" > "${log}"\n`, { mode: 0o755 });
process.env.OPENSPEC_BIN = bin;

const { init } = await import('../src/openspec.ts');

describe.skipIf(process.platform === 'win32')('openspec init (2.x only)', () => {
  it('always asks for project scope: Studio no longer probes the CLI', async () => {
    expect((await init(repo, 'claude')).ok).toBe(true);
    expect(fs.readFileSync(log, 'utf8').split('\n')).toEqual([
      'init', '--tools', 'claude', '--scope', 'project', '--no-animation', repo, '',
    ]);
  });
});
