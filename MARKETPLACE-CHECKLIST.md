# Marketplace readiness checklist

Status as of 16 December 2026. **Done** means checked in this repo or against the live app. **You** marks a step that needs the developer's own Atlassian, Marketplace or GitHub account. Those steps can't be done from code.

## A. App build

| | Item | Status | Notes |
|---|---|---|---|
| A1 | Supported runtime | Done | `nodejs26.x` |
| A2 | `forge lint` clean | Done | No issues |
| A3 | Unit tests + eval | Done | 47 tests; eval precision 1.000, recall 0.969 |
| A4 | `app.rovo` block (required for `rovo:mcp` / `rovo:skill` from 2027-01-05) | Done | tag `subst`, description ≤100 chars, keywords |
| A5 | Least-privilege scopes, granular Teamwork Graph scopes only | Done | 11 scopes, all used; no retired `read:graph:jira`/`read:graph:confluence`, no Cypher |
| A6 | Runs on Atlassian eligible | Done | `forge eligibility`: version 2.16.0 eligible |
| A7 | No external egress, no remote back end | Done | |
| A8 | Custom UI CSP-safe | Done | Vite `base: './'`, no inline scripts, no CDNs |
| A9 | Red-team audit, high findings fixed | Done | See the audit in the submission materials |
| A10 | **Deploy to production** | **You** | `forge deploy -e production` |
| A11 | **Enable distribution / sharing** | **You** | developer.atlassian.com → Console → Substantiate → Distribution → enable sharing. Fill in the vendor and privacy fields there; this also removes the "sharing is disabled" notice in admin. Then copy the **installation link** for Devpost. |

## B. Legal and support

| | Item | Status | Notes |
|---|---|---|---|
| B1 | Privacy policy | Done | `PRIVACY.md` |
| B2 | Terms of use | Done | `TERMS.md` |
| B3 | Licence | Done | MIT, `LICENSE` |
| B4 | **Support contact** | **You** | Replace the `[developer support contact…]` placeholder in PRIVACY.md and TERMS.md (an email address or a GitHub Issues URL) |
| B5 | **Public URLs for privacy, terms and docs** | **You** | Push the repo to public GitHub. The listing needs links to `PRIVACY.md`, `TERMS.md` and `README.md` |

## C. Marketplace partner and listing

| | Item | Status | Notes |
|---|---|---|---|
| C1 | **Marketplace partner (vendor) profile** | **You** | marketplace.atlassian.com → Manage partner account |
| C2 | **Create the listing** | **You** | Submit the Forge app from the partner portal. Choose: free; Confluence + Jira; category *Content management / Compliance*. |
| C3 | Listing copy | Done (draft) | See "Marketplace listing copy" in the submission pack |
| C4 | Logo | Done (SVG) | `static/ui/public/logo.svg`, also the in-app icon. **You:** export a 144×144 PNG for the listing (open the SVG in a browser and screenshot, or any SVG→PNG converter) |
| C5 | **Screenshots** | **You** | 1840×900: Claims check panel with mixed verdicts; Find evidence with Teamwork Graph owners; dashboard with Verified receipt and "Edited since clearance"; Rovo Claims Counsel; an external AI client calling the tools over MCP |
| C6 | Highlights (3) | Done (draft) | In the submission pack |
| C7 | Data security & privacy questionnaire | Ready | Answers follow PRIVACY.md: stores claim text, evidence refs and account ids in Forge storage; no egress; no third parties; data residency follows Forge |
| C8 | Security self-assessment | Ready | Use the red-team audit as the basis |
| C9 | **Submit for review** | **You** | Keep the review ticket URL. Our competitor-intel notes say a pending listing may count for the Marketplace bonus; **confirm in the official rules** |

## D. MCP / Rovo specifics

| | Item | Status | Notes |
|---|---|---|---|
| D1 | One `rovo:mcp` module, tools = the 5 actions | Done | |
| D2 | Tools verified from an external client | Done | An external MCP client over OAuth against a Codegeist demo site |
| D3 | Admin enablement documented | Done | README, JUDGES.md, SKILL.md |
| D4 | Open-source skill | Done | `skills/substantiate-claims/SKILL.md` (MIT) |
| D5 | Known Preview limit disclosed | Done | Teamwork Graph through the MCP gateway falls back openly |

## E. Before 22 Dec 2026, 12:00 PST
1. A10 → A11 → B4 → B5. That is about 30 minutes and gets you the install link and public repo that Devpost requires.
2. Record the video (script in the submission pack).
3. C1 → C2 → C9 only if time allows. The rules allow at most **one** bonus per submission, and we already qualify for three (Agents, MCP, Teamwork Graph). A review ticket adds a fourth chance; it is not a separate prize.
4. Submit on Devpost and tick all bonuses you qualify for. Leave the production install untouched until judging ends (3 Feb 2027).
