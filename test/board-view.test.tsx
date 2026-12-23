// The board's page parts on page stand-ins (`/v1/testing/page`): the view draws its three columns of cards at its
// address through the real page host (the things plugin's `PageView`, the board's page facet), live; and the Settings
// part's fields write the board's queries and site. Run with
// `node --import @earendil-works/pi-roam/v1/testing/page --test ./test/board-view.test.tsx`.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView, useThing } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { act, type ReactNode } from "react";
import { BoardSettings, SETTINGS_READ } from "../board-settings.tsx";
import {
	BoardKind,
	BoardView,
	DEFAULT_MINE_JQL,
	DEFAULT_SUBTASKS_JQL,
	DEFAULT_SYNC_SCHEDULE,
	type Ticket,
} from "../contract.ts";
import boardWeb from "../web.tsx";

const pi = ids.workspace("pi");
const board = ids.thing("b1", BoardKind);

const T1: Ticket = {
	key: "TSR-47",
	summary: "Create new hello world repo",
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
};

const T2: Ticket = {
	key: "TSR-48",
	summary: "Wire the sync",
	status: "In Progress",
	statusCategory: "indeterminate",
	issueType: "Sub-task",
	priority: "High",
	assignee: "First Last",
	updated: "2026-12-14T08:00+0000",
	project: "TSR",
	parentKey: "TSR-74",
	parentSummary: "Test my integrations out",
	isSubtask: true,
};

const EPIC: Ticket = {
	key: "TSR-74",
	summary: "Test my integrations out",
	status: "To Do",
	statusCategory: "new",
	issueType: "Epic",
	priority: "Medium",
	assignee: "First Last",
	updated: "2026-12-12T09:47+0000",
	project: "TSR",
	parentKey: "",
	parentSummary: "",
	isSubtask: false,
};

const T3: Ticket = {
	key: "TSR-50",
	summary: "Ship the board",
	status: "Done",
	statusCategory: "done",
	issueType: "Task",
	priority: "Low",
	assignee: "First Last",
	updated: "2026-12-14T09:00+0000",
	project: "TSR",
	parentKey: "",
	parentSummary: "",
	isSubtask: false,
};

/** The page: what its address shows, drawn by the page host (as the chrome's frame draws it). */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** The board's values, as the test sets them, and the calls `setQueries` took. */
type BoardState = {
	tickets: ReturnType<typeof standInValue<Ticket[]>>;
	mineJql: ReturnType<typeof standInValue<string>>;
	subtasksJql: ReturnType<typeof standInValue<string>>;
	siteUrl: ReturnType<typeof standInValue<string>>;
	syncedAt: ReturnType<typeof standInValue<EpochMs>>;
	calls: { field: string; value: string }[];
	moves: { key: string; to: string }[];
	sessionsStarted: string[];
	syncs: number;
	scheduleCalls: string[];
};

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** A page with the board in Pi (Read, and Edit when `edit`, Write when `write`), served by the stand-in, showing `node`. */
async function opened(
	node: ReactNode,
	{ edit = false, write = false }: { edit?: boolean; write?: boolean } = {},
): Promise<PageStandIns & { state: BoardState }> {
	const ticks = ["read", ...(edit ? ["edit"] : []), ...(write ? ["write"] : [])];
	const state: BoardState = {
		tickets: standInValue<Ticket[]>([]),
		mineJql: standInValue(DEFAULT_MINE_JQL),
		subtasksJql: standInValue(DEFAULT_SUBTASKS_JQL),
		siteUrl: standInValue("https://example.atlassian.net"),
		syncedAt: standInValue<EpochMs>(0 as EpochMs),
		calls: [],
		moves: [],
		sessionsStarted: [],
		syncs: 0,
		scheduleCalls: [],
	};
	const syncSchedule = standInValue<string>(DEFAULT_SYNC_SCHEDULE);
	const sessions = standInValue<Record<string, string>>({});
	const openedPage = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: board, kind: BoardKind.name, name: "Sprint board", ticks }],
			},
			// The board's server, as the test plays it: its values live, and setQueries writing them.
			serve: [
				standIn(BoardKind, ({ self }) => ({
					mineJql: () => state.mineJql.watch(self),
					subtasksJql: () => state.subtasksJql.watch(self),
					siteUrl: () => state.siteUrl.watch(self),
					syncedAt: () => state.syncedAt.watch(self),
					tickets: () => state.tickets.watch(self),
					sessions: sessions.watch(self),
					syncSchedule: () => syncSchedule.watch(self),
					setQueries: async (args) => {
						if (args.mineJql !== undefined) {
							state.calls.push({ field: "mineJql", value: args.mineJql });
							state.mineJql.set(args.mineJql);
						}
						if (args.subtasksJql !== undefined) {
							state.calls.push({ field: "subtasksJql", value: args.subtasksJql });
							state.subtasksJql.set(args.subtasksJql);
						}
						return null;
					},
					storeTickets: async ({ tickets: found }) => {
						state.tickets.set(found);
						return { count: found.length };
					},
					requestMove: async ({ key, to }) => {
						state.moves.push({ key, to });
						return null;
					},
					startTicketSession: async ({ key }) => {
						state.sessionsStarted.push(key);
						return { session: pi };
					},
					sync: async () => {
						state.syncs += 1;
						return { count: 0 };
					},
					setSchedule: async ({ schedule }) => {
						state.scheduleCalls.push(schedule);
						syncSchedule.set(schedule);
						return null;
					},
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "jackdaw.jira-board", facet: boardWeb }],
			address: `/w/${pi}/t/${board}?view=${BoardView}`,
		},
		context,
	);
	page = openedPage;
	openedPage.render(node);
	return Object.assign(openedPage, { state });
}

/** Fires `fire` inside React's act, so the view's state updates it causes flush at once (the page host's own
 * updates, from the stand-in's values, go unwrapped as everywhere else in the page tests). */
async function withAct(fire: () => void): Promise<void> {
	const globals = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
	globals.IS_REACT_ACT_ENVIRONMENT = true;
	try {
		await act(async () => fire());
	} finally {
		globals.IS_REACT_ACT_ENVIRONMENT = false;
	}
}

/** A drag's data transfer, kept in memory: what `dragstart` put in comes out at the `drop`. */
function transfer(): DataTransfer {
	const data = new Map<string, string>();
	return {
		effectAllowed: "all",
		dropEffect: "none",
		setData: (type: string, value: string) => {
			data.set(type, value);
		},
		getData: (type: string) => data.get(type) ?? "",
	} as unknown as DataTransfer;
}

/** A ticket's card, by its key. */
const card = (key: string) => document.querySelector<HTMLElement>(`[data-ticket="${key}"]`);
/** The cards of column `id`. */
const cardsIn = (id: string) =>
	[...document.querySelectorAll<HTMLElement>(`[data-board-column="${id}"] [data-ticket]`)].map(
		(element) => element.dataset.ticket,
	);

describe("the board's view", () => {
	it("draws the tickets stored in three columns, live, and is gone without a tick", async () => {
		const on = await opened(<Page />);
		await on.screen.findByText("No tickets yet: sync the board from Jira.");
		on.state.tickets.set([T1, T2, T3, EPIC]);
		on.state.syncedAt.set(1_700_000_000_000 as EpochMs);
		await on.screen.findByText("3 tickets");
		// Epics are left out: not among the cards, nor in the count.
		assert.equal(card("TSR-74"), null);
		await waitFor(() => assert.deepEqual(cardsIn("new"), ["TSR-47"]));
		assert.deepEqual(cardsIn("indeterminate"), ["TSR-48"]);
		assert.deepEqual(cardsIn("done"), ["TSR-50"]);
		// A card: key linked to Jira, type and status, summary.
		const link = card("TSR-47")?.querySelector<HTMLAnchorElement>("a[data-ticket-key]");
		assert.equal(link?.href, "https://example.atlassian.net/browse/TSR-47");
		assert.ok(card("TSR-47")?.textContent?.includes("Create new hello world repo"));
		assert.ok(card("TSR-47")?.textContent?.includes("Task · To Do"));
		// A subtask: its parent's key and summary, and its chip.
		assert.ok(card("TSR-48")?.querySelector("[data-ticket-parent]")?.textContent?.includes("↳ TSR-74"));
		assert.ok(card("TSR-48")?.textContent?.includes("Test my integrations out"));
		assert.ok(card("TSR-48")?.textContent?.includes("Subtask"));
		// The sync time shows once synced.
		assert.ok(document.querySelector("[data-board-synced]")?.textContent?.startsWith("Synced "));
		// The grant changes live: no tick left, the board is not available.
		on.behavior.setTicks(board, []);
		await waitFor(() => assert.ok(card("TSR-47") === null));
		assert.deepEqual(on.errors, []);
	});

	it("drags a card to another column to ask for the move; its own column or no Write asks for nothing", async () => {
		const on = await opened(<Page />, { write: true });
		on.state.tickets.set([T1, T2]);
		await waitFor(() => assert.equal(card("TSR-47")?.getAttribute("draggable"), "true"));
		const moving = transfer();
		await withAct(() => fireEvent.dragStart(card("TSR-47")!, { dataTransfer: moving }));
		const target = document.querySelector<HTMLElement>('[data-board-column="indeterminate"]')!;
		await withAct(() => fireEvent.dragOver(target, { dataTransfer: moving }));
		assert.equal(target.getAttribute("data-board-column-over"), "", "the column under the card highlights");
		await withAct(() => fireEvent.drop(target, { dataTransfer: moving }));
		await waitFor(() => assert.deepEqual(on.state.moves, [{ key: "TSR-47", to: "indeterminate" }]));
		// Dropping a card on the column it is already in asks for nothing.
		const staying = transfer();
		await withAct(() => fireEvent.dragStart(card("TSR-47")!, { dataTransfer: staying }));
		const own = document.querySelector<HTMLElement>('[data-board-column="new"]')!;
		await withAct(() => fireEvent.dragOver(own, { dataTransfer: staying }));
		assert.equal(own.getAttribute("data-board-column-over"), null, "its own column does not highlight");
		await withAct(() => fireEvent.drop(own, { dataTransfer: staying }));
		assert.deepEqual(on.state.moves, [{ key: "TSR-47", to: "indeterminate" }]);
		assert.deepEqual(on.errors, []);
	});

	it("syncs the board from the Sync button for Write", async () => {
		const on = await opened(<Page />, { write: true });
		await waitFor(() => assert.notEqual(document.querySelector("[data-board-sync]"), null));
		await on.user.click(document.querySelector<HTMLButtonElement>("[data-board-sync]")!);
		await waitFor(() => assert.equal(on.state.syncs, 1));
		assert.deepEqual(on.errors, []);
	});

	it("lets nobody drag or sync without Write", async () => {
		const on = await opened(<Page />);
		on.state.tickets.set([T1]);
		await waitFor(() => assert.equal(card("TSR-47")?.getAttribute("draggable"), "false"));
		assert.equal(document.querySelector("[data-board-sync]"), null);
		const moving = transfer();
		await withAct(() => fireEvent.dragStart(card("TSR-47")!, { dataTransfer: moving }));
		const target = document.querySelector<HTMLElement>('[data-board-column="indeterminate"]')!;
		await withAct(() => fireEvent.dragOver(target, { dataTransfer: moving }));
		await withAct(() => fireEvent.drop(target, { dataTransfer: moving }));
		assert.deepEqual(on.state.moves, []);
		assert.deepEqual(on.errors, []);
	});

	it("leaves out a subtask whose parent is on the board, and shows one whose parent is not", async () => {
		const on = await opened(<Page />);
		const under = { ...T2, key: "TSR-49", summary: "Under TSR-47", parentKey: "TSR-47", parentSummary: T1.summary };
		on.state.tickets.set([T1, under, T2, T3]);
		await waitFor(() => assert.deepEqual(cardsIn("indeterminate"), ["TSR-48"]));
		// TSR-49's parent (TSR-47) is on the board: the subtask keeps no card; TSR-48's parent (TSR-74) is not.
		assert.equal(card("TSR-49"), null);
		await on.screen.findByText("3 tickets");
		assert.deepEqual(on.errors, []);
	});

	it("marks a column's list data-more while more cards lie below the visible part", async () => {
		const on = await opened(<Page />);
		on.state.tickets.set([T1]);
		await waitFor(() => assert.ok(card("TSR-47") !== null));
		const list = document.querySelector<HTMLElement>('[data-board-column="new"] ul')!;
		Object.defineProperty(list, "scrollHeight", { configurable: true, value: 500 });
		Object.defineProperty(list, "clientHeight", { configurable: true, value: 200 });
		await withAct(() => {
			list.dispatchEvent(new Event("scroll", { bubbles: true }));
		});
		await waitFor(() => assert.notEqual(list.parentElement?.getAttribute("data-more"), null));
		// Scrolled to the foot: nothing lies below, the cue goes.
		Object.defineProperty(list, "scrollTop", { configurable: true, value: 299 });
		await withAct(() => {
			list.dispatchEvent(new Event("scroll", { bubbles: true }));
		});
		await waitFor(() => assert.equal(list.parentElement?.getAttribute("data-more"), null));
		assert.deepEqual(on.errors, []);
	});

	it("puts a ticket of an unknown status category in the first column", async () => {
		const on = await opened(<Page />);
		on.state.tickets.set([{ ...T1, key: "TSR-51", statusCategory: "" }]);
		await waitFor(() => assert.deepEqual(cardsIn("new"), ["TSR-51"]));
		assert.deepEqual(cardsIn("indeterminate"), []);
		assert.deepEqual(cardsIn("done"), []);
	});
});

/** The Settings part, held as its host holds it. */
function Settings() {
	const hold = useThing(BoardKind, pi, board, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<BoardSettings held={hold.held} readOnly={false} kept={null} route={NO_ROUTE} thing={board} workspace={pi} />
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** Setting field `field`. */
const field = (field: string) =>
	document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-setting="${field}"]`);

describe("the board's settings", () => {
	it("saves a query typed in and left, and writes nothing on a blur alone", async () => {
		const on = await opened(<Settings />, { edit: true });
		await waitFor(() => assert.equal(field("mineJql")?.value, DEFAULT_MINE_JQL));
		const mine = field("mineJql")!;
		await on.user.clear(mine);
		await on.user.type(mine, "project = TSR");
		await on.user.tab(); // blur: written
		await waitFor(() => assert.deepEqual(on.state.calls, [{ field: "mineJql", value: "project = TSR" }]));
		// Another person's change shows once nothing typed is unsent; a focus and blur alone write nothing.
		on.state.mineJql.set("project = OTHER");
		await waitFor(() => assert.equal(field("mineJql")?.value, "project = OTHER"));
		await on.user.click(field("mineJql")!);
		await on.user.tab();
		assert.equal(on.state.calls.length, 1);
		// The site address is not the board's to set: no field for it here.
		assert.equal(field("siteUrl"), null);
		assert.deepEqual(on.errors, []);
	});

	it("saves the sync schedule typed in and left", async () => {
		const on = await opened(<Settings />, { edit: true });
		await waitFor(() => assert.equal(field("syncSchedule")?.value, DEFAULT_SYNC_SCHEDULE));
		const input = field("syncSchedule")!;
		await on.user.clear(input);
		await on.user.type(input, "0 9 * * 1-5");
		await on.user.tab();
		await waitFor(() => assert.deepEqual(on.state.scheduleCalls, ["0 9 * * 1-5"]));
		assert.deepEqual(on.errors, []);
	});
});
