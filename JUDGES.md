# Judging Substantiate in 5 minutes

You need no setup data and no Rovo. One button builds a realistic sample workspace, and every core feature works in the Confluence UI. Rovo and MCP are extra ways in to the same five tools.

## 0. Install (1 minute)
Open the **[installation link](https://developer.atlassian.com/console/install/7bb1c16e-c0ac-4ba7-81fe-8d5c5afb91c2?signature=AYABeBCEpaNz9hl5GF%2B0%2BQgXPqIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBLhfJG%2Fp5shs5W7UX%2BOOlIAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDFuD9rgjxnjrc%2BNXIAIBEIA7L4pHAMpSuUj6TNNoUK7QYkdygBGaBCUmwbonqX%2BHPzC5%2BZfubKEa%2FJDRZa%2BgwgqpdXRJqkkxpgcQdsgAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH%2FjC%2B5ya6AHfUlElJfkoQNAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMx7ayU%2FEHxJ7C5p%2BjAgEQgDue1E5bgvI7brAlTqwS3azsA3lJG005FJo9Ys2EKfhEy9lPBwvKpDKgCHPSs%2FYiXfWghDFTVaEVOEM9LgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZNHHjGRTBgz8Oz2IhItoGUAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzQehxkvS09Yj%2FDGmoCARCAO7R9%2FDjogiu7Sv0mQhaudrIJgjrFWQN88%2BFunva5pg1wTMnX1CdYCSxG084ipevzzaEj81jKm9EhzQpdAgAAAAAMAAAQAAAAAAAAAAAAAAAAAMqyBlM3pTEQcLQJP%2FW89B3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADI9NwVgICmRM8fZuvk8cIUGuVdouUJV7E88WRCkgY%2BNRYEAGts9Sj%2FE6XFJecI%2BAkS5qJI4%2BEIMpuyKfBIbZcM%2BLr8%3D&product=confluence&product=jira)** and install Substantiate into **both Confluence and Jira** on a Cloud site you administer (run the link once per product if it asks you to pick one). Confluence hosts the panel and dashboard; the Jira install lets the app read and create the evidence issues. Accept the scopes: read and write Confluence pages and Jira work, read users, and the four granular Teamwork Graph read scopes.

## 1. Load the sample (30 seconds)
1. In Confluence, open **Apps → Substantiate** (the global page).
2. Click **Load sample workspace**. It takes about 20 seconds and creates:
   - a launch page, *"Launch page: Northwind Insights 4.0 (Substantiate sample)"*, with six claims;
   - a *Mobile performance report* page that the launch page links to;
   - five evidence issues in your marketing Jira project (or your first software project), walked through your workflow to Done where needed.
3. Click **Open the sample page**.

Running it again is safe: the button is idempotent. **Create a fresh sample** makes a new copy.

## 2. See every verdict at once (1 minute)
On the sample page, open **Claims check** in the byline (under the title).

| Claim | Verdict | Why |
|---|---|---|
| "2x faster than the previous release" | SUBSTANTIATED | Benchmark issue is Done and fresh |
| "SOC 2 Type II certified" | SUBSTANTIATED | Audit report issue is Done |
| "Trusted by 500+ teams" | STALE | Evidence issue is still To Do |
| "carbon neutral" | STALE, high risk | Generic environmental claim: needs a written justification (EU 2024/825 guardrail) |
| "never goes down" | UNSUPPORTED | No evidence |
| "40% faster on mobile" | UNSUPPORTED | Evidence exists but isn't linked yet |

The banner tells you how many claims block clearance.

## 3. Fix it (2 minutes)
- On *"40% faster on mobile"*, read **How to fix**: what evidence proves a comparison, and safer wording.
- Click **Find evidence with Teamwork Graph**. Substantiate walks the graph from the page and shows each candidate with the **trail** that found it: the linked *Mobile performance report* (*This page → links to …*) and the load-time issue (*This page → contributor → created …*). Each is tagged *Teamwork Graph* or *REST fallback*. Click **Link as evidence** and the claim turns SUBSTANTIATED.
  - Graph data can take a few minutes to index new content on a fresh site. Until then, candidates come from the labelled Jira search fallback.
- On *"carbon neutral"*, write a justification (one or more sentences), and the claim clears.
- On *"never goes down"*, click **Request evidence**. A Jira task is created and assigned to the best-placed owner. Or edit the page to soften the claim and re-open the panel.
- Move the *"500+ teams"* Jira issue to Done and re-open the panel. The claim updates live.
- When nothing blocks, click **Clear page**. You get a clearance receipt (a SHA-256 hash).

## 4. Prove the audit trail (30 seconds)
- Back on **Apps → Substantiate**, the dashboard shows the page as *Cleared* and the receipt as **Verified**. The receipt is re-hashed on every load.
- Edit the page and add "We are ISO 27001 certified." The dashboard flips the page to **Edited since clearance**. Re-open Claims check to see the new claim blocking.

## 5. Optional: Rovo
Open Rovo chat, choose **Claims Counsel**, and try:
- "Scan this page for risky claims" (from the sample page)
- "Can we say we are 2x faster and have 99.99% uptime guaranteed?" (it splits the answer: what's backed, and what isn't)
- "Who can substantiate our SOC 2 claim?"

The agent previews every write and asks before it confirms.

## 6. Optional: external AI client (MCP)
1. In **admin.atlassian.com → Apps → Sites → (site) → Connected apps → Substantiate**, under **Tools**, click **Enable tools**. Do this for both the Confluence and Jira entries.
2. In any MCP client that supports remote HTTP servers with OAuth, add a server named `substantiate` with the URL:
   ```
   https://mcp.atlassian.com/forge/7bb1c16e-c0ac-4ba7-81fe-8d5c5afb91c2
   ```
   then sign in with your Atlassian account when the client asks.
3. Ask the AI assistant to "check this copy with substantiate: Our platform is SOC 2 Type II certified and 99.99% uptime guaranteed."

> **Troubleshooting:** if results carry the warning "Permission checks are temporarily unavailable", the app's Teamwork Graph access is in a bad state on that site. We hit this once on our test site; uninstalling the app from Jira and installing it again cleared it. Meanwhile Substantiate keeps working: it says so in `warnings`, takes owners from the page author and evidence from Jira search, and labels those results `rest-fallback`.

## What to look for
- **Deterministic verdicts.** No LLM decides whether a claim is backed; Rovo only explains. Eval: precision 1.000, recall 0.969 on 50 labelled sentences (`eval/`).
- **Teamwork Graph does the finding.** Pages linked from the claim page, contributors' work and linked work items, each candidate with the path that found it, and an honest fallback label.
- **Safe writes.** Every write is dry-run → confirm → read-back, and every call runs as the user, with ledger results filtered by the user's Confluence permissions.
- **Open skill.** [`skills/substantiate-claims/SKILL.md`](skills/substantiate-claims/SKILL.md) teaches any agent to check its own claims while drafting.
