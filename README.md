# Jira board

A kanban board of your Jira tickets and subtasks, shown inside Pi Roam. Cards come from Jira Cloud's REST API with
your Atlassian account email and API token (kept encrypted in Pi's vault). Dragging a card moves the ticket in Jira,
re-syncs the board and, into In Progress, starts a chat session for the ticket — all on the server, with no agent in the
loop.

![The Jira board in Pi Roam](docs/board.png)

## What it adds

- **Jira board** (kind `jackdaw.jira-board.board`): a thing living in a place (a session, a project, Global). It holds two
  JQL queries — `mineJql` (your unresolved tickets) and `subtasksJql` (subtasks of others' tickets) — the Jira site's
  address as cached from the Jira account at each sync (for card links only), the tickets the last sync stored, when it last synced, and the chat session started for each ticket. An
  Editor of a place makes one there (people from the place's **Settings → + New**; agents with the `make` tool in a
  session they are Editor of).
- **The view** (`jackdaw.jira-board.board`): three columns by Jira's status category — **To Do** (`new`), **In
  Progress** (`indeterminate`), **Done** (`done`); a ticket of an unknown category sits in To Do. A card shows the
  key (a link to `<siteUrl>/browse/<KEY>` when the board knows its site), type · status, summary, a parent line for
  subtasks, priority and assignee. The header shows the ticket count, when it last synced and a **Sync now** button.
  Epics are left out. A subtask is shown only while its parent is not on the board. Cards drag from one column to
  another for anyone with Write on the board (mouse/trackpad; no touch drag yet).
- **Sync now**: the board's `sync` method runs both JQL queries on Jira with the Jira account's credentials and stores
  the tickets; the server stamps `syncedAt`.
- **Scheduled sync**: each board carries `syncSchedule`, a 5-field cron expression in local time (default
  `*/2 8-17 * * 1-5`: every 2 minutes, Monday to Friday, 8:00 to 17:58; `""` turns it off). The plugin's server
  keeps one row per board (`scheduler.ts`) and a loop that, once a minute, syncs every board whose expression matches
  the current minute, as the server (`host.root`, so nobody's roles are needed); a failed sync is reported in the log
  and the loop goes on.
- **Drag and drop a card**: `requestMove({ key, to })` transitions the issue in Jira to a status of the target
  column's category (the transition is picked from the issue's workflow transitions by the target status category),
  re-syncs the board, and when the card moves **into In Progress** starts the ticket's chat session — once per ticket:
  named `<KEY> · <summary>` in the project holding the board's session, with an opening message naming the ticket and
  its link. A session the person deleted is noticed and replaced. Refusals (no credentials, no workflow transition,
  Jira's HTTP error) show on the board's error line.
- **Jira account** (kind `jackdaw.jira-board.account`): one seeded thing at Pi ("Jira account"), fixed there, holding the
  Atlassian account **email**, the Jira **site address** and the **API token**. The token is typed into a masked field
  in the account's Settings and stored encrypted in Pi's vault (`pi.secrets`, tied to the account thing): never in
  state, the page, logs, prompts or an agent's context — server code reads it only inside `withSecret`'s callback to
  build the Basic auth header. A vault reference is kept in the account's state (`vaultToken`).

## Setup

1. Create a Jira API token at id.atlassian.com → Security → API tokens.
2. In Pi: **Settings → Things → Jira account** and fill in your Atlassian account email, the Jira site address
   (`https://<your-site>.atlassian.net`) and the API token (masked field; saves on blur). **Remove token** takes it out
   of the vault again.
3. Open a Jira board (or make one: the place's **Settings → + New → Jira board**, or ask an agent to make one in its
   session) and press **Sync now**.

## Settings

A board's Settings part edits its two JQL queries and its sync schedule (people with Edit on the board; agents never). The
site address is not the board's: it lives on the Jira account, and each sync copies it onto the board for card links:

- `mineJql` default: `assignee = currentUser() AND resolution = Unresolved AND issuetype != Epic ORDER BY updated DESC`
- `subtasksJql` default: `assignee = currentUser() AND issuetype in subTaskIssueTypes() AND resolution = Unresolved ORDER BY updated DESC`
- `syncSchedule` default: `*/2 8-17 * * 1-5` — 5-field cron (minute hour day-of-month month day-of-week, local time:
  `*`, numbers, ranges `a-b`, lists `a,b` and `/n` steps; weekdays 0–7 with 0 and 7 Sunday; both day fields
  restricted match either; `""` = no scheduled sync). An invalid expression is refused on save.

The Jira account's Settings part edits the email, site address and API token (Edit on the account: the owner).

## Roles and ticks

| Tick | Rung | Gives |
| --- | --- | --- |
| Read | Viewer | the board's queries, site, tickets, sync time, schedule |
| Write | Participant | Read, `sync`, `storeTickets`, `requestMove`, `startTicketSession` |
| Edit | People at Editor | Read, `setQueries`, `setSchedule` |

A session's agents are Participants on things from above, so they can sync and move; they never change queries.
The account's Read gives email, site address, whether a token is kept and the vault reference; Edit (people at Editor)
gives `setCredentials` and `clearToken`.

## For agents

The board kind's tools are under `jackdaw__jira_board__board`: `make`, `read`, `sync`, `store` and `start_session`.
See the namespace's instructions (`api("jackdaw__jira_board__board")`) and `docs/agents.md`. Drops and the Sync button act
on the server directly; no message reaches an agent for them.

## How it is built

| File | What it does |
| --- | --- |
| `contract.ts` | kinds and schemas: `BoardKind`, `AccountKind`, `Ticket`, `Column`, the entry `MoveRequested` |
| `plugin.ts` | the plugin's name maker (`jackdaw.jira-board`) |
| `messages.ts` | English and German texts |
| `server.ts` | kinds on the server: per-board values, `sync`, `requestMove`, `startTicketSession`; the account's email, site and API token in the vault |
| `jira-account.ts` | reads the account's credentials as the server (`host.root`) and the token from the vault |
| `jira-rest.ts` | Jira Cloud REST: search (`/rest/api/3/search/jql`, paged by `nextPageToken`), transitions, transition |
| `jira-sync.ts` | runs both queries and merges the issues into tickets by key |
| `move-request.ts` | `columnOf`, column words, `sessionPlace` (the project a ticket's session goes in) |
| `ticket-session.ts` | starts (or answers) a ticket's chat session, checks a recorded one still exists, sends the opening input through `SessionControl` |
| `worker.ts` | the agents' tools and the namespace instructions |
| `web.tsx` | the board view, its Sync button and drag & drop, the move entry renderer |
| `board-settings.tsx` | the board's Settings part (the two queries, the sync schedule) |
| `cron.ts` | the small 5-field cron parser: validation and whether a minute matches |
| `scheduler.ts` | the boards' schedule rows and the minute loop that syncs the due boards as the server |
| `account-settings.tsx` | the Jira account's Settings part (email, site, masked token) |
| `board.module.css` | the view's and settings' styles (Elanor tokens) |

Data: every board field is one value per board (base-stored, retired with the board); the chat sessions per ticket are
a map on the board; the Jira account's fields are values of the seeded account thing; the API token lives in Pi's
vault. The plugin requires `pi.secrets`.

## Limits

- Jira Cloud only (Basic auth with email + API token); no OAuth browser sign-in and no Jira Server/DC support.
- The default queries return unresolved tickets only, so a ticket moved to Done leaves the board unless you loosen the
  JQL (for example add `OR resolved >= -14d`).
- Drag & drop is desktop pointer-based (no touch drag / no Move menu yet).
- Scheduled syncs run at minute resolution in the server's local time; a sync missed while the Pi is off runs at the next
  matching minute.

## Development

`npm run check` (tsc, Biome, `pi-roam plugin check`), `npm test` (server and unit tests), `npm run test:page` (page
stand-ins), `npm run format` (Pi Roam's formatting). Node 26.15.1 or newer (Pi's runtime node). `@earendil-works/pi-roam`
is a devDependency (1.11.0) and a peer (`^1.10.0`).

## AI disclaimer

This plugin was written with the help of an AI coding agent (Pi, running in Pi Roam), under human direction and review.
It is provided as is, without warranty of any kind: check the code before trusting it with your Jira credentials, and
remember that it changes issues in your Jira — transitions, and what the plugin stores — on your behalf.
