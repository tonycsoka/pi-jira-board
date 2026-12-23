# Using the Jira board as an agent

The board is a thing of kind `jackdaw.jira-board.board`; its tools live in the code-mode namespace
`jackdaw__jira_board__board` (`api("jackdaw__jira_board__board")` shows them with their signatures). Find a board with
`pi__things__workspace__things({ kind: "jackdaw__jira_board__board" })` — your session's own boards and those coming
down from above — and show one to a person with `pi__things__workspace__open`.

## What a board holds

- `mineJql` — the JQL for the person's own tickets (default: `assignee = currentUser() AND resolution = Unresolved AND
  issuetype != Epic ORDER BY updated DESC`).
- `subtasksJql` — the JQL for subtasks of others' tickets (default: `assignee = currentUser() AND issuetype in
  subTaskIssueTypes() AND resolution = Unresolved ORDER BY updated DESC`).
- `siteUrl` — the Jira site's address cached from the Jira account by the last sync (card links use it); `tickets` — the
  tickets the last sync stored; `syncSchedule` — the board's cron expression for scheduled syncs (`""`: none); `syncedAt` — when (epoch ms,
  0 before the first sync).

People edit the two queries and the sync schedule in the board's Settings; agents never do.

## Tools

- `make({ name, workspace? })` — makes an empty board in your session, or in a place you are Editor of. Answers
  `{ board }`.
- `read({ board })` — the board's queries, site, `syncedAt` and `tickets` (each ticket: `key`, `summary`,
  `status`, `statusCategory` (`new`, `indeterminate`, `done`, or `""`), `issueType`, `priority`, `assignee`,
  `updated`, `project`, `parentKey`, `parentSummary`, `isSubtask`).
- `sync({ board })` — syncs the board from Jira with the Jira account's credentials (the REST API, not the MCP
  server): both JQLs run, the tickets are stored and `syncedAt` stamped; answers `{ count }`. This is what the
  board's **Sync now** button calls. Use it when a person asks you to refresh the board.
- `store({ board, tickets })` — replaces the board's tickets with ones you mapped yourself (at most 500;
  the server stamps `syncedAt`). Only needed when you fetched from Jira another way (the Atlassian MCP server's
  `searchJiraIssuesUsingJql`): map each issue with `view: "full"` and fields summary, status, assignee, priority,
  issuetype, updated, parent, project to a ticket: `key`, `summary`, `status.name`, `status.statusCategory.key`,
  `issuetype.name`, `priority.name`, `assignee.displayName`, `updated`, `project.key`, `parent.key`,
  `parent.fields.summary` ("" when none), `isSubtask` (`issuetype.hierarchyLevel < 0` or `issuetype.subtask`); ""
  for any value Jira gave none of. Merge both queries' tickets by key before storing.
- `start_session({ board, key, workspace })` — starts, or answers, the chat session for ticket `key`: a session in
  `workspace` (the project holding this session) named `<KEY> · <summary>` with an opening message naming the ticket
  and its link. Call it when a person asks you to start a ticket's chat session; a move into In Progress starts it by
  itself (below). A session already started for the ticket is reused; one the person deleted is noticed and replaced.

## What happens without you

- **Scheduled sync** runs on the server: a loop syncs each board whose `syncSchedule` cron matches the current minute
  (local time), like a Sync now; a failure is only logged.
- **Sync now** on the board and **dropping a card on another column** run on the server, not through an agent: a drop
  moves the ticket in Jira (a transition landing in the target column's status category), re-syncs the board and,
  into In Progress, starts the ticket's chat session. No message about a drop reaches you — do not act on drops.
- The board shows three columns by `statusCategory`; epics are left out of the view, and a subtask is shown only while
  its parent is not on the board.

## Notes

- Credentials (the account email, the site address and the API token) live in the seeded **Jira account** thing
  (`jackdaw.jira-board.account`) and Pi's vault; agents can neither read nor set them. When they are missing, `sync`
  and drops refuse with words saying so — tell the person to fill them in under Settings → Things → Jira account.
- Drops and `sync` need Write on the board (a Participant); a Viewer can only `read`.
