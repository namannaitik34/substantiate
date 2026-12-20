# Privacy Policy: Substantiate

_Last updated: 16 December 2026_

Substantiate ("the app") is a Forge app for Atlassian Confluence and Jira Cloud. This policy explains what data the app processes, where it is stored and who can see it.

## Summary
- The app **runs entirely on Atlassian's Forge platform**. It has no servers of its own, makes no calls outside Atlassian, and sends nothing to any AI or LLM provider.
- It stores a small **claim ledger** in Forge app storage inside your Atlassian site.
- Every read and write of your Confluence and Jira content happens **as the signed-in user**, with that user's permissions.
- The developer has no access to your content.

## What the app processes

| Data | Source | Why | Stored? |
|---|---|---|---|
| Confluence page content (storage format) | Page you scan | To find claims | No. Read at scan time and discarded |
| Claim sentences, claim types, page id, page title, page version | Extracted from scanned pages | Claim ledger, dashboard | Yes, in Forge app storage |
| Evidence references (Jira issue keys, Confluence page ids), their titles at link time, validity window | Users who link evidence | Evidence ledger | Yes, in Forge app storage |
| Atlassian account ids of users who link evidence or clear a page | Forge invocation context | Attribution and clearance receipts | Yes, in Forge app storage |
| Written justifications for high-risk claims | Reviewers | Audit trail | Yes, in Forge app storage |
| Jira issue status, resolution date, summary; Confluence page status | Jira/Confluence APIs, as the user | Deciding whether evidence is valid | No. Read live at each check |
| Page contributors, their teams, their recent Jira work | Atlassian Teamwork Graph, as the user | Suggesting who can substantiate a claim | No |
| User display names | Jira user API, as the user | Showing suggested owners | No |

The app does not collect email addresses, IP addresses, device data or analytics events of its own. Atlassian's platform may log app invocations as described in Atlassian's own policies.

## Where data is stored
- All stored data lives in **Forge app storage (KVS)**, which Atlassian hosts in your site's data residency location.
- Nothing is copied outside Atlassian.
- The app qualifies for Atlassian's **Runs on Atlassian** programme.

## Who can see it
- **Atlassian permissions apply.** The app reads Confluence and Jira as the invoking user, so it never shows a page, issue or Teamwork Graph result the user couldn't open directly.
- **Ledger results are filtered too.** Claims, page titles and clearance receipts are only returned for pages the user can view in Confluence.
- **Writes require view access.** Any user who can view a page can link evidence to its claims, add a justification and clear the page. Each such action records the user's account id.
- **Tool calls.** When an admin enables the app's tools for MCP clients, those clients act with the signed-in user's Atlassian permissions through Atlassian's OAuth flow. The same rules apply.

## Retention and deletion
- **Uninstall:** stored data is kept until the app is uninstalled. Atlassian then deletes the app's storage according to its Forge data-retention policy.
- **Ledger edits:** stored evidence links and justifications can be removed by deleting the claim from the page and re-scanning. Clearance receipts are retained as an audit trail until uninstall.
- **Personal data:** account ids are Atlassian identifiers. Atlassian's personal-data reporting for Forge apps applies; on a closure request for an account, the developer will remove that account id from stored records.

## Sample data
The **Load sample workspace** button creates one Confluence page and five Jira issues in your site, as the user who clicks it, labelled `substantiate-sample`. You can delete them like any other content.

## Children
The app is a business tool and is not directed at children.

## Changes
Material changes to this policy will be noted in the app listing and in this file.

## Contact
Questions or data requests: open an issue at https://github.com/namannaitik34/substantiate/issues.
