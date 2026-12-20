import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke, router, view } from '@forge/bridge';
import './styles.css';
import { STATUS_LABEL, latestReceiptVersions, pageStatus, sortClaims, substantiatedShare, type PageStatus } from './status';

// ---- types ---------------------------------------------------------------------------

import type { Verdict } from './status';
type Source = 'teamwork-graph' | 'rest-fallback';
interface Evidence { ref: string; kind: string; fresh: boolean; problems: string[]; ttlDays: number; state: { title?: string; status?: string; url?: string } }
interface Fix { ruleId: string; evidence: string; wording: string }
interface Claim { claimId: string; text: string; types: string[]; highRisk: boolean; verdict: Verdict; reasons: string[]; evidence: Evidence[]; fixes?: Fix[] }
interface Summary { total: number; SUBSTANTIATED: number; STALE: number; UNSUPPORTED: number; cleared: boolean }
interface Scan { ok: true; pageId: string; title: string; version: number; scannedAt: string; summary: Summary; claims: Claim[] }
interface Owner { accountId: string; name?: string; teams: string[]; source: Source }
interface Candidate { key: string; kind: 'jira' | 'confluence'; title: string; ownerName?: string; source: Source; trail?: string[] }
interface Receipt { pageId: string; pageTitle: string; pageVersion: number; approver: string; createdAt: string; hash: string; claims: { claimId: string; evidence: string[] }[]; verification?: { valid: boolean } }
interface Err { ok: false; error: string }
type Res<T> = (T & { ok: true }) | Err;

// Resolver results are plain JSON; the bridge's metadata wrapper is not used.
const call = async <T,>(fn: string, payload?: Record<string, unknown>) => (await invoke(fn, payload)) as unknown as Res<T>;

const PROJECT_KEY = 'substantiate.projectKey';
const loadProject = () => { try { return localStorage.getItem(PROJECT_KEY) ?? ''; } catch { return ''; } };
const saveProject = (k: string) => { try { localStorage.setItem(PROJECT_KEY, k); } catch { /* storage blocked: fine */ } };

const LABEL: Record<Verdict, string> = { SUBSTANTIATED: 'Substantiated', STALE: 'Stale', UNSUPPORTED: 'Unsupported' };

const Lozenge = ({ v }: { v: Verdict }) => <span className={`lozenge lozenge-${v.toLowerCase()}`}>{LABEL[v]}</span>;
const SourceBadge = ({ s }: { s: Source }) => (
  <span className={`badge ${s === 'teamwork-graph' ? 'badge-twg' : ''}`}>{s === 'teamwork-graph' ? 'Teamwork Graph' : 'REST fallback'}</span>
);
/** Substantiate's mark: a speech mark with a check, i.e. "a claim, verified". */
export const Logo = ({ size = 28 }: { size?: number }) => (
  <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden focusable="false">
    <rect width="32" height="32" rx="8" fill="var(--brand, #0c66e4)" />
    <path d="M7 9.5h18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H14l-5 4v-4H7a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z" fill="#fff" />
    <path d="M11 16.2l3.2 3.1 6.8-6.6" fill="none" stroke="var(--brand, #0c66e4)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The path Teamwork Graph walked to find a piece of evidence. */
const Trail = ({ steps }: { steps: string[] }) => (
  <ol className="trail" aria-label="How this was found">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
);

const Alert = ({ kind, children }: { kind: 'error' | 'success' | 'info'; children: React.ReactNode }) => (
  <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>
);

// ---- claim row -----------------------------------------------------------------------

function ClaimRow({ pageId, claim, onChanged, initiallyOpen = false }: { pageId: string; claim: Claim; onChanged: () => void; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ owners: Owner[]; candidates: Candidate[]; warnings: string[] } | null>(null);
  const [ref, setRef] = useState('');
  const [project, setProject] = useState(loadProject);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [justification, setJustification] = useState('');

  const run = async <T,>(label: string, fn: string, payload: Record<string, unknown>): Promise<(T & { ok: true }) | null> => {
    setBusy(label); setError(null);
    try {
      const r = await call<T>(fn, payload);
      if (!r.ok) { setError(r.error); return null; }
      return r;
    } catch (e) { setError((e as Error).message); return null; }
    finally { setBusy(null); }
  };

  const link = async (evidenceRef: string) => {
    const r = await run('link', 'linkEvidence', { pageId, claimId: claim.claimId, evidenceRef });
    if (r) { setRef(''); setNotice(`Linked ${evidenceRef}. Verdict updated.`); onChanged(); }
  };

  return (
    <li className="claim">
      <button className="claim-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Lozenge v={claim.verdict} />
        {claim.highRisk && <span className="lozenge lozenge-risk">High risk</span>}
        <span className="types">{claim.types.join(' · ').toLowerCase()}</span>
        <span className="chev" aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      <p className="claim-text">“{claim.text}”</p>
      <ul className="reasons">{claim.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>

      {open && (
        <div className="actions">
          {error && <Alert kind="error">{error}</Alert>}
          {notice && <Alert kind="success">{notice}</Alert>}

          {claim.fixes && claim.fixes.length > 0 && (
            <section className="fix">
              <h4>How to fix</h4>
              <ul>{claim.fixes.map((f) => (
                <li key={f.ruleId}><b>Evidence that proves it:</b> {f.evidence}<br /><b>Safer wording meanwhile:</b> {f.wording}</li>
              ))}</ul>
            </section>
          )}

          {claim.evidence.length > 0 && (
            <section>
              <h4>Linked evidence</h4>
              <ul className="evidence">
                {claim.evidence.map((e) => (
                  <li key={e.ref}>
                    <span className={e.fresh ? 'dot ok' : 'dot warn'} aria-label={e.fresh ? 'fresh' : 'needs attention'} />
                    <b>{e.ref}</b> {e.state.title} <span className="muted">· {e.state.status ?? '—'} · valid {e.ttlDays}d</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h4>Find evidence</h4>
            <button className="subtle" disabled={!!busy} onClick={async () => {
              const r = await run<{ owners: Owner[]; candidates: Candidate[]; warnings: string[] }>('find', 'findEvidence', { claimText: claim.text, pageId });
              if (r) setFound(r);
            }}>{busy === 'find' ? 'Walking the graph…' : 'Find evidence with Teamwork Graph'}</button>
            {found && (
              <div className="found">
                {found.warnings.map((w, i) => <Alert key={i} kind="info">{w}</Alert>)}
                <h5>Who can substantiate it</h5>
                {found.owners.length ? (
                  <ul>{found.owners.map((o) => <li key={o.accountId}>{o.name ?? o.accountId} {o.teams.length > 0 && <span className="muted">({o.teams.join(', ')})</span>} <SourceBadge s={o.source} /></li>)}</ul>
                ) : <p className="muted">No owners found.</p>}
                <h5>Candidate evidence</h5>
                {found.candidates.length ? (
                  <ul className="candidates">{found.candidates.map((c) => (
                    <li key={`${c.kind}:${c.key}`}>
                      <div className="cand-head">
                        <span className={`kind kind-${c.kind}`}>{c.kind === 'jira' ? 'Jira' : 'Page'}</span>
                        <b>{c.kind === 'jira' ? c.key : ''}</b> {c.title} <SourceBadge s={c.source} />
                        <button className="link push" disabled={!!busy} onClick={() => link(c.key)}>Link as evidence</button>
                      </div>
                      {c.trail && c.trail.length > 0 && <Trail steps={c.trail} />}
                    </li>
                  ))}</ul>
                ) : <p className="muted">No candidate evidence found.</p>}
              </div>
            )}
          </section>

          <section>
            <h4>Link evidence manually</h4>
            <form className="row" onSubmit={(e) => { e.preventDefault(); if (ref.trim()) void link(ref.trim()); }}>
              <label className="sr-only" htmlFor={`ref-${claim.claimId}`}>Jira issue key or Confluence page id</label>
              <input id={`ref-${claim.claimId}`} placeholder="Jira key (MKT-12) or page id" value={ref} onChange={(e) => setRef(e.target.value)} />
              <button type="submit" disabled={!!busy || !ref.trim()}>{busy === 'link' ? 'Linking…' : 'Link'}</button>
            </form>
          </section>

          {claim.highRisk && (
            <section>
              <h4>Reviewer justification</h4>
              <p className="muted">Generic environmental wording needs a written reason it is specific and verifiable.</p>
              <textarea aria-label="Reviewer justification" rows={2} value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="e.g. Verified by the 2026 independent footprint assessment; scope 1–3, offsets excluded." />
              <button disabled={!!busy || justification.trim().length < 10} onClick={async () => {
                const r = await run('just', 'setJustification', { pageId, claimId: claim.claimId, justification });
                if (r) { setJustification(''); setNotice('Justification saved.'); onChanged(); }
              }}>{busy === 'just' ? 'Saving…' : 'Save justification'}</button>
            </section>
          )}

          {claim.verdict !== 'SUBSTANTIATED' && (
            <section>
              <h4>Request evidence</h4>
              {created ? <Alert kind="success">Created {created} for the suggested owner.</Alert> : (
                <>
                  <div className="row">
                    <label className="sr-only" htmlFor={`proj-${claim.claimId}`}>Jira project key</label>
                    <input id={`proj-${claim.claimId}`} placeholder="Jira project key" value={project} onChange={(e) => { setProject(e.target.value.toUpperCase()); setPreview(null); }} />
                    <button className="subtle" disabled={!!busy || !project} onClick={async () => {
                      const r = await run<{ preview: any }>('preview', 'requestSubstantiation', { pageId, claimId: claim.claimId, projectKey: project, confirm: false });
                      if (r) setPreview(r.preview);
                    }}>Preview</button>
                  </div>
                  {preview && (
                    <div className="preview">
                      <p><b>{preview.summary}</b></p>
                      <p className="muted">Assignee: {preview.assignee ? <>{preview.assignee.name ?? preview.assignee.accountId} <SourceBadge s={preview.assignee.source} /></> : 'unassigned'}</p>
                      <button disabled={!!busy} onClick={async () => {
                        const r = await run<{ created: string }>('create', 'requestSubstantiation', { pageId, claimId: claim.claimId, projectKey: project, confirm: true });
                        if (r) { setCreated(r.created); saveProject(project); }
                      }}>{busy === 'create' ? 'Creating…' : 'Create Jira task'}</button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      )}
    </li>
  );
}

// ---- byline panel --------------------------------------------------------------------

function ClaimsPanel({ pageId }: { pageId: string }) {
  const [scan, setScan] = useState<Scan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [clearing, setClearing] = useState(false);

  const run = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const res = await call<Scan>('scanPage', { pageId });
      if (res.ok) setScan(res); else setError(res.error);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [pageId]);

  useEffect(() => { void run(); }, [run]);

  if (loading) return <div className="state" role="status"><span className="spinner" aria-hidden /> Scanning claims…</div>;
  if (error && !scan) return (
    <div className="state"><Alert kind="error">Couldn't scan this page: {error}</Alert><button onClick={() => run()}>Try again</button></div>
  );
  if (!scan) return null;
  if (!scan.claims.length) return (
    <div className="state">
      <p><b>No marketing claims found on this page.</b></p>
      <p className="muted">Substantiate looks for comparisons (“2x faster”), superlatives (“#1”), numbers, certifications, environmental wording and absolutes (“never goes down”).</p>
      <button className="subtle" onClick={() => run()}>Rescan</button>
    </div>
  );

  const s = scan.summary;
  const blocking = s.STALE + s.UNSUPPORTED;
  const pct = (n: number) => `${(100 * n) / s.total}%`;
  return (
    <div className="panel">
      <div className="brand-row"><Logo size={20} /><b>Claims check</b><span className="muted small">{scan.title}</span></div>
      <div className={`readiness ${s.cleared ? 'readiness-ok' : 'readiness-bad'}`} role="status">
        {s.cleared
          ? <><b>Ready to clear.</b> Every claim on this page is backed by current evidence.</>
          : <><b>{blocking} of {s.total} {s.total === 1 ? 'claim' : 'claims'} {blocking === 1 ? 'blocks' : 'block'} publishing.</b> Link evidence or request it from the owners below.</>}
      </div>
      <div className="bar" aria-hidden>
        <span className="seg seg-ok" style={{ width: pct(s.SUBSTANTIATED) }} />
        <span className="seg seg-warn" style={{ width: pct(s.STALE) }} />
        <span className="seg seg-bad" style={{ width: pct(s.UNSUPPORTED) }} />
      </div>
      <header className="summary">
        <strong>{s.total} {s.total === 1 ? 'claim' : 'claims'}</strong>
        <span className="count ok">{s.SUBSTANTIATED} substantiated</span>
        <span className="count warn">{s.STALE} stale</span>
        <span className="count bad">{s.UNSUPPORTED} unsupported</span>
        <button className="subtle push" onClick={() => run(true)}>Rescan</button>
        <button disabled={!s.cleared || clearing} title={s.cleared ? 'Record a clearance receipt' : 'Every claim must be substantiated first'} onClick={async () => {
          setClearing(true); setError(null);
          const r = await call<{ receipt: Receipt }>('clearPage', { pageId });
          setClearing(false);
          if (r.ok) setReceipt(r.receipt); else setError(r.error);
        }}>{clearing ? 'Clearing…' : 'Clear page'}</button>
      </header>
      {error && <Alert kind="error">{error}</Alert>}
      {receipt && <Alert kind="success">Cleared. Receipt <code>{receipt.hash.slice(0, 16)}…</code> for version {receipt.pageVersion}.</Alert>}
      <ul className="claims">
        {sortClaims(scan.claims).map((c, i) => <ClaimRow key={c.claimId} pageId={pageId} claim={c} onChanged={() => run(true)} initiallyOpen={i === 0 && c.verdict !== 'SUBSTANTIATED'} />)}
      </ul>
      <footer className="meta">Page version {scan.version} · scanned {new Date(scan.scannedAt).toLocaleString()}</footer>
    </div>
  );
}

// ---- global page ---------------------------------------------------------------------

interface PageRow { pageId: string; title: string; version: number; lastScannedAt: string; counts: Summary }
interface Seeded { pageId: string; pageUrl?: string; projectKey: string; evidenceKind?: string; created: boolean }

const STATUS_CLASS: Record<PageStatus, string> = { cleared: 'ok', edited: 'warn', ready: 'info', blocked: 'bad', empty: 'muted' };
const openPage = (pageId: string) => router.navigate(`/wiki/pages/viewpage.action?pageId=${encodeURIComponent(pageId)}`);

const Tile = ({ label, value, hint }: { label: string; value: string | number; hint?: string }) => (
  <div className="tile"><div className="tile-value">{value}</div><div className="tile-label">{label}</div>{hint && <div className="tile-hint">{hint}</div>}</div>
);

function Home() {
  const [data, setData] = useState<{ pages: PageRow[]; receipts: Receipt[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [seeded, setSeeded] = useState<Seeded | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const r = await call<{ pages: PageRow[]; receipts: Receipt[] }>('listPages');
    if (r.ok) setData(r); else setError(r.error);
  }, []);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  const seed = async (force = false) => {
    setSeeding(true); setError(null); setSeeded(null);
    try {
      const r = await call<Seeded>('seedSample', { force });
      if (r.ok) { setSeeded(r); await load(); } else setError(r.error);
    } catch (e) { setError((e as Error).message); }
    finally { setSeeding(false); }
  };

  const latest = latestReceiptVersions(data?.receipts ?? []);
  const rows = (data?.pages ?? [])
    .map((p) => ({ ...p, status: pageStatus(p.counts, p.version, latest.get(p.pageId)) }))
    .sort((a, b) => b.lastScannedAt.localeCompare(a.lastScannedAt));
  const claimsTotal = rows.reduce((n, r) => n + r.counts.total, 0);
  const needsWork = rows.filter((r) => r.status === 'blocked' || r.status === 'edited').length;

  return (
    <div className="home">
      <header className="home-head">
        <div className="brand-row big">
          <Logo size={40} />
          <div>
          <h1>Substantiate</h1>
          <p className="lede">Every claim your marketing makes, backed by evidence your team can prove.</p>
          </div>
        </div>
        <div className="head-actions">
          <button onClick={() => seed(false)} disabled={seeding}>{seeding ? 'Creating sample… (about 20s)' : 'Load sample workspace'}</button>
          {seeded && <button className="subtle" onClick={() => seed(true)} disabled={seeding}>Create a fresh sample</button>}
        </div>
      </header>

      <ol className="how">
        <li><b>Scan.</b> Open any Confluence page and choose <b>Claims check</b>. Claims are found by deterministic rules, with no AI guessing.</li>
        <li><b>Back it.</b> Teamwork Graph walks from the page to its contributors, their work and linked pages to find the proof, and shows the path it took.</li>
        <li><b>Clear.</b> When every claim is green, record a tamper-evident receipt for that page version.</li>
      </ol>
      <p className="muted small">Works without Rovo. With Rovo, ask the <b>Claims Counsel</b> agent the same questions in chat; the same tools are exposed over MCP.</p>

      {error && <Alert kind="error">{error} <button className="link" onClick={() => void load()}>Retry</button></Alert>}
      {seeded && (
        <Alert kind="success">
          {seeded.created ? 'Sample created' : 'Sample already exists'}: a launch page with 6 claims, plus evidence {seeded.projectKey ? `issues in Jira project ${seeded.projectKey}` : 'pages in Confluence (no Jira project found)'}.{' '}
          {seeded.pageUrl && <button className="link" onClick={() => router.navigate(seeded.pageUrl!)}>Open the sample page</button>}
        </Alert>
      )}

      {!data ? (error ? null : <div className="state" role="status"><span className="spinner" aria-hidden /> Loading ledger…</div>) : (
        <>
          <div className="tiles">
            <Tile label="Pages checked" value={rows.length} />
            <Tile label="Claims tracked" value={claimsTotal} />
            <Tile label="Substantiated" value={`${substantiatedShare(rows)}%`} />
            <Tile label="Need attention" value={needsWork} hint="blocked or edited since clearance" />
          </div>

          <h2>Pages</h2>
          {!rows.length ? (
            <div className="state empty">No pages scanned yet. Click <b>Load sample workspace</b>, or open any Confluence page and choose <b>Claims check</b>.</div>
          ) : (
            <table>
              <thead><tr><th>Page</th><th>Status</th><th>Claims</th><th>Substantiated</th><th>Stale</th><th>Unsupported</th><th>Last scan</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.pageId}>
                  <td><button className="link title" onClick={() => openPage(r.pageId)}>{r.title}</button> <span className="muted">v{r.version}</span></td>
                  <td><span className={`pill pill-${STATUS_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</span></td>
                  <td>{r.counts.total}</td><td>{r.counts.SUBSTANTIATED}</td><td>{r.counts.STALE}</td><td>{r.counts.UNSUPPORTED}</td>
                  <td>{new Date(r.lastScannedAt).toLocaleDateString()}</td>
                </tr>
              ))}</tbody>
            </table>
          )}

          <h2>Clearance receipts</h2>
          {!data.receipts.length ? <p className="muted">No pages cleared yet. A page can be cleared once every claim is substantiated.</p> : (
            <table>
              <thead><tr><th>Page</th><th>Version</th><th>Claims</th><th>Cleared</th><th>Receipt</th><th>Integrity</th></tr></thead>
              <tbody>{data.receipts.map((r) => (
                <tr key={r.hash}>
                  <td><button className="link title" onClick={() => openPage(r.pageId)}>{r.pageTitle}</button></td>
                  <td>{r.pageVersion}</td><td>{r.claims.length}</td><td>{new Date(r.createdAt).toLocaleString()}</td>
                  <td><code title={r.hash}>{r.hash.slice(0, 12)}…</code></td>
                  <td>{r.verification ? (r.verification.valid ? <span className="pill pill-ok">Verified</span> : <span className="pill pill-bad">Hash mismatch</span>) : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

function App() {
  const [ctx, setCtx] = useState<any>(null);
  useEffect(() => {
    view.theme.enable().catch(() => undefined); // follow the user's light/dark theme
    view.getContext().then(setCtx).catch(() => setCtx({}));
  }, []);
  if (!ctx) return <div className="state" role="status"><span className="spinner" aria-hidden /> Loading…</div>;
  const pageId = ctx.extension?.content?.id;
  if (ctx.moduleKey === 'claims-byline' && pageId) return <ClaimsPanel pageId={String(pageId)} />;
  return <Home />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
