import type { AgentInfo, ArchivedChange, BrowseResult, ChangeSummary, OptionalWorkflow, SchemasInstall, SpecSummary, LifecycleAction, ReviewComment, ReviewRound, Anchor, CommentKind, GitInfo, TaskSync, UpdateInfo, WorkflowSchema, Workspace } from '../../../shared/protocol.ts';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as any).error || `${r.status} ${r.statusText}`);
  return data as T;
}
const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

export const api = {
  config: () => req<{ platform: string; defaultAgent: string; agents: AgentInfo[] }>('GET', '/api/config'),
  update: () => req<UpdateInfo>('GET', '/api/update'),
  git: (repo: string, scope: { change?: string; archived?: string } = {}) =>
    req<GitInfo>('GET', `/api/git?${q({ repo, ...(scope.change ? { change: scope.change } : {}), ...(scope.archived ? { archived: scope.archived } : {}) })}`),
  gitBranch: (repo: string, change: string) => req<GitInfo>('POST', '/api/git/branch', { repo, change }),
  gitCommit: (b: { repo: string; change?: string; archived?: string; files: string[]; message: string }) =>
    req<{ commit: string; files: number }>('POST', '/api/git/commit', b),
  repos: (refresh = false) => req<Workspace>('GET', `/api/repos${refresh ? '?refresh=1' : ''}`),
  addRoot: (path: string) => req<Workspace>('POST', '/api/roots', { path }),
  removeRoot: (path: string) => req<Workspace>('DELETE', '/api/roots', { path }),
  browse: (path?: string | null) => req<BrowseResult>('GET', `/api/browse${path ? `?${q({ path })}` : ''}`),
  init: (repo: string, agent: string) => req<{ ok: boolean; output: string }>('POST', '/api/init', { repo, agent }),
  changes: (repo: string) => req<{
    active: ChangeSummary[]; archived: string[]; specs: SpecSummary[]; workflows: OptionalWorkflow[];
    reviewInRepo: boolean; schemas: WorkflowSchema[]; projectSchema: string | null; openspecVersion: string | null;
    bundledInstalled: boolean;
  }>('GET', `/api/changes?${q({ repo })}`),
  archived: (repo: string, name: string) => req<ArchivedChange>('GET', `/api/archived?${q({ repo, name })}`),
  settings: (repo: string, reviewInRepo: boolean) => req<{ reviewInRepo: boolean }>('POST', '/api/settings', { repo, reviewInRepo }),
  file: (repo: string, path: string) => req<{ content: string }>('GET', `/api/file?${q({ repo, path })}`),
  action: (repo: string, action: LifecycleAction, change?: string, text?: string, schema?: string) =>
    req<{ ok: true }>('POST', '/api/action', { repo, action, change, text, ...(schema ? { schema } : {}) }),
  installSchemas: (repo: string, force = false) => req<SchemasInstall>('POST', '/api/workflows/install', { repo, force }),
  changeSchema: (repo: string, change: string, schema: string) => req<{ ok: true; schema: string }>('POST', '/api/changes/schema', { repo, change, schema }),
  syncTasks: (repo: string, change: string) => req<TaskSync>('POST', '/api/changes/sync', { repo, change }),
  review: (repo: string, change: string) => req<{ comments: ReviewComment[]; rounds: ReviewRound[] }>('GET', `/api/review?${q({ repo, change })}`),
  addComment: (c: { repo: string; change: string; file: string | null; anchor: Anchor | null; kind: CommentKind; body: string }) =>
    req<ReviewComment>('POST', '/api/comments', c),
  patchComment: (id: string, patch: Partial<Pick<ReviewComment, 'body' | 'kind' | 'status'>>) => req<ReviewComment>('PATCH', `/api/comments/${id}`, patch),
  deleteComment: (id: string) => req<{ ok: true }>('DELETE', `/api/comments/${id}`),
  sendReview: (repo: string, change: string) => req<ReviewRound>('POST', '/api/review/send', { repo, change }),
  closeRound: (repo: string, change: string) => req<{ ok: true }>('POST', '/api/review/close', { repo, change }),
};
