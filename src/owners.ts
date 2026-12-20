import { getJiraUser, getPage, searchJira } from './atlassian';
import { normalise } from './claims';
import { accountIdFromAri, pageAri, twgPaginate, userAri, Q_PAGE_CONTRIBUTORS, Q_PAGE_LINKED_PAGES, Q_USER_CONTENT, Q_USER_TEAMS, Q_USER_WORK, Q_WORK_RELATED } from './twg';

export type Source = 'teamwork-graph' | 'rest-fallback';

export interface OwnerSuggestion {
  accountId: string;
  name?: string;
  teams: string[];
  source: Source;
}

export interface EvidenceCandidate {
  /** Jira issue key or Confluence page id: what link-evidence takes as evidenceRef. */
  key: string;
  kind: 'jira' | 'confluence';
  title: string;
  ownerAccountId?: string;
  ownerName?: string;
  source: Source;
  /** How it was found, step by step, e.g. ["This page", "contributor Alana Grant", "created MC-63"]. */
  trail: string[];
  /** How many claim keywords the title shares. */
  matched: number;
}

const STOP = new Set(['the', 'and', 'our', 'your', 'with', 'than', 'that', 'this', 'for', 'are', 'more', 'less', 'from', 'teams', 'users']);
export const keywords = (claim: string) =>
  [...new Set(normalise(claim).split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP.has(t)))].slice(0, 6);

/** Page contributors via Teamwork Graph, else the page author via REST. */
export async function suggestOwners(pageId?: string, cloudId?: string): Promise<{ owners: OwnerSuggestion[]; warnings: string[] }> {
  const warnings: string[] = [];
  if (!pageId) return { owners: [], warnings };
  let owners: OwnerSuggestion[] = [];
  let graphFailed = false;
  if (!cloudId) warnings.push('No site cloud id in the invocation context; skipped Teamwork Graph.');
  else {
    try {
      const users = await twgPaginate<{ id: string; name?: string }>(Q_PAGE_CONTRIBUTORS, { id: pageAri(cloudId, pageId) }, 'confluencePageContributors', 2);
      owners = await Promise.all(
        users.filter((u) => !isLikelyBot(u.name)).slice(0, 5).map(async (u) => {
          const accountId = accountIdFromAri(u.id);
          const teams = await twgPaginate<{ displayName: string }>(Q_USER_TEAMS, { userId: u.id }, 'atlassianUserInTeams', 1).catch(() => []);
          return { accountId, name: u.name, teams: teams.map((t) => t.displayName), source: 'teamwork-graph' as const };
        }),
      );
    } catch (e) {
      graphFailed = true;
      warnings.push(`Teamwork Graph owner lookup failed: ${(e as Error).message}`);
    }
  }
  // Whatever happened above, the page author is always a sensible owner of last resort.
  if (!owners.length) {
    try {
      const page = await getPage(pageId);
      if (page.authorId) {
        const u = await getJiraUser(page.authorId);
        owners = [{ accountId: page.authorId, name: u?.displayName, teams: [], source: 'rest-fallback' }];
        warnings.push(graphFailed ? 'Using the page author instead.' : 'Teamwork Graph returned no contributors; using the page author.');
      }
    } catch (e) {
      warnings.push(`Page author lookup failed: ${(e as Error).message}`);
    }
  }
  return { owners, warnings };
}

type GraphNode = { id: string; key?: string; summary?: string; pageId?: string; title?: string; status?: string };

/** Turn a graph node into a candidate if its title shares a claim keyword. */
function toCandidate(n: GraphNode, kws: string[], trail: string[], owner?: OwnerSuggestion): EvidenceCandidate | null {
  const isJira = !!n.key;
  const ref = isJira ? n.key! : n.pageId;
  const title = (isJira ? n.summary : n.title) ?? ref ?? '';
  if (!ref) return null;
  const matched = overlap(title, kws);
  if (!matched) return null;
  return { key: ref, kind: isJira ? 'jira' : 'confluence', title, ownerAccountId: owner?.accountId, ownerName: owner?.name, source: 'teamwork-graph', trail, matched };
}

const overlap = (text: string, kws: string[]) => kws.filter((k) => text.toLowerCase().includes(k)).length;

/**
 * Candidate evidence, found by walking Teamwork Graph outwards from the claim's page:
 *   1. pages this page links to,
 *   2. pages and work items the page's contributors created or worked on,
 *   3. work items linked to (or children of) the best Jira hits.
 * Every candidate carries the trail that led to it. Jira search fills in when the graph is thin.
 */
export async function findCandidates(
  claimText: string,
  owners: OwnerSuggestion[],
  opts: { pageId?: string; cloudId?: string } = {},
): Promise<{ candidates: EvidenceCandidate[]; warnings: string[] }> {
  const warnings: string[] = [];
  const kws = keywords(claimText);
  const found = new Map<string, EvidenceCandidate>();
  const add = (c: EvidenceCandidate | null) => {
    if (!c || (c.kind === 'confluence' && c.key === opts.pageId)) return;
    const id = `${c.kind}:${c.key}`;
    const prev = found.get(id);
    // A graph result beats the search fallback; between graph results, the shorter path wins.
    const better = !prev
      || (c.source === 'teamwork-graph' && prev.source !== 'teamwork-graph')
      || (c.source === prev.source && c.trail.length < prev.trail.length);
    if (better) found.set(id, c);
  };
  const graph = async (what: string, fn: () => Promise<void>) => {
    try { await fn(); } catch (e) { warnings.push(`Teamwork Graph ${what} failed: ${(e as Error).message}`); }
  };
  if (!kws.length) return { candidates: [], warnings };
  const nodeIds = new Map<string, string>(); // Jira key -> graph id, for the next hop

  // 1. Pages linked from the claim's page.
  if (opts.pageId && opts.cloudId) {
    await graph('linked-page lookup', async () => {
      const pages = await twgPaginate<GraphNode>(Q_PAGE_LINKED_PAGES, { id: pageAri(opts.cloudId!, opts.pageId!) }, 'confluencePageLinkedConfluencePages', 1);
      for (const p of pages) add(toCandidate(p, kws, ['This page', `links to "${p.title ?? p.pageId}"`]));
    });
  }

  // 2. What the page's contributors created and worked on.
  const people = owners.filter((o) => o.source === 'teamwork-graph').slice(0, 3);
  await Promise.all(people.map(async (o) => {
    const who = `contributor ${o.name ?? o.accountId}`;
    await graph(`content lookup for ${o.name ?? o.accountId}`, async () => {
      const items = await twgPaginate<GraphNode>(Q_USER_CONTENT, { userId: userAri(o.accountId) }, 'atlassianUserContent', 2);
      for (const n of items) {
        if (n.key) nodeIds.set(n.key, n.id);
        add(toCandidate(n, kws, ['This page', who, `created ${n.key ?? `"${n.title}"`}`], o));
      }
    });
    await graph(`work lookup for ${o.name ?? o.accountId}`, async () => {
      const items = await twgPaginate<GraphNode>(Q_USER_WORK, { userId: userAri(o.accountId) }, 'atlassianUserWorkItems', 2);
      for (const n of items) {
        if (n.key) nodeIds.set(n.key, n.id);
        add(toCandidate(n, kws, ['This page', who, `worked on ${n.key}`], o));
      }
    });
  }));

  // 3. One more hop: work linked to the strongest Jira hits (a benchmark ticket's linked report, an audit's sub-tasks).
  const seeds = [...found.values()].filter((c) => c.kind === 'jira').sort((a, b) => b.matched - a.matched).slice(0, 3);
  await Promise.all(seeds.map(async (s) => {
    const id = nodeIds.get(s.key);
    if (!id) return;
    await graph(`related-work lookup for ${s.key}`, async () => {
      const items = await twgPaginate<GraphNode>(Q_WORK_RELATED, { id }, 'jiraWorkItemHierarchy', 1);
      for (const n of items) add(toCandidate(n, kws, [...s.trail, `linked to ${n.key}`]));
    });
  }));

  // 4. Jira search when the graph found too little.
  if (found.size < 3) {
    // Jira's `text ~ "a b c"` needs every word to match, so a brand name in the claim hides
    // good evidence. Search for any keyword, then rank by how many keywords each summary shares.
    const jql = `${buildKeywordJql(kws)} ORDER BY updated DESC`;
    let ranked = rankByOverlap(await searchJira(jql, 20), kws).slice(0, 5);
    let how = 'Jira search for the claim keywords';
    if (!ranked.length) {
      // Jira's text index can lag (new issues, freshly seeded sites). Field queries don't depend on it,
      // so pull recent work by the page's owners (or the site) and rank locally.
      ranked = rankByOverlap(await searchJira(recentWorkJql(owners.map((o) => o.accountId)), 100), kws).slice(0, 5);
      if (ranked.length) warnings.push('Jira text search returned nothing; ranked recent issues locally.');
      how = "Recent Jira work by the page's owners";
    }
    for (const i of ranked) {
      add({ key: i.key, kind: 'jira', title: i.summary, ownerAccountId: i.assigneeId, ownerName: i.assignee, source: 'rest-fallback', trail: [how], matched: overlap(i.summary ?? '', kws) });
    }
  }

  const candidates = [...found.values()].sort(
    (a, b) => b.matched - a.matched || Number(b.source === 'teamwork-graph') - Number(a.source === 'teamwork-graph') || a.trail.length - b.trail.length,
  );
  return { candidates: candidates.slice(0, 8), warnings };
}

/** JQL matching any keyword in the summary. Keywords are lower-case [a-z0-9] tokens, so quoting is safe. */
export const buildKeywordJql = (kws: string[]) =>
  '(' + kws.slice(0, 5).map((k) => `summary ~ "${k.replace(/[^a-z0-9]/g, '')}"`).join(' OR ') + ')';

/** Keep issues sharing at least one keyword; most shared keywords first, stable otherwise. */
export function rankByOverlap<T extends { summary: string }>(issues: T[], kws: string[]): T[] {
  return issues
    .map((i, idx) => ({ i, idx, n: kws.filter((k) => (i.summary ?? '').toLowerCase().includes(k)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.idx - b.idx)
    .map((x) => x.i);
}

/** Bots and automation accounts can't substantiate a claim; keep them out of owner suggestions. */
export const isLikelyBot = (name?: string) => /(^|[\s_-])bot$|\bbot\b|^automation for jira$|^system$/i.test((name ?? '').trim());

/** JQL for recent work that doesn't use Jira's text index: the owners' issues, else anything updated lately. */
export function recentWorkJql(accountIds: string[]): string {
  const ids = accountIds.filter((id) => /^[A-Za-z0-9:_-]+$/.test(id)).slice(0, 5);
  return ids.length
    ? `(assignee in (${ids.map((id) => `"${id}"`).join(', ')}) OR reporter in (${ids.map((id) => `"${id}"`).join(', ')})) ORDER BY updated DESC`
    : 'updated >= -90d ORDER BY updated DESC';
}
