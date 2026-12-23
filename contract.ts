// The board kind (`jackdaw.jira-board.board`): a kanban board of Jira tickets and subtasks. Its state holds the two JQL
// queries that fill it (the board's own tickets, and subtasks of others' tickets), the Jira site's address, the tickets
// last synced from Jira and when. An Editor of a place may make one there. Data only: every facet imports it.
import {
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	int,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { jiraBoardPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The most tickets a board holds: a sync storing more is refused. */
export const TICKETS_MAX = 500;

/** The longest JQL query a board keeps. */
export const JQL_MAX = 4_000;

/** The longest Jira site address a board keeps. */
export const SITE_URL_MAX = 500;

/** A JQL query as a board keeps it. */
export const Jql = str({ max: JQL_MAX });

/** A Jira site address as a board keeps it. */
export const SiteAddress = str({ max: SITE_URL_MAX });

/** The JQL a new board starts with: the caller's unresolved tickets, epics left out. */
export const DEFAULT_MINE_JQL =
	"assignee = currentUser() AND resolution = Unresolved AND issuetype != Epic ORDER BY updated DESC";

/** The JQL a new board starts with: the caller's unresolved subtasks (on anyone's tickets). */
export const DEFAULT_SUBTASKS_JQL =
	"assignee = currentUser() AND issuetype in subTaskIssueTypes() AND resolution = Unresolved ORDER BY updated DESC";

/**
 * One ticket as a sync stores it: what a card shows. Every text is `""` when Jira gave none; `statusCategory` is
 * Jira's status category key (`new`, `indeterminate` or `done`), which tells the column; `parentKey` and
 * `parentSummary` name the ticket it is a subtask of (`""` for none).
 */
export const Ticket = obj({
	key: str({ min: 1, max: 100 }),
	summary: str({ max: 1_000 }),
	status: str({ max: 200 }),
	statusCategory: str({ max: 60 }),
	issueType: str({ max: 100 }),
	priority: str({ max: 100 }),
	assignee: str({ max: 200 }),
	updated: str({ max: 100 }),
	project: str({ max: 100 }),
	parentKey: str({ max: 100 }),
	parentSummary: str({ max: 1_000 }),
	isSubtask: bool(),
});

/** One ticket as a sync stores it (see `Ticket`). */
export type Ticket = Static<typeof Ticket>;

/** The tickets a board holds, in the order a sync stored them. */
export const Tickets = arr(Ticket, { max: TICKETS_MAX });

/** The chat session started for each ticket, by the ticket's key: its session's workspace id. */
export const SessionsMap = map(str());

/** A sync schedule as a board keeps it: a 5-field cron expression (minute hour day of month month day of week, local time); `""`: no scheduled sync. */
export const CronSchedule = str({ max: 200 });

/** The schedule a new board starts with: every 2 minutes, Monday to Friday, 8:00 to 17:58 (local time). */
export const DEFAULT_SYNC_SCHEDULE = "*/2 8-17 * * 1-5";

/** A board's columns, by Jira's status category key: To Do (`new`), In Progress (`indeterminate`), Done (`done`). */
export const Column = oneOf("new", "indeterminate", "done");

/** A board's column (see `Column`). */
export type Column = Static<typeof Column>;

/**
 * What a card dropped on another column asked for, as the move request's transcript entry carries it (`MoveRequested`):
 * the ticket's key and summary, the column it was in and the column it was dropped on.
 */
export type MoveRequestData = {
	readonly key: string;
	readonly summary: string;
	readonly from: Column;
	readonly to: Column;
};

/**
 * A card dropped on another column, placed in the session's transcript as the input the session's agent acts on: it
 * transitions the ticket in Jira, re-syncs the board and starts a chat session for the ticket.
 */
export const MoveRequested = jiraBoardPlugin.entry<MoveRequestData>("move-requested");

/** The board's one view (`jackdaw.jira-board.board`). */
export const BoardView = jiraBoardPlugin.view("board");

/** A Jira board: its queries, its site and the tickets last synced. */
export const BoardKind = jiraBoardPlugin.thing("board", {
	version: 1,
	make: { atLeast: editor },
	state: {
		/** The JQL for the board's own tickets. */
		mineJql: Jql,
		/** The JQL for subtasks of others' tickets. */
		subtasksJql: Jql,
		/** The Jira site's address as the last sync cached it from the Jira account: cards link with it; `""` before the first sync. */
		siteUrl: SiteAddress,
		/** The tickets the last sync stored. */
		tickets: Tickets,
		/** When the last sync stored them: milliseconds since the epoch, 0 before the first sync. */
		syncedAt: EpochMs,
		/** The chat session started for each ticket of the board, by the ticket's key: its session's workspace id. */
		sessions: SessionsMap,
		/** When the board syncs itself: a cron expression (see `CronSchedule`); `""`: never on a schedule. */
		syncSchedule: CronSchedule,
	},
	methods: {
		/** Changes the board's queries; only the fields given change. */
		setQueries: method(obj({ mineJql: opt(Jql), subtasksJql: opt(Jql) }), nul()),
		/** Sets the board's sync schedule: a cron expression checked as written; `""` turns the scheduled sync off. */
		setSchedule: method(obj({ schedule: str({ max: 200 }) }), nul()),
		/** Replaces the board's tickets with what a sync from Jira found; answers how many it stored. */
		storeTickets: method(obj({ tickets: Tickets, syncedAt: opt(EpochMs) }), obj({ count: int() })),
		/**
		 * Asks the session's agent to move ticket `key` to column `to`: the ticket transitions in Jira, the board is
		 * synced again and a chat session is started for it. Does nothing when the ticket is already in that column.
		 */
		requestMove: method(obj({ key: str({ min: 1, max: 100 }), to: Column }), nul()),
		/**
		 * Starts the chat session for ticket `key` once it moved to In Progress: a session in `workspace` (the place the
		 * ticket's work belongs, such as the project the board is in) named after the ticket, with an opening message about
		 * it. Answers the session already started for the ticket when there is one.
		 */
		startTicketSession: method(
			obj({ key: str({ min: 1, max: 100 }), workspace: WorkspaceId }),
			obj({ session: WorkspaceId }),
		),
		/** Syncs the board from Jira with the Jira account's email and API token: the two queries run, the tickets are stored; answers how many it stored. */
		sync: method(undefined, obj({ count: int() })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["mineJql", "subtasksJql", "siteUrl", "tickets", "syncedAt", "syncSchedule"],
			atLeast: viewer,
		},
		// A sync and a move: people at Participant and the sessions' agents (Participant on what comes from above).
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "storeTickets", "requestMove", "startTicketSession", "sync"],
			atLeast: participant,
		},
		// The board's settings: people at Editor; an agent never changes them.
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setQueries", "setSchedule"],
			atLeast: editor,
		},
	},
	input: obj({}),
});

/** A board's id: a thing of `BoardKind`. */
export type BoardId = IdOf<typeof BoardKind>;

/** A board's id's schema (see `BoardId`). */
export const BoardId = str<BoardId>();

/** The longest Atlassian account email a Jira account keeps. */
export const EMAIL_MAX = 200;

/** The longest Jira API token a Jira account takes. */
export const TOKEN_MAX = 1_000;

/** A Jira account's email: the username a Jira API token's Basic auth sends. */
export const AccountEmail = str({ max: EMAIL_MAX });

/** A Jira API token as it is handed over once: its value goes to Pi's vault, never to state. */
export const AccountToken = str({ min: 1, max: TOKEN_MAX });

/**
 * A Jira account at Pi: the Atlassian account email and Jira API token that the boards' sync and moves use. Seeded
 * once in Pi (fixed there): its email is state, its API token is kept encrypted in Pi's vault (`pi.secrets`), the
 * vault's token in a state member no tick gives. Edit (people, Editor) sets them; Read sees the email and whether a
 * token is kept, never the token.
 */
export const AccountKind = jiraBoardPlugin.thing("account", {
	version: 1,
	seed: { name: "Jira account", input: {} },
	state: {
		/** The Atlassian account's email. */
		email: AccountEmail,
		/** The Jira site's address (`https://<site>.atlassian.net`), `""` until set: the REST API's base. */
		siteUrl: SiteAddress,
		/** Whether an API token is kept (its value is in Pi's vault, never here). */
		hasToken: bool(),
		/** The vault's token for the kept API token: `""` while there is none. An opaque reference, not the secret. */
		vaultToken: str({ max: 200 }),
	},
	methods: {
		/** Sets the account's email, site address and, when given, its API token (kept encrypted in Pi's vault). */
		setCredentials: method(
			obj({ email: opt(AccountEmail), siteUrl: opt(SiteAddress), token: opt(AccountToken) }),
			nul(),
		),
		/** Removes the API token kept for the account. Safe to repeat. */
		clearToken: method(undefined, nul()),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["email", "siteUrl", "hasToken", "vaultToken"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setCredentials", "clearToken"],
			atLeast: editor,
		},
	},
	input: obj({}),
});

/** The Jira account's id: a thing of `AccountKind`. */
export type AccountId = IdOf<typeof AccountKind>;

/** The Jira account's id's schema (see `AccountId`). */
export const AccountId = str<AccountId>();
