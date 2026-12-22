// The Jira REST client and a board's sync mapping, played with a stand-in fetch (no network): Basic auth and the search
// endpoint, paging by nextPageToken, issues mapped to tickets, the transition that lands in a column's category.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type JiraAuth,
	type JiraFetch,
	listTransitions,
	searchIssues,
	ticketOf,
	transitionIssue,
	transitionTo,
} from "../jira-rest.ts";
import { collectTickets } from "../jira-sync.ts";

const AUTH: JiraAuth = { siteUrl: "https://example.atlassian.net/", email: "first.last@example.com", token: "s3cret" };
const AUTH_HEADER = `Basic ${Buffer.from("first.last@example.com:s3cret").toString("base64")}`;

type Call = { url: string; method: string; headers: Headers; body: string | undefined };

/** A stand-in `fetch` answering the responses in order, recording each call. */
function fakeJira(...answers: (unknown | Response)[]): { calls: Call[]; fetchImpl: JiraFetch } {
	const calls: Call[] = [];
	const fetchImpl: JiraFetch = async (input, init) => {
		calls.push({
			url: input,
			method: init?.method ?? "GET",
			headers: new Headers(init?.headers),
			body: typeof init?.body === "string" ? init.body : undefined,
		});
		const answer = answers[calls.length - 1];
		if (answer === undefined) throw new Error(`unexpected request ${input}`);
		if (answer instanceof Response) return answer;
		return new Response(JSON.stringify(answer), {
			status: 200,
			headers: { "content-type": "application/json" },
		});
	};
	return { calls, fetchImpl };
}

const ISSUE = {
	key: "TSR-47",
	fields: {
		summary: "Create new hello world repo",
		status: { name: "To Do", statusCategory: { key: "new" } },
		assignee: { displayName: "First Last" },
		priority: { name: "Medium" },
		issuetype: { name: "Task", subtask: false },
		updated: "2026-12-14T07:47+0000",
		project: { key: "TSR" },
	},
};

describe("the Jira REST client", () => {
	it("searches with Basic auth, paging by nextPageToken", async () => {
		const { calls, fetchImpl } = fakeJira(
			{ issues: [ISSUE], nextPageToken: "p2", isLast: false },
			{ issues: [{ ...ISSUE, key: "TSR-48" }], isLast: true },
		);
		const found = await searchIssues(AUTH, "project = TSR", fetchImpl);
		assert.deepEqual(
			found.map((one) => one.key),
			["TSR-47", "TSR-48"],
		);
		assert.equal(calls.length, 2);
		assert.equal(calls[0]?.url, "https://example.atlassian.net/rest/api/3/search/jql");
		assert.equal(calls[0]?.method, "POST");
		assert.equal(calls[0]?.headers.get("authorization"), AUTH_HEADER);
		assert.equal(calls[0]?.headers.get("accept"), "application/json");
		const first = JSON.parse(calls[0]?.body ?? "{}");
		assert.equal(first.jql, "project = TSR");
		assert.equal(first.nextPageToken, undefined);
		assert.deepEqual(first.fields, [
			"summary",
			"status",
			"assignee",
			"priority",
			"issuetype",
			"updated",
			"parent",
			"project",
		]);
		assert.equal(JSON.parse(calls[1]?.body ?? "{}").nextPageToken, "p2");
	});

	it("maps an issue to a ticket, a subtask by its type, with empty texts for what Jira left out", async () => {
		const ticket = ticketOf({
			key: "TSR-48",
			fields: {
				summary: "Wire the sync",
				status: { name: "In Progress", statusCategory: { key: "indeterminate" } },
				priority: null,
				issuetype: { name: "Sub-task", subtask: true },
				parent: { key: "TSR-74", fields: { summary: "Test my integrations out" } },
				project: { key: "TSR" },
			},
		});
		assert.equal(ticket.statusCategory, "indeterminate");
		assert.equal(ticket.priority, "");
		assert.equal(ticket.assignee, "");
		assert.equal(ticket.isSubtask, true);
		assert.equal(ticket.parentKey, "TSR-74");
		assert.equal(ticket.parentSummary, "Test my integrations out");
		assert.equal(ticketOf(ISSUE).isSubtask, false);
		assert.equal(ticketOf(ISSUE).parentKey, "");
	});

	it("collects both queries' issues, merged by key (a later ticket for a key wins)", async () => {
		const { calls, fetchImpl } = fakeJira(
			{
				issues: [ISSUE, { ...ISSUE, key: "TSR-48", fields: { ...ISSUE.fields, summary: "From mine" } }],
				isLast: true,
			},
			{
				issues: [
					{
						...ISSUE,
						key: "TSR-48",
						fields: {
							...ISSUE.fields,
							summary: "From subtasks",
							parent: { key: "TSR-74", fields: { summary: "Parent" } },
						},
					},
				],
				isLast: true,
			},
		);
		const tickets = await collectTickets(AUTH, "mine", "subs", fetchImpl);
		assert.deepEqual(
			tickets.map((one) => [one.key, one.summary, one.parentKey]),
			[
				["TSR-47", "Create new hello world repo", ""],
				["TSR-48", "From subtasks", "TSR-74"],
			],
		);
		assert.equal(JSON.parse(calls[0]?.body ?? "{}").jql, "mine");
		assert.equal(JSON.parse(calls[1]?.body ?? "{}").jql, "subs");
	});

	it("lists an issue's transitions and picks the one landing in a column's category", async () => {
		const { calls, fetchImpl } = fakeJira({
			transitions: [
				{ id: "11", name: "To Do", to: { name: "To Do", statusCategory: { key: "new" } } },
				{ id: "21", name: "Start Progress", to: { name: "In Progress", statusCategory: { key: "indeterminate" } } },
			],
		});
		const transitions = await listTransitions(AUTH, "TSR-47", fetchImpl);
		assert.equal(calls[0]?.url, "https://example.atlassian.net/rest/api/3/issue/TSR-47/transitions");
		assert.equal(calls[0]?.method, "GET");
		assert.equal(transitionTo(transitions, "indeterminate")?.id, "21");
		assert.equal(transitionTo(transitions, "new")?.id, "11");
		assert.equal(transitionTo(transitions, "done"), undefined);
	});

	it("performs a transition, and throws Jira's refusal in words", async () => {
		const done = fakeJira(new Response(null, { status: 204 }));
		await transitionIssue(AUTH, "TSR-47", "21", done.fetchImpl);
		assert.equal(done.calls[0]?.url, "https://example.atlassian.net/rest/api/3/issue/TSR-47/transitions");
		assert.equal(done.calls[0]?.method, "POST");
		assert.equal(done.calls[0]?.headers.get("content-type"), "application/json");
		assert.deepEqual(JSON.parse(done.calls[0]?.body ?? "{}"), { transition: { id: "21" } });
		const refused = fakeJira(new Response("no such status", { status: 400, statusText: "Bad Request" }));
		await assert.rejects(
			() => searchIssues(AUTH, "x", refused.fetchImpl),
			/Jira answered 400 Bad Request — no such status/,
		);
	});
});
