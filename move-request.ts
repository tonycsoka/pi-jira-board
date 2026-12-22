// A card dropped on another column (`BoardKind.requestMove`): the server moves the ticket in Jira itself — a Jira
// transition landing in the column's status category, the board synced again with the Jira account's credentials and,
// moving into In Progress, the chat session started for the ticket — all in one call; no agent is asked. Where the
// chat session goes: the place the board is seen from when it is no session, else its parent (the project holding the
// session), the session itself when it has no parent.
import { type Ctx, type KindName, type PiRoamPrincipal, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Column, Ticket } from "./contract.ts";

/** The column a ticket sits in: its Jira status category; an unknown category is the first column. */
export function columnOf(ticket: Pick<Ticket, "statusCategory">): Column {
	return ticket.statusCategory === "indeterminate" || ticket.statusCategory === "done" ? ticket.statusCategory : "new";
}

/** The columns' names in words, as refusals say them. */
export const COLUMN_WORDS: Record<Column, string> = { new: "To Do", indeterminate: "In Progress", done: "Done" };

/**
 * The place a ticket's chat session goes: the workspace the board is seen from when it is no session, else its parent
 * (the project holding the session); the session itself when it has no parent.
 */
export async function sessionPlace(
	runtime: { readonly value: ServerRuntime },
	workspace: WorkspaceId,
	kind: KindName | null,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<WorkspaceId> {
	if (kind !== SessionWorkspace.name) return workspace;
	return runtime.value.host.root(async (root) => {
		const ref = await root.get(Workspace, { workspace });
		return ref.info.value.parent ?? workspace;
	}, ctx);
}
