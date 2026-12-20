import api, { route } from '@forge/api';
import type { EvidenceState } from './verdict';

/** Thin REST helpers. All calls run as the invoking user, so Atlassian permissions apply. */

export interface PageContent {
  id: string;
  title: string;
  version: number;
  storage: string;
  authorId?: string;
  spaceId?: string;
}

export async function getPage(pageId: string): Promise<PageContent> {
  if (!/^\d+$/.test(pageId)) throw new Error(`Invalid Confluence page id: ${pageId}`);
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
  if (!res.ok) throw new Error(`Could not read page ${pageId} (HTTP ${res.status})`);
  const p: any = await res.json();
  return {
    id: String(p.id),
    title: p.title,
    version: p.version?.number ?? 0,
    storage: p.body?.storage?.value ?? '',
    authorId: p.authorId,
    spaceId: p.spaceId,
  };
}

/**
 * Which of these Confluence pages can the invoking user see? The ledger lives in app storage and is
 * shared site-wide, so anything read from it must be filtered through the user's own permissions.
 */
export async function visiblePageIds(ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids.filter((id) => /^\d+$/.test(id)))];
  const visible = new Set<string>();
  for (let i = 0; i < unique.length; i += 250) {
    const params = new URLSearchParams();
    for (const id of unique.slice(i, i + 250)) params.append('id', id);
    params.append('limit', '250');
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages?${params}`);
    if (!res.ok) throw new Error(`Could not check page permissions (HTTP ${res.status})`);
    const data: any = await res.json();
    for (const p of data.results ?? []) visible.add(String(p.id));
  }
  return visible;
}

/** Throw unless the invoking user can read the page (used before any ledger write). */
export async function assertCanViewPage(pageId: string): Promise<void> {
  await getPage(pageId);
}

const JIRA_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
export const isJiraKey = (ref: string) => JIRA_KEY.test(ref);

export async function getEvidenceState(kind: 'jira' | 'confluence', ref: string): Promise<EvidenceState> {
  if (kind === 'jira') {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${ref}?fields=summary,status,resolutiondate,updated,assignee`);
    if (res.status === 404 || res.status === 403) return { exists: false, done: false };
    if (!res.ok) throw new Error(`Jira ${ref}: HTTP ${res.status}`);
    const i: any = await res.json();
    return {
      exists: true,
      done: i.fields?.status?.statusCategory?.key === 'done',
      status: i.fields?.status?.name,
      producedAt: i.fields?.resolutiondate ?? undefined,
      title: i.fields?.summary,
      url: `/browse/${ref}`,
    };
  }
  let res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${ref}`);
  // Drafts are only returned with get-draft=true; a draft counts as evidence that is not done yet.
  if (res.status === 404) res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${ref}?get-draft=true`);
  if (res.status === 404 || res.status === 403) return { exists: false, done: false };
  if (!res.ok) throw new Error(`Confluence ${ref}: HTTP ${res.status}`);
  const p: any = await res.json();
  return {
    exists: true,
    done: p.status === 'current',
    status: p.status,
    producedAt: p.version?.createdAt,
    title: p.title,
    url: p._links?.webui ? `/wiki${p._links.webui}` : undefined,
  };
}

export async function getJiraUser(accountId: string): Promise<{ accountId: string; displayName: string } | null> {
  const res = await api.asUser().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
  if (!res.ok) return null;
  const u: any = await res.json();
  return { accountId: u.accountId, displayName: u.displayName };
}

export async function searchJira(jql: string, max = 5): Promise<Array<{ key: string; summary: string; assigneeId?: string; assignee?: string }>> {
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, maxResults: max, fields: ['summary', 'assignee'] }),
  });
  if (!res.ok) return [];
  const data: any = await res.json();
  return (data.issues ?? []).map((i: any) => ({
    key: i.key,
    summary: i.fields?.summary,
    assigneeId: i.fields?.assignee?.accountId,
    assignee: i.fields?.assignee?.displayName,
  }));
}

// ---- helpers used by the sample-workspace seeder -------------------------------------

async function ok<T>(res: { ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<any> }, what: string): Promise<T> {
  if (!res.ok) throw new Error(`${what} failed (HTTP ${res.status}): ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export async function firstJiraProject(): Promise<{ key: string; name: string } | null> {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=50&orderBy=key`);
  const data = await ok<any>(res, 'List Jira projects');
  const p = pickHome(data.values ?? [], (x: any) => `${x.name} ${x.key}`, (x: any) => x.projectTypeKey === 'service_desk');
  return p ? { key: p.key, name: p.name } : null;
}

export async function taskIssueType(projectKey: string): Promise<string> {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
  const data = await ok<any>(res, 'List issue types');
  const types: any[] = (data.issueTypes ?? data.values ?? []).filter((t: any) => !t.subtask);
  const task = types.find((t) => /^task$/i.test(t.name)) ?? types.find((t) => !/epic/i.test(t.name)) ?? types[0];
  if (!task) throw new Error(`No usable issue type in project ${projectKey}`);
  return task.name;
}

export async function createIssue(projectKey: string, issueType: string, summary: string, labels: string[]): Promise<string> {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { project: { key: projectKey }, issuetype: { name: issueType }, summary, labels } }),
  });
  return (await ok<{ key: string }>(res, `Create issue "${summary}"`)).key;
}

interface Transition { id: string; name?: string; to?: { id?: string; name?: string; statusCategory?: { key?: string } } }

/**
 * Next step towards Done: a transition straight to a done status if there is one, else forward to a
 * status not yet visited (in progress before new), never backwards into a status we've already been in.
 */
export function nextTransitionTowardsDone(transitions: Transition[], visited: Set<string>): Transition | null {
  const fresh = transitions.filter((t) => t.to?.id && !visited.has(t.to.id));
  const rank = (t: Transition) => ({ done: 0, indeterminate: 1, new: 2 } as Record<string, number>)[t.to?.statusCategory?.key ?? ''] ?? 3;
  return [...fresh].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** Walk the workflow to a done status (multi-step workflows included). Returns whether it got there. */
export async function transitionToDone(issueKey: string, maxSteps = 8): Promise<boolean> {
  const visited = new Set<string>();
  for (let step = 0; step < maxSteps; step++) {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
    const data = await ok<any>(res, `List transitions for ${issueKey}`);
    const t = nextTransitionTowardsDone(data.transitions ?? [], visited);
    if (!t) return false;
    const post = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ transition: { id: t.id } }),
    });
    await ok(post, `Transition ${issueKey}`);
    if (t.to?.statusCategory?.key === 'done') return true;
    visited.add(t.to!.id!);
  }
  return false;
}

export async function firstConfluenceSpace(): Promise<{ id: string; key: string; name: string }> {
  for (const type of ['global', 'personal']) {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces?type=${type}&limit=50`);
    const data = await ok<any>(res, 'List Confluence spaces');
    const s = pickHome(data.results ?? [], (x: any) => `${x.name} ${x.key}`, () => false);
    if (s) return { id: String(s.id), key: s.key, name: s.name };
  }
  throw new Error('No Confluence space available to create the sample page in.');
}

export async function createPage(spaceId: string, title: string, storage: string, status: 'current' | 'draft' = 'current'): Promise<{ id: string; url?: string }> {
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ spaceId, status, title, body: { representation: 'storage', value: storage } }),
  });
  const p = await ok<any>(res, `Create page "${title}"`);
  return { id: String(p.id), url: p._links?.webui ? `/wiki${p._links.webui}` : undefined };
}

export async function createJiraTask(input: {
  projectKey: string;
  summary: string;
  description: string;
  assigneeId?: string;
}): Promise<{ key: string }> {
  const fields: any = {
    project: { key: input.projectKey },
    issuetype: { name: 'Task' },
    summary: input.summary.slice(0, 250),
    labels: ['substantiate'],
    description: {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: input.description }] }],
    },
  };
  if (input.assigneeId) fields.assignee = { accountId: input.assigneeId };
  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`Could not create Jira task (HTTP ${res.status}): ${await res.text()}`);
  return (await res.json()) as { key: string };
}

/**
 * Where the sample belongs: a marketing project or space if the site has one, else the first one that
 * isn't a poor fit (e.g. a service desk), else the first. Keeps the demo on-theme on seeded sites.
 */
export function pickHome<T>(items: T[], label: (x: T) => string, poorFit: (x: T) => boolean): T | null {
  return (
    items.find((x) => /\bmarketing\b|\bMKT\b|\bMAR\b/i.test(label(x)) && !poorFit(x)) ??
    items.find((x) => !poorFit(x)) ??
    items[0] ??
    null
  );
}
