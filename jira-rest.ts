// Jira Cloud's REST API, as the plugin's server code calls it: search (the `/rest/api/3/search/jql` endpoint, paged by
// `nextPageToken`), an issue's transitions and performing one. Basic auth with the Jira account's email and API
// token. The fetch is a parameter so tests play Jira without the network.
import { invalid } from "@earendil-works/pi-roam/v1";
import type { Column, Ticket } from "./contract.ts";

/** Where and as whom Jira is called: the site's address, the account's email and its API token. */
export type JiraAuth = { readonly siteUrl: string; readonly email: string; readonly token: string };

/** `fetch`, or a stand-in in tests. */
export type JiraFetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The fields a sync asks for: what a card shows. */
export const TICKET_FIELDS = ["summary", "status", "assignee", "priority", "issuetype", "updated", "parent", "project"];

/** One Jira issue as the REST API answers it: the parts a sync reads. */
export type JiraIssue = {
	readonly key?: string;
	readonly fields?: {
		readonly summary?: string;
		readonly status?: { readonly name?: string; readonly statusCategory?: { readonly key?: string } };
		readonly assignee?: { readonly displayName?: string } | null;
		readonly priority?: { readonly name?: string } | null;
		readonly issuetype?: { readonly name?: string; readonly subtask?: boolean; readonly hierarchyLevel?: number };
		readonly updated?: string;
		readonly project?: { readonly key?: string };
		readonly parent?: { readonly key?: string; readonly fields?: { readonly summary?: string } };
	};
};

/** One ticket as a sync stores it, from a Jira issue: texts Jira gave none of are `""`. */
export function ticketOf(issue: JiraIssue): Ticket {
	const f = issue.fields ?? {};
	return {
		key: issue.key ?? "",
		summary: f.summary ?? "",
		status: f.status?.name ?? "",
		statusCategory: f.status?.statusCategory?.key ?? "",
		issueType: f.issuetype?.name ?? "",
		priority: f.priority?.name ?? "",
		assignee: f.assignee?.displayName ?? "",
		updated: f.updated ?? "",
		project: f.project?.key ?? "",
		parentKey: f.parent?.key ?? "",
		parentSummary: f.parent?.fields?.summary ?? "",
		isSubtask: f.issuetype?.subtask === true || (f.issuetype?.hierarchyLevel ?? 0) < 0,
	};
}

/** One request to Jira: `path` on the site's address, Basic auth; Jira's refusal thrown in words. */
async function request(auth: JiraAuth, path: string, init: RequestInit, fetchImpl: JiraFetch): Promise<Response> {
	const base = auth.siteUrl.replace(/\/+$/, "");
	const authorization = `Basic ${Buffer.from(`${auth.email}:${auth.token}`).toString("base64")}`;
	const headers: Record<string, string> = {
		accept: "application/json",
		authorization,
		...(init.body === undefined ? {} : { "content-type": "application/json" }),
	};
	const response = await fetchImpl(`${base}${path}`, { ...init, headers });
	if (!response.ok) {
		const detail = (await response.text().catch(() => "")).slice(0, 500);
		throw invalid(
			"args",
			`jackdaw.jira-board: Jira answered ${response.status} ${response.statusText}${detail === "" ? "" : ` — ${detail}`}`,
		);
	}
	return response;
}

/** Every issue `jql` matches, a page at a time (`nextPageToken`), with `TICKET_FIELDS`. */
export async function searchIssues(auth: JiraAuth, jql: string, fetchImpl: JiraFetch = fetch): Promise<JiraIssue[]> {
	const out: JiraIssue[] = [];
	let nextPageToken: string | undefined;
	for (let page = 0; page < 50; page++) {
		const body = JSON.stringify({
			jql,
			fields: TICKET_FIELDS,
			maxResults: 100,
			...(nextPageToken === undefined ? {} : { nextPageToken }),
		});
		const response = await request(auth, "/rest/api/3/search/jql", { method: "POST", body }, fetchImpl);
		const data = (await response.json()) as { issues?: JiraIssue[]; nextPageToken?: string; isLast?: boolean };
		out.push(...(data.issues ?? []));
		if (data.isLast === true || data.nextPageToken === undefined || data.nextPageToken === "") break;
		nextPageToken = data.nextPageToken;
	}
	return out;
}

/** One transition an issue's workflow offers now: its id, its own name and the status it leads to. */
export type JiraTransition = {
	readonly id?: string;
	readonly name?: string;
	readonly to?: { readonly name?: string; readonly statusCategory?: { readonly key?: string } };
};

/** The transitions the issue's workflow offers now. */
export async function listTransitions(
	auth: JiraAuth,
	key: string,
	fetchImpl: JiraFetch = fetch,
): Promise<JiraTransition[]> {
	const response = await request(
		auth,
		`/rest/api/3/issue/${encodeURIComponent(key)}/transitions`,
		{ method: "GET" },
		fetchImpl,
	);
	const data = (await response.json()) as { transitions?: JiraTransition[] };
	return data.transitions ?? [];
}

/** The transition that lands in column `to`: the first whose target status is of that column's category. */
export function transitionTo(transitions: readonly JiraTransition[], to: Column): JiraTransition | undefined {
	return transitions.find((one) => one.to?.statusCategory?.key === to && typeof one.id === "string");
}

/** Performs transition `id` on the issue. */
export async function transitionIssue(
	auth: JiraAuth,
	key: string,
	id: string,
	fetchImpl: JiraFetch = fetch,
): Promise<void> {
	await request(
		auth,
		`/rest/api/3/issue/${encodeURIComponent(key)}/transitions`,
		{ method: "POST", body: JSON.stringify({ transition: { id } }) },
		fetchImpl,
	);
}
