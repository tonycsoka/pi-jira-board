// The chat session started for a ticket moved to In Progress (`BoardKind.startTicketSession`): a session workspace in
// the place given (the project the board's session sits in), named "<KEY> · <summary>", made once per ticket (the
// board keeps each ticket's session in `sessions`). Its worker gets an opening input naming the ticket, from the
// plugin, through the sessions plugin's `SessionControl` (which alone admits the server). Server code is no party, so
// making the session is the plugin's own act (`by` the plugin), not a person's or an agent's.
import {
	type Ctx,
	type Host,
	invalid,
	type PiRoamPrincipal,
	sessionOf,
	until,
	type Watchable,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { BoardId, Ticket } from "./contract.ts";
import { messages } from "./messages.ts";
import { jiraBoardPlugin } from "./plugin.ts";

/** The longest session name a ticket's session takes (a workspace name's bound). */
const NAME_MAX = 200;

/** Where a ticket's chat session starts and what it reads: the board as its caller sees it. */
export type TicketSessionTarget = {
	/** The server's host: the opening input is delivered as the server, which alone `SessionControl` admits. */
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
	readonly board: BoardId;
	/** The board's tickets (live). */
	readonly tickets: () => readonly Ticket[];
	/** The sessions already started for tickets, by key (live). */
	readonly sessions: () => Readonly<Record<string, string>>;
	/** Records the session started for ticket `key`. */
	readonly remember: (key: string, session: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
	/** Forgets the session recorded for ticket `key` (it is gone: deleted or archived). */
	readonly forget: (key: string, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
	/** The board's Jira site address (live). */
	readonly siteUrl: () => string;
	/** What the caller gets where they see the board (`Gives`' answers): its name. */
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number; readonly name: string }>>>;
};

/**
 * Starts the chat session for ticket `key` in `workspace`, or answers the session already started for it. A recorded
 * session that is gone (deleted, or archived — nothing to revive) is forgotten and a new one started. Refused for a
 * ticket not on the board.
 */
export async function startSessionFor(
	{ host, board, tickets, sessions, remember, forget, siteUrl, given }: TicketSessionTarget,
	{ key, workspace }: { readonly key: string; readonly workspace: WorkspaceId },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ session: WorkspaceId }> {
	const ticket = tickets().find((one) => one.key === key);
	if (ticket === undefined) {
		throw invalid("args", `jackdaw.jira-board: no ticket ${key} on board ${board}`, {
			message: messages.message("noTicket"),
		});
	}
	const existing = sessions()[key];
	if (existing !== undefined) {
		if (await alive(host, existing as WorkspaceId, ctx)) return { session: existing as WorkspaceId };
		await forget(key, ctx);
	}
	const things = await ctx.get(Things, {});
	const made = await makeWorkspace(
		things,
		SessionWorkspace,
		{ workspace, name: sessionName(ticket), input: {}, by: { kind: "plugin", plugin: jiraBoardPlugin.name } },
		ctx,
	);
	const session = sessionOf(made.workspace);
	await remember(key, session, ctx);
	const answers = await until(given, () => true, ctx);
	const answer = Object.hasOwn(answers, board) ? answers[board] : undefined;
	await host.root(
		async (root) =>
			(await root.get(SessionControl, { session })).send(
				{
					text: openingText(answer?.name ?? "Jira board", ticket, siteUrl()),
					author: { kind: "plugin", plugin: jiraBoardPlugin.name, name: "Jira board" },
					requestId: `${board}:${key}:open`,
					whenBusy: "followUp",
				},
				root,
			),
		ctx,
	);
	return { session };
}

/** Whether a recorded session still exists, seen as the server: a deleted (or archived) one does not. */
async function alive(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	session: WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	return host.root(async (root) => {
		try {
			const ref = await root.get(Workspace, { workspace: session });
			return ref.info.value.present;
		} catch {
			return false;
		}
	}, ctx);
}

/** The session's name: the ticket's key and summary, within a workspace name's bound. */
function sessionName(ticket: Ticket): string {
	const name = `${ticket.key} · ${ticket.summary}`;
	return name.length > NAME_MAX ? name.slice(0, NAME_MAX) : name;
}

/** What the new session's agent reads: the ticket, its link when the board knows its site, and why the session is here. */
function openingText(boardName: string, ticket: Ticket, siteUrl: string): string {
	const base = siteUrl.replace(/\/+$/, "");
	const url = base === "" ? "" : `${base}/browse/${ticket.key}`;
	const lines = [`Jira ticket ${ticket.key}: ${ticket.summary}`];
	if (url !== "") lines.push(url);
	lines.push("", `This session is for the ticket, moved to In Progress on the Jira board "${boardName}".`);
	return lines.join("\n");
}
