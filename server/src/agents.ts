import fs from 'node:fs';
import path from 'node:path';
import type { AgentInfo, LifecycleAction } from '../../shared/protocol.ts';
import { DATA_DIR } from './repos.ts';

export interface AgentDef extends AgentInfo {
  cmd: string;
  args: string[];
  env?: Record<string, string>;
  /** How this agent invokes an OpenSpec workflow. */
  command: (action: LifecycleAction, args: string, repoAbs?: string) => string;
}

// OpenSpec 2.x installs shared skills in .agents/skills. ACP agents can invoke
// them by name; Codex uses its skill invocation syntax.
const SKILL: Record<LifecycleAction, string> = {
  propose: 'openspec-propose',
  explore: 'openspec-explore',
  update: 'openspec-update-change',
  apply: 'openspec-apply-change',
  sync: 'openspec-sync-specs',
  verify: 'openspec-verify-change',
  archive: 'openspec-archive-change',
};
const hasSharedSkill = (repoAbs: string, name: string) =>
  fs.existsSync(path.join(repoAbs, '.agents', 'skills', name, 'SKILL.md'));
const legacyCommand = (repoAbs: string, tool: string, action: LifecycleAction) =>
  tool === 'opencode'
    ? fs.existsSync(path.join(repoAbs, '.opencode', 'commands', `opsx-${action}.md`))
    : fs.existsSync(path.join(repoAbs, `.${tool}`, 'commands', 'opsx', `${action}.md`));
const slashFor = (tool: string) => (a: LifecycleAction, args: string, repoAbs?: string) => {
  if (repoAbs && !hasSharedSkill(repoAbs, SKILL[a]) && legacyCommand(repoAbs, tool, a))
    return `${tool === 'opencode' ? `/opsx-${a}` : `/opsx:${a}`} ${args}`.trim();
  return `/${SKILL[a]} ${args}`.trim();
};
const slash = slashFor('claude');
const skill = (a: LifecycleAction, args: string) => `$${SKILL[a]} ${args}`.trim();

const BUILTIN: AgentDef[] = [
  { id: 'codebuddy', label: 'CodeBuddy', openspecTool: 'codebuddy', cmd: 'codebuddy', args: ['--acp'], command: slashFor('codebuddy') },
  { id: 'claude', label: 'Claude Code', openspecTool: 'claude', cmd: 'npx', args: ['-y', '@agentclientprotocol/claude-agent-acp@0.100.0'], command: slash },
  { id: 'codex', label: 'Codex', openspecTool: 'codex', cmd: 'npx', args: ['-y', '@agentclientprotocol/codex-acp@2.5.0'], command: skill },
  // its model (e.g. opencode/big-pickle) is chosen in the agent panel; it arrives as a config option
  { id: 'opencode', label: 'opencode', openspecTool: 'opencode', cmd: 'opencode', args: ['acp'], command: slashFor('opencode') },
];

/**
 * Extra / overriding agents from ~/.openspec-studio/agents.json:
 * [{ "id": "gemini", "label": "Gemini", "cmd": "gemini", "args": ["--experimental-acp"],
 *    "openspecTool": "gemini", "style": "slash" | "skill" | "/custom:{action} {args}" }]
 */
const CUSTOM_FILE = path.join(DATA_DIR, 'agents.json');
let customCache: { mtimeMs: number; agents: AgentDef[] } | null = null;

/** Read agents.json again only when it changed (agents() runs on every request and socket message). */
function loadCustom(): AgentDef[] {
  let mtimeMs: number;
  try { mtimeMs = fs.statSync(CUSTOM_FILE).mtimeMs; } catch { customCache = null; return []; }
  if (customCache?.mtimeMs !== mtimeMs) customCache = { mtimeMs, agents: parseCustom(CUSTOM_FILE) };
  return customCache.agents;
}

function parseCustom(file: string): AgentDef[] {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (Array.isArray(raw) ? raw : []).filter((a) => a?.id && a?.cmd).map((a): AgentDef => {
      const style: string = a.style || 'slash';
      const command = style === 'slash' ? slash : style === 'skill' ? skill
        : (act: LifecycleAction, args: string) => style.replace('{action}', act).replace('{skill}', SKILL[act]).replace('{args}', args).trim();
      return { id: String(a.id), label: String(a.label || a.id), openspecTool: a.openspecTool ?? null, cmd: String(a.cmd), args: (a.args || []).map(String), env: a.env, command };
    });
  } catch (e) {
    console.warn('agents.json ignored:', (e as Error).message);
    return [];
  }
}

export function agents(): AgentDef[] {
  const map = new Map(BUILTIN.map((a) => [a.id, a]));
  for (const a of loadCustom()) map.set(a.id, a);
  return [...map.values()];
}

export const getAgent = (id: string) => agents().find((a) => a.id === id) ?? null;
export const DEFAULT_AGENT = process.env.DEFAULT_AGENT || 'codebuddy';
