// A board's sync from Jira with the Jira account's credentials: the two JQL queries run, the issues become tickets
// merged by key (a later ticket for a key replaces an earlier one, so a subtask's parent facts come along).
import type { Ticket } from "./contract.ts";
import { type JiraAuth, type JiraFetch, searchIssues, ticketOf } from "./jira-rest.ts";

/** The board's tickets now: both queries run, merged by key; an issue without a key is left out. */
export async function collectTickets(
	auth: JiraAuth,
	mineJql: string,
	subtasksJql: string,
	fetchImpl: JiraFetch = fetch,
): Promise<Ticket[]> {
	const [mine, subtasks] = await Promise.all([
		searchIssues(auth, mineJql, fetchImpl),
		searchIssues(auth, subtasksJql, fetchImpl),
	]);
	const byKey = new Map<string, Ticket>();
	for (const issue of [...mine, ...subtasks]) {
		const ticket = ticketOf(issue);
		if (ticket.key !== "") byKey.set(ticket.key, ticket);
	}
	return [...byKey.values()];
}
