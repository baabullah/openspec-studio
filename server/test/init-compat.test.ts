import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-init-compat-'));
const bin = path.join(repo, 'openspec');
const log = path.join(repo, 'args');
fs.writeFileSync(bin, `#!/bin/sh
if [ "$1" = init ] && [ "$2" = --help ]; then
  if [ -f "${path.join(repo, 'modern')}" ]; then echo 'Options: --scope <scope>'; else echo 'Options: --tools <tools>'; fi
else
  printf '%s\\n' "$@" > "${log}"
fi
`, { mode: 0o755 });
process.env.OPENSPEC_BIN = bin;
const { init } = await import('../src/openspec.ts');

describe.skipIf(process.platform === 'win32')('OpenSpec init compatibility', () => {
  it('omits --scope for an older CLI and uses project scope when supported', async () => {
    expect((await init(repo, 'claude')).ok).toBe(true);
    expect(fs.readFileSync(log, 'utf8')).not.toContain('--scope');
    fs.writeFileSync(path.join(repo, 'modern'), '');
    expect((await init(repo, 'claude')).ok).toBe(true);
    expect(fs.readFileSync(log, 'utf8')).toContain('--scope\nproject\n');
  });
});
