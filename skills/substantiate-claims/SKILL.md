---
name: substantiate-claims
description: Check marketing and product claims against evidence in Jira and Confluence before publishing. Use when drafting or reviewing launch pages, ads, sales decks or sustainability statements that contain comparative, superlative, numeric, certification, environmental or absolute claims.
license: MIT
compatibility: Requires the Substantiate Forge app installed on an Atlassian Cloud site, used through Rovo or the Atlassian MCP endpoint https://mcp.atlassian.com/forge/<appId>.
allowed-tools: scan-page-claims check-claim find-evidence link-evidence request-substantiation
---

# Substantiate claims

Use this skill whenever you write or review marketing copy that will be published. A claim is any statement a customer or regulator could ask you to prove, for example "2x faster", "trusted by 500+ teams", "SOC 2 Type II", "carbon neutral" or "never goes down".

## Connect

In Rovo, use the **Claims Counsel** agent; this skill and the tools are already attached.

From an external MCP client, an Atlassian admin first turns the tools on in Atlassian Administration under **Apps > Sites > (your site) > Connected apps > Substantiate > Tools**. Then add a remote HTTP MCP server named `substantiate` in your client, with this URL:

```
https://mcp.atlassian.com/forge/7bb1c16e-c0ac-4ba7-81fe-8d5c5afb91c2
```

Sign in with OAuth when the client asks, and pick the site. Tools run with your own Atlassian permissions. Some clients prefix tool names (for example `mcp__substantiate__check-claim`); the names below are the bare tool names.

## Tools

| Tool | Writes? | Use it to |
|---|---|---|
| `check-claim` | no | Check draft text before you show it to anyone. Pass the sentences as `claimText`. |
| `scan-page-claims` | no | Review a published or draft Confluence page by `pageId`. |
| `find-evidence` | no | Find Jira work and people (with their teams) who can prove a claim. |
| `link-evidence` | yes | Attach a Jira issue key or Confluence page id as evidence for a claim. |
| `request-substantiation` | yes | Create a Jira task asking the right owner for evidence. |

## Workflow while drafting

1. Write the draft.
2. Call `check-claim` with every sentence that contains a claim.
3. For each result:
   - `SUBSTANTIATED`: keep the claim as written.
   - `STALE`: tell the user the reason (for example the evidence is older than its validity window or was reopened) and either soften the claim or ask for fresh evidence.
   - `UNSUPPORTED`: rewrite the claim to something narrower you can support, or call `find-evidence` and tell the user who could substantiate it.
   - Results that can't clear include `fixes`: for each rule, the `evidence` that would prove it and a safer `wording`. Use them for your rewrite.
   - `highRisk: true` (generic environmental wording such as "eco-friendly"): replace it with a specific, measured statement.
4. Never present an unsupported claim as fact.

## Rules for write tools

- Always call `link-evidence` and `request-substantiation` with `confirm=false` first, show the preview, and call with `confirm=true` only after the human explicitly agrees.
- Do not guess issue keys, page ids or claim ids. Take them from earlier tool results.

## Reading results

Every action returns JSON with `ok`. If `ok` is false, report `error` and stop. Owner and evidence suggestions include `source`: `teamwork-graph` (from Atlassian Teamwork Graph collaboration data) or `rest-fallback` (from the page author, a Jira keyword search, or the owners' recent issues ranked by keyword when Jira's search index has not caught up). Mention the source when you recommend someone. Evidence candidates also carry `kind` (`jira` or `confluence`, the `key` being the issue key or page id) and a `trail`: the steps Teamwork Graph took from the page to the evidence. Show the trail so the user can judge the suggestion.

Substantiate is an evidence register, not legal advice.
