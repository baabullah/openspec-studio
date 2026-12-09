import { useEffect, useMemo, useState } from 'react';
import {
  Archive, Check, ChevronDown, ChevronRight, Compass, Download, FolderGit2, GitBranch, GitMerge, Layers, MessageSquare, MoreHorizontal, Pencil, Play,
  Plus, RefreshCw, Search, Sparkles, Eye, FolderPlus, X, BookOpen, ShieldAlert, ShieldCheck,
} from 'lucide-react';
import type { ChangeStage, ChangeSummary, RepoInfo } from '../../../shared/protocol.ts';
import { loadRepos, openAddFolder, openArchived, openChange, openSpec, setReviewInRepo, removeRoot, runAction, selectRepo, useStore, defaultSchema, installWorkflowSchemas, setDefaultSchema } from '../store.ts';
import { issueCounts } from '../review/ValidationPanel.tsx';
import { Badge, Button, Chip, cx, Dialog, IconButton, Menu, MenuItem, timeAgo, useDismiss } from '../lib/ui.tsx';

const STAGES: { id: ChangeStage; label: string; hint: string }[] = [
  { id: 'draft', label: 'Drafting', hint: 'Planning artifacts in progress' },
  { id: 'review', label: 'In review', hint: 'Read and comment' },
  { id: 'ready', label: 'Ready to build', hint: 'Reviewed, not implemented' },
  { id: 'applying', label: 'Building', hint: 'Tasks in progress' },
  { id: 'done', label: 'Done', hint: 'Sync specs and archive' },
];

/** Keep the end of a long path, which is the part that tells folders apart. */
const shortPath = (p: string, max = 46) => (p.length > max ? `…${p.slice(-(max - 1))}` : p);

function RepoPicker() {
  const { repos, repo, roots, reposLoaded, reviewInRepo, git } = useStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useDismiss<HTMLDivElement>(open, () => setOpen(false));
  const match = (r: RepoInfo) => `${r.name} ${r.rel}`.toLowerCase().includes(q.toLowerCase());
  const cur = repos.find((r) => r.id === repo);
  const pick = (id: string) => { selectRepo(id); setOpen(false); setQ(''); };
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2 text-left shadow-sm hover:border-line-strong">
        <FolderGit2 size={17} className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] text-muted">Repository</span>
          <span className="block truncate text-[13.5px] font-semibold" title={cur?.id}>{cur?.name ?? 'Choose a repo'}</span>
          {cur && git?.repo && (
            <span className={cx('flex min-w-0 items-center gap-1 font-mono text-[11px]', git.onBase || !git.branch ? 'text-warn' : 'text-muted')}
              title={!git.branch ? 'HEAD is detached: commits will not be on any branch'
                : git.onBase ? `On ${git.branch}, the main branch: changes and builds land on it directly. Work on a branch per change.`
                : `Current branch: ${git.branch}`}>
              <GitBranch size={11} className="shrink-0" /> <span className="min-w-0 truncate">{git.branch ?? 'detached HEAD'}</span>
            </span>
          )}
        </span>
        <ChevronDown size={15} className="text-muted" />
      </button>
      {open && (
        <div className="absolute inset-x-0 z-40 mt-1 w-[min(420px,calc(100vw-24px))] rounded-xl border border-line bg-surface shadow-pop">
          <div className="flex items-center gap-2 border-b border-line px-2.5 py-2">
            <Search size={14} className="text-muted" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" className="flex-1 bg-transparent text-[13px] outline-none" />
            <IconButton title="Rescan folders" onClick={() => loadRepos(true)}><RefreshCw size={13} /></IconButton>
          </div>
          <div className="max-h-[60vh] overflow-y-auto p-1">
            {reposLoaded && !roots.length && (
              <div className="px-3 py-5 text-center text-[12.5px] text-muted">No folders yet. Add the folder that holds your repos.</div>
            )}
            {roots.map((root) => {
              const list = repos.filter((r) => r.root === root.path && match(r));
              return (
                <div key={root.path} className="mb-1">
                  <div className="group flex items-center gap-1.5 px-2.5 pb-0.5 pt-2 text-[11px] text-muted">
                    <span className="min-w-0 flex-1 truncate font-mono" title={root.path}>{shortPath(root.path)}</span>
                    {root.truncated && <span className="text-warn" title="Scanning stopped early: this folder is very large. Add a more specific folder.">partial</span>}
                    {root.fromEnv ? <span title="Set by the REPOS_ROOT environment variable"><Badge>REPOS_ROOT</Badge></span> : (
                      <button title="Remove this folder from Studio (nothing is deleted on disk)" onClick={() => removeRoot(root.path)}
                        className="rounded p-0.5 opacity-0 hover:bg-surface-2 hover:text-bad group-hover:opacity-100 focus:opacity-100"><X size={12} /></button>
                    )}
                  </div>
                  {list.map((r) => (
                    <button key={r.id} onClick={() => pick(r.id)} title={r.id}
                      className={cx('flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-surface-2', r.id === repo && 'bg-accent-soft')}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{r.name}</span>
                        {r.rel.includes('/') && <span className="block truncate text-[11px] text-muted">{r.rel}</span>}
                      </span>
                      {r.session && <span className="h-2 w-2 rounded-full bg-ok" title="agent connected" />}
                      {r.openspec ? <Badge tone="accent">OpenSpec</Badge> : <span className="text-[11px] text-muted">not set up</span>}
                    </button>
                  ))}
                  {!list.length && <div className="px-2.5 py-1.5 text-[12px] text-muted">{q ? 'No match' : 'No repos found in this folder'}</div>}
                </div>
              );
            })}
          </div>
          <div className="border-t border-line p-1">
            <button onClick={() => { setOpen(false); openAddFolder(); }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-accent hover:bg-surface-2">
              <FolderPlus size={14} /> Add folder…
            </button>
            {repo && cur && (
              <label className="flex cursor-pointer items-start gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] hover:bg-surface-2"
                title="Write each change's comments and review rounds to openspec/changes/<change>/.studio-review.json, so they can be committed with the branch and stay with the change when it is archived">
                <input type="checkbox" className="mt-0.5" checked={reviewInRepo} onChange={(e) => setReviewInRepo(e.target.checked)} />
                <span>Keep review history in <b className="font-medium">{cur.name}</b><span className="block text-[11px] text-muted">as .studio-review.json in each change folder</span></span>
              </label>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const ART_LABEL: Record<string, string> = { proposal: 'Proposal', specs: 'Specs', design: 'Design', tasks: 'Tasks' };

/** Planning artifacts as labeled chips, so they don't read as a progress bar. */
function ArtifactChips({ c }: { c: ChangeSummary }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {c.artifacts.map((a) => {
        const done = a.status === 'done';
        return (
          <span key={a.id} title={`${ART_LABEL[a.id] ?? a.id}: ${done ? 'written' : a.status === 'ready' ? 'not written yet' : 'blocked'}`}
            className={cx('inline-flex items-center gap-0.5 rounded-md px-1.5 py-px text-[10.5px] font-medium',
              done ? 'bg-ok-soft text-ok' : 'bg-surface-2 text-muted')}>
            {done ? <Check size={10} strokeWidth={3} /> : <span className="h-1.5 w-1.5 rounded-full border border-current" />}
            {ART_LABEL[a.id] ?? a.id}
          </span>
        );
      })}
    </div>
  );
}

function primaryAction(c: ChangeSummary): { label: string; icon: typeof Play; run: () => void } {
  switch (c.stage) {
    case 'draft': return { label: 'Continue', icon: Pencil, run: () => runAction('update', c.name, 'Continue creating the missing planning artifacts.') };
    case 'review': return { label: 'Review', icon: Eye, run: () => openChange(c.name) };
    // a handoff schema has the agent write TODO hints instead of code
    case 'ready': return c.handoff
      ? { label: 'Write hints', icon: Sparkles, run: () => runAction('apply', c.name) }
      : { label: 'Build it', icon: Play, run: () => runAction('apply', c.name) };
    case 'applying': return c.handoff
      ? { label: 'More hints', icon: Sparkles, run: () => runAction('apply', c.name) }
      : { label: 'Continue', icon: Play, run: () => runAction('apply', c.name) };
    case 'done': return { label: 'Archive', icon: Archive, run: () => confirmArchive(c.name) };
  }
}

/** A small mark when `openspec validate` found problems in the change. */
function ValidationMark({ c }: { c: ChangeSummary }) {
  const { errors, warnings } = issueCounts(c);
  if (!errors && !warnings) return null;
  return (
    <span className={cx('flex items-center gap-0.5', errors ? 'text-bad' : 'text-warn')}
      title={`openspec validate: ${errors} error(s), ${warnings} warning(s). Open the change to see them.`}>
      <ShieldAlert size={11} /> {errors || warnings}
    </span>
  );
}

let confirmArchive: (name: string) => void = () => {};

function ChangeCard({ c }: { c: ChangeSummary }) {
  const active = useStore((s) => s.change === c.name);
  const busy = useStore((s) => s.session?.status === 'busy');
  const hasVerify = useStore((s) => s.workflows.includes('verify'));
  const p = primaryAction(c);
  const pct = c.totalTasks ? Math.round((c.completedTasks / c.totalTasks) * 100) : 0;
  return (
    <div onClick={() => openChange(c.name)}
      className={cx('group cursor-pointer rounded-xl border bg-surface p-2.5 transition hover:shadow-sm', active ? 'border-accent ring-2 ring-accent/15' : 'border-line hover:border-line-strong')}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold" title={c.name}>{c.name}</div>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted">
            <span>{timeAgo(c.lastModified)}</span>
            {c.openComments > 0 && <span className="flex items-center gap-0.5 text-warn"><MessageSquare size={11} /> {c.openComments}</span>}
            <ValidationMark c={c} />
          </div>
        </div>
        <div onClick={(e) => e.stopPropagation()}>
          <Menu align="right" trigger={(t) => <IconButton title="More actions" onClick={t} className="opacity-60 group-hover:opacity-100"><MoreHorizontal size={15} /></IconButton>}>
            {(close) => <>
              <MenuItem icon={<Eye />} onClick={() => { openChange(c.name); close(); }}>Open for review</MenuItem>
              <MenuItem icon={<Compass />} disabled={busy} onClick={() => { runAction('explore', undefined, `the change "${c.name}"`); close(); }}>Explore with agent</MenuItem>
              <MenuItem icon={<Sparkles />} disabled={busy} onClick={() => { runAction('update', c.name); close(); }}>Check coherence</MenuItem>
              <MenuItem icon={<Play />} disabled={busy} onClick={() => { runAction('apply', c.name); close(); }}>{c.handoff ? 'Write hints' : 'Build (apply)'}</MenuItem>
              <MenuItem icon={<ShieldCheck />} disabled={busy || !hasVerify} hint={hasVerify ? undefined : 'not installed'}
                onClick={() => { runAction('verify', c.name); close(); }}>Verify implementation</MenuItem>
              <MenuItem icon={<GitMerge />} disabled={busy} onClick={() => { runAction('sync', c.name); close(); }}>Sync specs</MenuItem>
              <MenuItem icon={<Archive />} danger disabled={busy} onClick={() => { confirmArchive(c.name); close(); }}>Archive…</MenuItem>
            </>}
          </Menu>
        </div>
      </div>
      <div className="mt-2"><ArtifactChips c={c} /></div>
      {c.handoff && (
        <div className="mt-1 text-[11px] text-warn" title="This change uses a handoff schema: apply writes TODO markers in the code; you implement them and flip open to done">
          Handoff · agent leaves TODO hints, you write the code
        </div>
      )}
      {c.totalTasks > 0 && (
        <div className="mt-2 flex items-center gap-2" title="Implementation tasks done (tasks.md checkboxes)">
          <span className="text-[10.5px] font-medium text-muted">Build</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} /></div>
          <span className="text-[10.5px] tabular-nums text-muted">{c.completedTasks}/{c.totalTasks} tasks</span>
        </div>
      )}
      {(c.stage === 'ready' || c.stage === 'applying') && c.nextTask && (
        <div className="mt-1 truncate text-[11px] text-muted" title={`Next task in tasks.md: ${c.nextTask}`}>Next: {c.nextTask}</div>
      )}
      <div className="mt-2" onClick={(e) => e.stopPropagation()}>
        <div className="flex gap-1.5">
          {c.stage === 'done' && hasVerify && (
            <Button size="sm" className="flex-1" disabled={busy} onClick={() => runAction('verify', c.name)}
              title="Ask the agent to check the code against the specs, tasks and design before archiving"><ShieldCheck size={13} /> Verify</Button>
          )}
          <Button size="sm" variant={c.stage === 'review' ? 'secondary' : 'primary'} className="flex-1" disabled={busy && c.stage !== 'review'} onClick={p.run}>
            <p.icon size={13} /> {p.label}
          </Button>
        </div>
      </div>
    </div>
  );
}

const IDEAS = ['Add a feature: ', 'Fix a bug: ', 'Refactor ', 'Improve performance of ', 'Add tests for '];

function NewChangeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const git = useStore((s) => s.git);
  const schemas = useStore((s) => s.schemas);
  const bundledInstalled = useStore((s) => s.bundledInstalled);
  const [text, setText] = useState('');
  const [explore, setExplore] = useState(false);
  const [schema, setSchema] = useState<string | null>(null);
  // each time the dialog opens, start from the repo's default
  useEffect(() => { if (open) setSchema(defaultSchema()); }, [open]);
  const chosen = schemas.find((s) => s.name === schema) ?? null;
  const pick = (name: string) => { setSchema(name); setDefaultSchema(name); };
  const go = () => {
    if (!text.trim() && !explore) return;
    runAction(explore ? 'explore' : 'propose', undefined, text.trim(), explore ? undefined : schema ?? undefined);
    setText(''); onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} title="New change"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!text.trim() && !explore} onClick={go}>{explore ? <><Compass size={14} /> Explore</> : <><Sparkles size={14} /> Propose</>}</Button>
      </>}>
      <div className="mb-2 flex gap-1.5">
        <Chip active={!explore} onClick={() => setExplore(false)}>Propose: agent drafts the change's artifacts in one pass</Chip>
        <Chip active={explore} onClick={() => setExplore(true)}>Explore first: think it through together</Chip>
      </div>
      {!explore && (
        <div className="mb-2 rounded-lg border border-line bg-bg px-2.5 py-2">
          <div className="flex items-center gap-2">
            <Layers size={13} className="shrink-0 text-muted" />
            <label className="text-[11px] font-medium uppercase tracking-wide text-muted" htmlFor="new-change-schema">Workflow schema</label>
            <select id="new-change-schema" value={schema ?? ''} onChange={(e) => pick(e.target.value)}
              className="ml-auto h-7 min-w-0 max-w-[60%] rounded-md border border-line bg-surface px-1.5 text-[12px] outline-none hover:border-line-strong">
              {schemas.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
            </select>
            <button type="button" title="Install Studio's bundled schemas on this machine"
              onClick={() => installWorkflowSchemas()} className="shrink-0 rounded p-0.5 text-muted hover:bg-surface-2 hover:text-fg">
              <RefreshCw size={12} />
            </button>
          </div>
          {chosen && (
            <p className="mt-1 text-[11.5px] text-muted">
              {chosen.description}
              {chosen.artifacts.length > 0 && <span className="text-fg-2"> · {chosen.artifacts.join(' → ')}</span>}
              {chosen.kind === 'handoff' && <span className="text-warn"> · the agent leaves TODO hints; you write the code</span>}
            </p>
          )}
          {!bundledInstalled && (
            <button type="button" onClick={() => installWorkflowSchemas()}
              className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-md border border-accent/40 bg-accent-soft px-2 py-1 text-[12px] font-medium text-accent hover:bg-accent/15">
              <Download size={12} /> Install Studio schemas (general + hybrid)
            </button>
          )}
          {schemas.length === 0 && <p className="mt-1 text-[11.5px] text-warn">No workflow schema found. Install Studio's schemas with the button above.</p>}
        </div>
      )}
      <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={3}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go(); }}
        placeholder={explore ? 'What do you want to explore? (optional)' : 'What should change? One sentence is enough.'}
        className="w-full resize-none rounded-xl border border-line bg-bg px-3 py-2 text-[13.5px] outline-none focus:border-accent" />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {IDEAS.map((i) => <Chip key={i} onClick={() => setText((t) => (t ? t : i))}>{i.trim()}</Chip>)}
      </div>
      {git?.onBase && (
        <p className="mt-3 flex items-start gap-1.5 text-[12px] text-muted">
          <GitBranch size={13} className="mt-px shrink-0 text-warn" />
          <span>You are on <b className="font-mono font-medium text-fg-2">{git.branch}</b>. Once the agent has named the change, open it and use <b className="font-medium text-fg-2">Create branch</b> to move it onto its own branch.</span>
        </p>
      )}
    </Dialog>
  );
}

function ArchiveDialog({ name, onClose }: { name: string | null; onClose: () => void }) {
  const hasVerify = useStore((s) => s.workflows.includes('verify'));
  return (
    <Dialog open={!!name} onClose={onClose} title="Archive change"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={() => { runAction('archive', name!); onClose(); }}><Archive size={14} /> Archive</Button>
      </>}>
      <p className="text-[13.5px] text-fg-2">
        The agent checks that <b className="text-fg">{name}</b> is complete, merges its delta specs into the main specs, and moves it to
        <code className="mx-1 rounded bg-surface-2 px-1 font-mono text-xs">openspec/changes/archive/</code>.
      </p>
      <p className="mt-2 text-[12.5px] text-muted">
        {hasVerify
          ? 'Tip: run Verify first, so the agent checks the code against the specs and tasks before the change is archived.'
          : <>Tip: OpenSpec's optional <b>verify</b> workflow checks the code against the specs before archiving. Enable it with <code className="rounded bg-surface-2 px-1 font-mono text-xs">openspec config profile</code>, then run <code className="rounded bg-surface-2 px-1 font-mono text-xs">openspec update</code> in the repo.</>}
      </p>
    </Dialog>
  );
}

export function RepoRail() {
  const { changes, archived, specs, browse, repo, repos, changesLoaded, openspecVersion } = useStore();
  const [newOpen, setNewOpen] = useState(false);
  const [archiveName, setArchiveName] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showSpecs, setShowSpecs] = useState(false);
  confirmArchive = setArchiveName;
  const [filter, setFilter] = useState('');
  // newest first within a stage; the filter matches the change name
  const grouped = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const shown = changes.filter((c) => !q || c.name.toLowerCase().includes(q))
      .sort((a, b) => b.lastModified.localeCompare(a.lastModified));
    return STAGES.map((s) => ({ ...s, items: shown.filter((c) => c.stage === s.id) })).filter((g) => g.items.length);
  }, [changes, filter]);
  const hasOpenSpec = repos.find((r) => r.id === repo)?.openspec;

  return (
    <nav className="flex h-full min-h-0 flex-col border-r border-line bg-bg">
      <div className="flex items-center gap-2 px-4 pb-2 pt-3.5">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-fg"><Check size={14} strokeWidth={3} /></div>
        <span className="text-[14px] font-bold tracking-tight">OpenSpec Studio</span>
      </div>
      <div className="px-3 pb-3"><RepoPicker /></div>

      {repo && hasOpenSpec && (
        <>
          {openspecVersion && Number(openspecVersion.split('.')[0]) < 2 && (
            <div className="mx-3 mb-2 rounded-lg border border-bad/30 bg-bad-soft px-2.5 py-1.5 text-[11.5px] text-bad">
              OpenSpec {openspecVersion} · 2.x required. Run <code className="font-mono">npm i -g @fission-ai/openspec@latest</code>.
            </div>
          )}
          <div className="px-3 pb-2">
            <Button variant="primary" size="lg" className="w-full" onClick={() => setNewOpen(true)}><Plus size={16} /> New change</Button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-14 pt-1">
            {!changesLoaded && [0, 1].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl border border-line bg-surface" />)}
            {changesLoaded && !changes.length && <div className="px-2 py-6 text-center text-xs text-muted">No active changes yet.</div>}
            {changes.length >= 4 && (
              <div className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1">
                <Search size={13} className="text-muted" />
                <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter changes…" aria-label="Filter changes"
                  className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none" />
                {filter && <button type="button" onClick={() => setFilter('')} title="Clear filter" className="text-muted hover:text-fg"><X size={12} /></button>}
              </div>
            )}
            {changes.length > 0 && !grouped.length && <div className="px-2 py-3 text-center text-xs text-muted">No change matches "{filter}".</div>}
            {grouped.map((g) => (
              <section key={g.id}>
                <div className="mb-1.5 flex items-baseline gap-2 px-1">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-fg-2">{g.label}</h3>
                  <span className="text-[11px] text-muted">{g.items.length}</span>
                </div>
                <div className="space-y-2">{g.items.map((c) => <ChangeCard key={c.name} c={c} />)}</div>
              </section>
            ))}
            {specs.length > 0 && (
              <section>
                <button type="button" onClick={() => setShowSpecs(!showSpecs)} className="flex items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-fg-2"
                  title="The main specs: what the system does today (openspec/specs)">
                  {showSpecs ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Specs <span className="font-normal">{specs.length}</span>
                </button>
                {showSpecs && (
                  <ul className="mt-1.5 space-y-0.5">
                    {specs.map((s) => (
                      <li key={s.name}>
                        <button type="button" onClick={() => openSpec(s.name)} title={`openspec/${s.file}`}
                          className={cx('flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] hover:bg-surface-2',
                            browse?.kind === 'spec' && browse.name === s.name ? 'bg-accent-soft text-accent' : 'text-fg-2')}>
                          <BookOpen size={13} className="shrink-0 opacity-70" />
                          <span className="min-w-0 flex-1 truncate font-mono">{s.name}</span>
                          <span className="text-[10.5px] tabular-nums text-muted">{s.requirements} req</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            {archived.length > 0 && (
              <section>
                <button onClick={() => setShowArchived(!showArchived)} className="flex items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-fg-2">
                  {showArchived ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Archived <span className="font-normal">{archived.length}</span>
                </button>
                {showArchived && (
                  <ul className="mt-1.5 space-y-0.5">
                    {archived.map((a) => (
                      <li key={a}>
                        <button type="button" onClick={() => openArchived(a)} title={`openspec/changes/archive/${a}`}
                          className={cx('w-full truncate rounded-lg px-2 py-1 text-left font-mono text-[11.5px] hover:bg-surface-2',
                            browse?.kind === 'archived' && browse.name === a ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg-2')}>
                          {a}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        </>
      )}
      <NewChangeDialog open={newOpen} onClose={() => setNewOpen(false)} />
      <ArchiveDialog name={archiveName} onClose={() => setArchiveName(null)} />
    </nav>
  );
}
