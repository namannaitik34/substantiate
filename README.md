# Substantiate

**Every claim your marketing makes, backed by evidence your team can prove, before it ships.**

Substantiate is a Forge app for Confluence and Jira. It finds the claims in your launch pages, ads and sales copy:
- "2x faster than"
- "trusted by 500+ teams"
- "SOC 2 Type II"
- "carbon neutral"
- "never goes down"

It checks each claim against real evidence in Jira and Confluence and tells you which ones you can't prove yet. It also finds the people who can prove them, through Atlassian Teamwork Graph. When every claim is backed, you clear the page and get a receipt that anyone can verify later.

It works in three places:
- **In Confluence:** a *Claims check* panel on every page, and a *Substantiate* dashboard.
- **In Rovo:** the *Claims Counsel* agent.
- **In any MCP client**: the same five tools through the Atlassian MCP endpoint, plus an open-source skill that teaches AI copywriters to check their own claims while they draft.

> Substantiate is an evidence register. It is not legal advice.

## Why

Regulators treat unsubstantiated marketing claims as deceptive. This covers the FTC's substantiation doctrine, the UK CMA, and the EU's Empowering Consumers Directive 2024/825, which bans generic environmental claims from 2026. Today the evidence lives in a Jira ticket someone closed a year ago, and the claim lives in a Confluence page that marketing keeps editing. Nobody connects the two until legal asks. Substantiate connects them continuously.

## How it works

```
Confluence page ──► deterministic claim extractor ──► claim ledger (Forge KVS)
                                                          │
             Jira issue / Confluence page evidence ◄──────┤ live state checked as the user
             (must exist, be Done, be within its validity window)
                                                          │
                    SUBSTANTIATED · STALE · UNSUPPORTED ◄─┘
                                                          │
        Teamwork Graph: page → linked pages · contributors → teams → created & worked-on items
                        → linked work items   (each candidate carries its trail;
                                                REST fallback when the graph has nothing)
```

- **Rovo reads, code decides.** Claims are found by a tested rule library (comparative, superlative, quantitative, certification, environmental and absolute claims), not by an LLM. The same text always gives the same claims and the same verdict. Labelled eval set: precision 1.000, recall 0.969.
- **Evidence is live.** Every scan re-reads the linked Jira issue or Confluence page *as the current user*. A claim goes **STALE** when:
  - its ticket is reopened,
  - its page goes back to draft,
  - its evidence passes its validity window (default 180 days).
- **Generic environmental claims** ("eco-friendly", "climate neutral") are flagged high-risk. They stay STALE until a reviewer writes a justification.
- **Teamwork Graph finds the proof.** From the claim's page it walks to the pages it links, to its contributors (and their teams), to what they created and worked on, and one hop further to linked work items. Every candidate shows the **trail** that led to it, e.g. *This page → contributor Alana Grant → created MC-66*. Every suggestion says whether it came from `teamwork-graph` or the `rest-fallback`.
- **Every blocked claim says how to fix it:** what evidence would prove that kind of claim, and safer wording to use until then.
- **Writes are two-step.** `link-evidence` and `request-substantiation` return a preview with `confirm=false` and only write with `confirm=true`. After a write, the result is read back.
- **Clearance receipts** hash the page version, each claim's evidence, the approver and the time. The dashboard re-verifies every receipt and shows when a page has been *edited since clearance*.

## Surfaces

| Surface | Module | What it does |
|---|---|---|
| Claims check | `confluence:contentBylineItem` | Verdict per claim on this page. Link evidence, request evidence in Jira, write a justification, clear the page. |
| Substantiate | `confluence:globalPage` | Readiness across pages, receipts with hash verification, and **Load sample workspace** (one click). |
| Claims Counsel | `rovo:agent` + `rovo:skill` | Scan a page, check pasted copy, find owners, link evidence, all in chat. |
| MCP tools | `rovo:mcp` | The same 5 actions for external AI clients, with OAuth as the user. |

### Tools (Rovo actions and MCP tools)

| Tool | Writes | Purpose |
|---|---|---|
| `scan-page-claims` | no | Every claim on a page, with verdict, evidence and reasons |
| `check-claim` | no | Check draft text against the ledger, before it's published anywhere |
| `find-evidence` | no | Candidate Jira evidence and the people and teams who can provide it |
| `link-evidence` | yes, two-step | Attach a Jira issue or Confluence page as evidence |
| `request-substantiation` | yes, two-step | Create a Jira task for the best-placed owner |

## Use it from an MCP client

1. An admin turns on the tools in **Atlassian Administration → Apps → Sites → (site) → Connected apps → Substantiate → Tools**. This must be done once for each product the app is installed in.
2. In your MCP client, add a remote HTTP server named `substantiate` with this URL:
   ```
   https://mcp.atlassian.com/forge/7bb1c16e-c0ac-4ba7-81fe-8d5c5afb91c2
   ```
3. Sign in with your Atlassian account when the client asks (OAuth). The tools run with your own Atlassian permissions.

The skill that teaches an agent how to use the tools is open source: [`skills/substantiate-claims/SKILL.md`](skills/substantiate-claims/SKILL.md).

## Install and develop

Requirements: Node 24 or 26 and the Forge CLI (`npm i -g @forge/cli`), logged in with `forge login`.

```
npm install
npm --prefix static/ui install
npm run build:ui
forge deploy -e development
forge install -p Confluence -s <your-site>.atlassian.net -e development
forge install -p Jira -s <your-site>.atlassian.net -e development
```

Checks:

```
npm test            # unit tests + labelled claim-extraction eval
npm run typecheck
forge lint
```

## Project layout

| Path | Contents |
|---|---|
| `manifest.yml` | Modules, actions, Rovo agent/skill/MCP, scopes |
| `src/claims.ts` | Rule library and claim extraction (pure) |
| `src/verdict.ts` | Evidence freshness and verdicts (pure) |
| `src/service.ts` | Page scan, ledger matching |
| `src/twg.ts` | Teamwork Graph client: named operations, pagination, retries |
| `src/owners.ts` | Owner and evidence suggestions with REST fallback |
| `src/receipts.ts` | Clearance receipt hashing and verification |
| `src/seed.ts` | One-click sample workspace |
| `src/index.ts` | Rovo/MCP action handlers and Custom UI resolver |
| `static/ui` | React Custom UI for both surfaces |
| `prompts/` | Rovo agent prompt |
| `skills/substantiate-claims/SKILL.md` | Open-source skill for Rovo and external agents |
| `eval/` | Labelled claim corpus |
| `test/` | Unit tests |

## Security and privacy

- Every Atlassian call runs **as the invoking user**, so Substantiate never shows evidence or pages someone couldn't open themselves. That includes ledger results, which are filtered through the user's Confluence permissions.
- No data leaves Atlassian: no external egress, no LLM calls (**Runs on Atlassian**).

See [PRIVACY.md](PRIVACY.md) and the red-team audit notes in the submission materials.

## License

[MIT](LICENSE)
