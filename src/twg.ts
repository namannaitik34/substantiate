import api from '@forge/api';

/**
 * Teamwork Graph client.
 *
 * - Every query must be a named operation `substantiate_<operation>` (enforced).
 * - TWG can answer HTTP 200 with `errors`, and answers success with empty data when a
 *   scope is missing, so success means `!json.errors && json.data`.
 * - Connections are paged with `first` <= 25 and `after`.
 * - 429 / 5xx are retried with exponential backoff + jitter.
 */

const PREFIX = 'substantiate_';
const PAGE_SIZE = 25;
const MAX_ATTEMPTS = 4;

export class TwgError extends Error {
  constructor(message: string, readonly detail?: unknown) {
    super(message);
    this.name = 'TwgError';
  }
}

export interface Connection<T> {
  edges?: Array<{ node: T | null } | null>;
  pageInfo?: { hasNextPage: boolean; endCursor?: string | null };
}

type Requester = (query: string, variables: Record<string, unknown>) => Promise<{
  status: number;
  json: () => Promise<any>;
}>;

const defaultRequester: Requester = (query, variables) =>
  api.asUser().requestTeamworkGraph(query, variables) as any;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** HTTP 429/5xx, or a GraphQL error the gateway itself marks as temporary. */
export const isTransient = (message: string) =>
  /HTTP (429|5\d\d)|temporarily unavailable|try again|retry after|timed? ?out/i.test(message);

export function assertNamedOperation(query: string): string {
  const m = /^\s*query\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(query);
  if (!m) throw new TwgError('TWG queries must be named operations');
  if (!m[1].startsWith(PREFIX)) throw new TwgError(`TWG operation "${m[1]}" must start with "${PREFIX}"`);
  return m[1];
}

export async function twgQuery<T = any>(
  query: string,
  variables: Record<string, unknown> = {},
  request: Requester = defaultRequester,
): Promise<T> {
  const op = assertNamedOperation(query);
  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const res = await request(query, variables);
      if (res.status === 429 || res.status >= 500) {
        lastErr = new TwgError(`${op}: HTTP ${res.status}`);
      } else {
        const json = await res.json();
        if (res.status >= 400) throw new TwgError(`${op}: HTTP ${res.status}`, json);
        if (!json?.errors && json?.data) return json.data as T;
        const first = Array.isArray(json?.errors) ? String(json.errors[0]?.message ?? '').slice(0, 160) : 'empty data';
        throw new TwgError(`${op}: GraphQL error: ${first}`, json?.errors ?? 'empty data');
      }
    } catch (e) {
      if (e instanceof TwgError && !isTransient(e.message)) throw e;
      lastErr = e;
    }
    await sleep(Math.min(4000, 250 * 2 ** attempt) + Math.floor(Math.random() * 100));
  }
  throw lastErr instanceof Error ? lastErr : new TwgError(`${op}: failed after retries`);
}

/** Collect nodes from a connection at `path` across pages (cap: maxPages). */
export async function twgPaginate<T>(
  query: string,
  variables: Record<string, unknown>,
  path: string,
  maxPages = 4,
  request: Requester = defaultRequester,
): Promise<T[]> {
  const out: T[] = [];
  let after: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const data = await twgQuery(query, { ...variables, first: PAGE_SIZE, after }, request);
    const conn = path.split('.').reduce((o: any, k) => o?.[k], data) as Connection<T> | undefined;
    for (const e of conn?.edges ?? []) if (e?.node) out.push(e.node);
    if (!conn?.pageInfo?.hasNextPage || !conn.pageInfo.endCursor) break;
    after = conn.pageInfo.endCursor;
  }
  return out;
}

export const userAri = (accountId: string) => `ari:cloud:identity::user/${accountId}`;
/** Confluence ARIs must carry the site's cloud id; without it Teamwork Graph silently returns nothing. */
export const pageAri = (cloudId: string, pageId: string) => `ari:cloud:confluence:${cloudId}:page/${pageId}`;
export const accountIdFromAri = (ari: string) => ari.split('/').pop() ?? ari;

// ---- Curated queries used by Substantiate -------------------------------------------

export const Q_PAGE_CONTRIBUTORS = `query substantiate_pageContributors($id: ID!, $first: Int, $after: String) {
  confluencePageContributors(id: $id, first: $first, after: $after) {
    edges { node { ... on AtlassianUser { id name } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export const Q_USER_TEAMS = `query substantiate_userTeams($userId: ID!, $first: Int, $after: String) {
  atlassianUserInTeams(userId: $userId, first: $first, after: $after) {
    edges { node { ... on AtlassianTeam { id displayName } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export const Q_USER_WORK = `query substantiate_userWork($userId: ID!, $first: Int, $after: String) {
  atlassianUserWorkItems(userId: $userId, roles: [ASSIGNED, CREATED, REPORTED, UPDATED], since: "P180D", first: $first, after: $after) {
    edges { node { ... on JiraWorkItem { id key summary } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

// Evidence discovery: the graph walks from the claim's page to the work that can prove it.

/** Pages the claim page links to (a launch page often links its own benchmark or audit write-up). */
export const Q_PAGE_LINKED_PAGES = `query substantiate_pageLinkedPages($id: ID!, $first: Int, $after: String) {
  confluencePageLinkedConfluencePages(id: $id, first: $first, after: $after) {
    edges { node { ... on ConfluencePage { id pageId title status } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

/** Pages and work items a contributor created in the last year. */
export const Q_USER_CONTENT = `query substantiate_userContent($userId: ID!, $first: Int, $after: String) {
  atlassianUserContent(userId: $userId, roles: [CREATED], since: "P365D", first: $first, after: $after) {
    edges { node {
      ... on ConfluencePage { id pageId title status }
      ... on JiraWorkItem { id key summary }
    } }
    pageInfo { hasNextPage endCursor }
  }
}`;

/** Work items linked to, or children of, a work item we already found. */
export const Q_WORK_RELATED = `query substantiate_workRelated($id: ID!, $first: Int, $after: String) {
  jiraWorkItemHierarchy(id: $id, kinds: [LINKED, CHILD, BLOCKS], first: $first, after: $after) {
    edges { node { ... on JiraWorkItem { id key summary } } }
    pageInfo { hasNextPage endCursor }
  }
}`;
