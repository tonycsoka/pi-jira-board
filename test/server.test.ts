// The board kind on the server: a new board starts with the default queries and no tickets; Write stores tickets and
// updates the site; Edit changes the queries; a Viewer reads and changes nothing.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { BoardKind, DEFAULT_MINE_JQL, DEFAULT_SUBTASKS_JQL, DEFAULT_SYNC_SCHEDULE, type Ticket } from "../contract.ts";
import { jiraBoardPlugin } from "../plugin.ts";
import boardServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof BoardKind>;
beforeEach(async () => {
	k = await kindServer({ name: jiraBoardPlugin.name, root: ROOT, server: boardServer }, BoardKind, context);
});
afterEach(() => k.close());

/** One ticket as a sync stores it. */
function ticket(key: string, over: Partial<Ticket> = {}): Ticket {
	return {
		key,
		summary: `Summary of ${key}`,
		status: "To Do",
		statusCategory: "new",
		issueType: "Task",
		priority: "Medium",
		assignee: "First Last",
		updated: "2026-12-14T07:47+0000",
		project: "TSR",
		parentKey: "",
		parentSummary: "",
		isSubtask: false,
		...over,
	};
}

it("starts with the default queries and no tickets, and a Viewer changes nothing", async () => {
	const ann = await k.person("Ann");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: ann.person }, "viewer");
	await k.holding(ann, k.pi, board, async (ref) => {
		assert.equal(ref.mineJql!.value, DEFAULT_MINE_JQL);
		assert.equal(ref.subtasksJql!.value, DEFAULT_SUBTASKS_JQL);
		assert.equal(ref.siteUrl!.value, "");
		assert.equal(ref.syncedAt!.value, 0);
		assert.deepEqual(ref.tickets!.value, []);
		assert.equal(ref.storeTickets, undefined);
		assert.equal(ref.setQueries, undefined);
	});
});

it("stores tickets and the site for a Participant, who changes no query", async () => {
	const bob = await k.person("Bob");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: bob.person }, "participant");
	await k.holding(bob, k.pi, board, async (ref, ctx) => {
		assert.equal(ref.setQueries, undefined);
		const found = [
			ticket("TSR-47"),
			ticket("TSR-48", {
				status: "In Progress",
				statusCategory: "indeterminate",
				isSubtask: true,
				parentKey: "TSR-74",
				parentSummary: "Test my integrations out",
			}),
		];
		const stored = await ref.storeTickets!({ tickets: found }, ctx);
		assert.deepEqual(stored, { count: 2 });
		await until(ref.tickets!, (tickets) => tickets.length === 2, within("the tickets", ctx));
		assert.deepEqual(ref.tickets!.value, found);
		assert.ok(ref.syncedAt!.value > 0, "the server stamped the sync time");
		// A second sync replaces the tickets it held.
		await ref.storeTickets!({ tickets: [ticket("TSR-49")] }, ctx);
		await until(ref.tickets!, (tickets) => tickets.length === 1, within("the tickets", ctx));
		assert.equal(ref.tickets!.value[0]!.key, "TSR-49");
	});
});

it("changes the queries for an Editor, one field at a time", async () => {
	const cara = await k.person("Cara");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: cara.person }, "editor");
	await k.holding(cara, k.pi, board, async (ref, ctx) => {
		await ref.setQueries!({ mineJql: "project = TSR" }, ctx);
		await until(ref.mineJql!, (query) => query === "project = TSR", within("the query", ctx));
		assert.equal(ref.subtasksJql!.value, DEFAULT_SUBTASKS_JQL, "the query not given stays");
		await ref.setQueries!({ subtasksJql: "issuetype in subTaskIssueTypes()" }, ctx);
		await until(ref.subtasksJql!, (query) => query === "issuetype in subTaskIssueTypes()", within("the query", ctx));
		assert.equal(ref.mineJql!.value, "project = TSR");
	});
});

it("moves nothing for a ticket not on the board or a drop on its own column", async () => {
	const bob = await k.person("Bob");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: bob.person }, "participant");
	await k.holding(bob, k.pi, board, async (ref, ctx) => {
		await assert.rejects(ref.requestMove!({ key: "TSR-404", to: "indeterminate" }, ctx), /no ticket TSR-404/);
		await ref.storeTickets!({ tickets: [ticket("TSR-47")] }, ctx);
		// Already in To Do: a drop on the same column requests nothing (and reaches no Jira account).
		assert.equal(await ref.requestMove!({ key: "TSR-47", to: "new" }, ctx), null);
	});
});

it("sets the sync schedule and refuses what is not a cron expression", async () => {
	const cara = await k.person("Cara");
	const board = await k.thingIn(k.pi);
	await k.role(k.pi, board, { kind: "person", person: cara.person }, "editor");
	await k.holding(cara, k.pi, board, async (ref, ctx) => {
		assert.equal(ref.syncSchedule!.value, DEFAULT_SYNC_SCHEDULE);
		await assert.rejects(ref.setSchedule!({ schedule: "every day" }, ctx), /no cron expression/);
		assert.equal(ref.syncSchedule!.value, DEFAULT_SYNC_SCHEDULE);
		await ref.setSchedule!({ schedule: "0 9 * * 1-5" }, ctx);
		await until(ref.syncSchedule!, (schedule) => schedule === "0 9 * * 1-5", within("the schedule", ctx));
		await ref.setSchedule!({ schedule: "" }, ctx);
		await until(ref.syncSchedule!, (schedule) => schedule === "", within("the schedule", ctx));
	});
});
