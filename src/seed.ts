import {
  createIssue,
  createPage,
  firstConfluenceSpace,
  firstJiraProject,
  getEvidenceState,
  taskIssueType,
  transitionToDone,
} from './atlassian';
import { getClaim, getSeedState, putClaim, putSeedState, type SeedState } from './ledger';
import { scanPage } from './service';
import { DEFAULT_TTL_DAYS } from './verdict';

/**
 * One-click judge mode: creates a launch page with six claims and five evidence issues,
 * then links evidence so the page shows every verdict at once:
 *   2x faster          -> benchmark issue (Done)                  SUBSTANTIATED
 *   SOC 2 Type II      -> audit report issue (Done)               SUBSTANTIATED
 *   500+ teams         -> customer count issue (still To Do)      STALE
 *   carbon neutral     -> assessment issue (Done) but high risk   STALE until justified
 *   never goes down    -> nothing                                 UNSUPPORTED
 *   40% faster mobile  -> evidence exists but is not linked       UNSUPPORTED, found by find-evidence
 */

export const SAMPLE_TITLE = 'Launch page: Northwind Insights 4.0 (Substantiate sample)';

const xmlAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The launch page links its mobile write-up, so Teamwork Graph can find that evidence from the page itself. */
const reportLink = (title: string, spaceKey: string) =>
  `<p>Details for the mobile numbers are in the <ac:link><ri:page ri:content-title="${xmlAttr(title)}" ri:space-key="${xmlAttr(spaceKey)}" /><ac:plain-text-link-body><![CDATA[mobile performance report]]></ac:plain-text-link-body></ac:link>.</p>`;

export const REPORT_TITLE = 'Mobile performance report: dashboard load time, 4.0 vs 3.x';
const REPORT = `<p>Method: 200 dashboard loads per release on mid-range Android and iOS devices, cold cache.</p>
<p>Median load time: 3.x 2.5 s, 4.0 1.5 s.</p>`;

const PAGE = `<p>Northwind Insights 4.0 ships on 3 March. This page is the source copy for the launch blog, ads and sales deck.</p>
<h2>Headline claims</h2>
<p>Our new query engine is 2x faster than the previous release.</p>
<p>Northwind is SOC 2 Type II certified.</p>
<p>Trusted by 500+ teams worldwide.</p>
<p>Our analytics cloud is carbon neutral.</p>
<p>The platform never goes down.</p>
<p>Dashboards load 40% faster on mobile.</p>
<h2>Notes</h2>
<p>Final copy review with brand and legal on 24 February.</p>`;

const ISSUES = {
  benchmark: { summary: 'Benchmark: query engine 4.0 vs 3.x on the 100 GB reference dataset', done: true, claim: '2x faster' },
  soc2: { summary: 'SOC 2 Type II audit report 2026 (independent auditor)', done: true, claim: 'SOC 2' },
  customers: { summary: 'Verify active customer team count for Q1 marketing', done: false, claim: '500+ teams' },
  carbon: { summary: 'Carbon footprint assessment for analytics cloud', done: true, claim: 'carbon neutral' },
  mobile: { summary: 'Mobile dashboard load-time test, 4.0 vs 3.x', done: true, claim: null },
} as const;

export async function seedSampleWorkspace(accountId: string, opts: { force?: boolean } = {}) {
  const existing = await getSeedState();
  if (existing && !opts.force) {
    const page = await getEvidenceState('confluence', existing.pageId).catch(() => null);
    if (page?.exists) return { ok: true, created: false, ...existing, scan: await scanPage(existing.pageId) };
  }

  const space = await firstConfluenceSpace();
  const project = await firstJiraProject().catch(() => null);

  // Pages first: if they fail (for example a title clash), nothing in Jira has been created yet.
  const stampFull = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const reportTitle = `${REPORT_TITLE} (${stampFull} UTC)`;
  const report = await createPage(space.id, reportTitle, REPORT);
  const page = await createPage(space.id, `${SAMPLE_TITLE} ${stampFull} UTC`, PAGE.replace('<h2>Notes</h2>', `${reportLink(reportTitle, space.key)}<h2>Notes</h2>`));

  // Evidence lives in Jira when the site has a project; otherwise in Confluence pages
  // (a draft page plays the "not done" role), so judge mode works on an empty Jira too.
  const issues: Record<string, string> = {};
  const kind: 'jira' | 'confluence' = project ? 'jira' : 'confluence';
  if (project) {
    const issueType = await taskIssueType(project.key);
    for (const [name, def] of Object.entries(ISSUES)) {
      issues[name] = await createIssue(project.key, issueType, def.summary, ['substantiate-sample', 'evidence']);
    }
    // Workflows can be several steps long; walk the "done" issues in parallel to stay well inside the time limit.
    const done = Object.entries(ISSUES).filter(([, def]) => def.done).map(([name]) => issues[name]);
    const reached = await Promise.all(done.map((key) => transitionToDone(key).catch(() => false)));
    const stuck = done.filter((_, i) => !reached[i]);
    if (stuck.length) console.warn(`Sample: could not move ${stuck.join(', ')} to Done in ${project.key}`);
  } else {
    for (const [name, def] of Object.entries(ISSUES)) {
      const p = await createPage(space.id, `Evidence: ${def.summary} (${stampFull} UTC)`, `<p>Sample evidence created by Substantiate.</p>`, def.done ? 'current' : 'draft');
      issues[name] = p.id;
    }
  }

  const scan = await scanPage(page.id);

  const now = new Date().toISOString();
  for (const [name, def] of Object.entries(ISSUES)) {
    if (!def.claim) continue;
    const claim = scan.claims.find((c) => c.text.toLowerCase().includes(def.claim!.toLowerCase()));
    if (!claim) continue;
    const rec = await getClaim(page.id, claim.claimId);
    if (!rec) continue;
    await putClaim({
      ...rec,
      evidence: [...rec.evidence, { kind, ref: issues[name], title: def.summary, linkedAt: now, linkedBy: accountId, ttlDays: DEFAULT_TTL_DAYS }],
    });
  }

  const state: SeedState = { pageId: page.id, pageUrl: page.url, reportPageId: report.id, projectKey: project?.key ?? '', evidenceKind: kind, issues, createdAt: now };
  await putSeedState(state);
  return { ok: true, created: true, spaceKey: space.key, ...state, scan: await scanPage(page.id) };
}
