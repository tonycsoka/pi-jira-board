// The jira-board plugin on a session's worker: the board kind's tools for the agents. A board's tickets arrive by a
// sync: the agent reads the board's JQL queries, asks the Atlassian MCP server (`mcp__atlassian`) for the matching
// issues, maps them to tickets and stores them. Nothing comes back to the agent on its own: the kind has no prompt
// section.
//
// Showing a board to a person is the things tools' `open`; removing one, their `remove`.

import {
	agentTool,
	defineFacet,
	EpochMs,
	int,
	obj,
	opt,
	str,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { BoardId, BoardKind, Jql, SiteAddress, TICKETS_MAX, Tickets } from "./contract.ts";

/** The open tool's installed name: a board shows beside the transcript through it. */
const OPEN = agentTool(Workspace.name, "open");

export default defineFacet((_host, self) => {
	thingTools(self, BoardKind, {
		description: "Jira boards: kanban boards of Jira tickets and subtasks, filled from Jira through an MCP server.",
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [make(here), read(), store(), sync(), startSession()],
	});
});

/** How to use the tools, on demand (`api("jackdaw__jira_board__board")`). */
const INSTRUCTIONS = [
	"A board (kind jackdaw.jira-board.board) holds two JQL queries: mineJql (the person's own tickets) and subtasksJql " +
		"(subtasks of others' tickets); the Jira site's address (siteUrl); the tickets the last sync stored " +
		"(tickets, syncedAt); and the chat session started for each ticket (sessions, by ticket key). Find a board " +
		'with pi__things__workspace__things({ kind: "jackdaw__jira_board__board" }); show it with pi__things__workspace__open. ' +
		"People edit queries and site in the board's Settings; agents never do.",
	"read({ board }) answers the queries, site, syncedAt and the tickets: each ticket has key, summary, status, " +
		'statusCategory (new, indeterminate, done, or ""), issueType, priority, assignee, updated, project, ' +
		"parentKey, parentSummary and isSubtask.",
	"make({ name, workspace? }) makes an empty board in your session, or in a place you are Editor of; answers " +
		"{ board }. Its default queries are the person's unresolved tickets and their unresolved subtasks.",
	"sync({ board }) syncs the board from Jira with the Jira account's credentials (the Jira REST API, not the MCP " +
		"server): both queries run, the tickets are stored and syncedAt stamped; answers { count }. Call it when a " +
		"person asks you to refresh the board; the board's Sync now button calls the same on the server.",
	"store({ board, tickets, siteUrl? }) replaces the board's tickets with ones you mapped yourself (at most 500; the " +
		"server stamps syncedAt now). Only needed when you fetched issues another way, e.g. the Atlassian MCP " +
		'server\'s searchJiraIssuesUsingJql with view "full" and fields summary, status, assignee, priority, ' +
		"issuetype, updated, parent, project: map each issue to key, summary, status.name, status.statusCategory.key, " +
		"issuetype.name, priority.name, assignee.displayName, updated, project.key, parent.key, parent.fields.summary " +
		'("" when none) and isSubtask (issuetype.hierarchyLevel < 0 or issuetype.subtask); "" for any value ' +
		"Jira gave none of. Merge both queries' tickets by key before storing.",
	"start_session({ board, key, workspace }) starts, or answers, the chat session for ticket key: a session in " +
		"workspace (the project holding this session) named <KEY> · <summary>, with an opening message naming the " +
		"ticket and its link. Call it when a person asks you to start a ticket's chat session. A session already " +
		"started for the ticket is reused; one the person deleted is noticed and replaced.",
	"Syncing and dropping cards run on the server without you: a card dropped on another column moves the ticket in " +
		"Jira (a transition landing in the target column's status category), re-syncs the board and, into In " +
		"Progress, starts the ticket's chat session. No message about a drop reaches you — do not act on drops. The " +
		"view shows three columns by statusCategory, leaves epics out, and shows a subtask only while its parent is " +
		"not on the board.",
	"Credentials (account email, Jira site address, API token) live in the seeded Jira account thing and Pi's " +
		"vault: agents can neither read nor set them. When they are missing, sync and drops refuse saying so — tell " +
		"the person to fill them in under Settings → Things → Jira account. Drops and sync need Write on the board " +
		"(Participant); a Viewer can only read.",
].join("\n");

/** Where a board's id comes from, as the tools' descriptions say it. */
const BOARD_FROM = `\`board\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** `make`: a board in the session or at `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			"Makes an empty Jira board in your session, or in a place (" +
			WORKSPACE_FROM +
			"): its default queries are your unresolved tickets and your unresolved subtasks. Answers `{ board }`; " +
			`show it with ${OPEN}, fill it with store. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }) }),
		structuredOutputSchema: obj({ board: BoardId }),
		execute: async ({ workspace, name }, _api, context) =>
			answered({
				board: await chord((ctx) => makeAsAgents(here, workspace, BoardKind, { name, input: {} }, ctx), context),
			}),
	});
}

/** The board's queries, site, sync time and tickets as `read` answers them. */
const BoardReading = obj({
	mineJql: Jql,
	subtasksJql: Jql,
	siteUrl: SiteAddress,
	syncedAt: EpochMs,
	tickets: Tickets,
});

/** `read`: a board's queries, site, sync time and tickets as JSON. */
function read() {
	return defineTool({
		name: "read",
		description:
			`Reads a Jira board (${BOARD_FROM}): its JQL queries (\`mineJql\`, \`subtasksJql\`), its Jira site ` +
			"(`siteUrl`), when it last synced (`syncedAt`) and the tickets stored (`tickets`).",
		parameters: obj({ board: BoardId }),
		structuredOutputSchema: BoardReading,
		replay: "safe",
		execute: async ({ board }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ref = await getThingWith(BoardKind, board, "read", ctx);
					return {
						mineJql: ref.mineJql.value,
						subtasksJql: ref.subtasksJql.value,
						siteUrl: ref.siteUrl.value,
						syncedAt: ref.syncedAt.value,
						tickets: ref.tickets.value,
					};
				}, context),
			),
	});
}

/** `store`: the tickets a sync found, replacing the board's. */
function store() {
	return defineTool({
		name: "store",
		description:
			`Stores the tickets a sync from Jira found in a board you may sync (${BOARD_FROM}), replacing the tickets it ` +
			`held: \`tickets\` mapped from Jira's issues as the namespace's instructions say, at most ${TICKETS_MAX}. ` +
			"`siteUrl` sets the board's Jira site address when given; the server stamps `syncedAt` now. Answers " +
			"`{ count }`: how many tickets it stored.",
		parameters: obj({ board: BoardId, tickets: Tickets, siteUrl: opt(SiteAddress) }),
		structuredOutputSchema: obj({ count: int() }),
		execute: async ({ board, tickets, siteUrl }, _api, context) =>
			answered(
				await chord(
					(ctx) =>
						getThingWith(BoardKind, board, "write", ctx).then((ref) =>
							ref.storeTickets(siteUrl === undefined ? { tickets } : { tickets, siteUrl }, ctx),
						),
					context,
				),
			),
	});
}

/** `start_session`: the chat session for a ticket moved to In Progress, in the project given. */
function startSession() {
	return defineTool({
		name: "start-session",
		description:
			`Starts (or answers the one already started for) the chat session for ticket \`key\` of a board ` +
			`(${BOARD_FROM}) once the ticket moved to In Progress in Jira: a session in \`workspace\` (${WORKSPACE_FROM}; the ` +
			"project the board's session is in), named after the ticket, with an opening message about it. Answers " +
			"`{ session }`: the session's workspace id.",
		parameters: obj({ board: BoardId, key: str({ min: 1, max: 100 }), workspace: WorkspaceId }),
		structuredOutputSchema: obj({ session: WorkspaceId }),
		execute: async ({ board, key, workspace }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(BoardKind, board, "write", ctx)).startTicketSession({ key, workspace }, ctx),
					context,
				),
			),
	});
}

/** `sync`: the board's tickets fetched from Jira with the Jira account's credentials. */
function sync() {
	return defineTool({
		name: "sync",
		description:
			"Syncs a board from Jira with the Jira account's credentials: both JQL queries run and the tickets are " +
			`stored (${BOARD_FROM}), stamped syncedAt; answers \`{ count }\`. The Sync button on the board calls the same.`,
		parameters: obj({ board: BoardId }),
		structuredOutputSchema: obj({ count: int() }),
		execute: async ({ board }, _api, context) =>
			answered(await chord(async (ctx) => (await getThingWith(BoardKind, board, "write", ctx)).sync(ctx), context)),
	});
}
