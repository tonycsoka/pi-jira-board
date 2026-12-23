// The boards' scheduled sync: each board's cron expression kept in one small table (a row per board, written by the
// board kind's made/setSchedule/sync and removed with the board), and the loop that syncs every board whose cron
// matches the current minute, as the server (`host.root`), once a minute. A failed sync is reported and the loop goes on.
import {
	type Ctx,
	type FacetHost,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	reportError,
	type Static,
	sleep,
	str,
	ThingPlace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { BoardId, BoardKind } from "./contract.ts";
import { cronDue, parseCron } from "./cron.ts";
import { jiraBoardPlugin } from "./plugin.ts";

/** One board's schedule row: the board, and its cron expression (`""`: no scheduled sync). */
export const Schedule = obj({ board: BoardId, cron: str() });

/** One board's schedule row (see `Schedule`). */
export type Schedule = Static<typeof Schedule>;

/** One row per board with a schedule: the board and its expression. */
const Rows = jiraBoardPlugin.table("sync-schedules", {
	version: 1,
	columns: { board: BoardId, cron: str() },
	key: ["board"],
});

/**
 * The sync schedules on the server: every board's row, the writes the board kind makes, and the loop (live while this
 * object is) that syncs the due boards.
 */
export const SyncSchedules = jiraBoardPlugin.local("sync-schedules", {
	version: 1,
	params: {},
	members: {
		/** Every board's schedule row. */
		rows: queries(Schedule, { all: obj({}) }),
		/** Records board `board`'s schedule `cron` (`""`: no scheduled sync). */
		set: method(obj({ board: BoardId, cron: str() }), nul()),
		/** Removes board `board`'s row. Safe to repeat. */
		clear: method(obj({ board: BoardId }), nul()),
	},
});

/** Serves `SyncSchedules` on `host`, and with it the minute loop. */
export function serveSyncSchedules(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SyncSchedules, (_params, self) => {
		const rows = self.table(Rows);
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (ctx) => {
			// The minute each board was last synced in, so one due board syncs once a minute.
			const ran = new Map<string, string>();
			for (;;) {
				const now = new Date();
				const minute = minuteKey(now);
				try {
					const { items } = await self.tx((tx) => tx.page(rows, query(Rows), 1000), ctx);
					for (const row of items) {
						if (row.cron === "" || ran.get(row.board) === minute) continue;
						const spec = parseCron(row.cron);
						if (spec === undefined || !cronDue(spec, now)) continue;
						ran.set(row.board, minute);
						try {
							await synced(runtime, row.board, ctx);
						} catch (error) {
							reportError(`jackdaw.jira-board: the scheduled sync of board ${row.board} failed`, error, ctx);
						}
					}
				} catch (error) {
					if (ctx.abortSignal?.aborted === true) return;
					reportError("jackdaw.jira-board: the sync scheduler's pass failed", error, ctx);
				}
				const delay = 60_000 - (Date.now() % 60_000) + 250;
				try {
					await sleep(delay, ctx);
				} catch (error) {
					if (ctx.abortSignal?.aborted === true) return;
					throw error;
				}
			}
		});
		return {
			rows: self.queries(rows, { map: (row) => row }, { all: (_args: Record<never, never>) => query(Rows) }),
			set: ({ board, cron }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { board, cron });
					return null;
				}, ctx),
			clear: ({ board }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { board });
					return null;
				}, ctx),
		};
	});
}

/** Syncs board `board` as the server, wherever it lives now (its place looked up, the board opened there). */
async function synced(
	runtime: { readonly value: ServerRuntime },
	board: BoardId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	await runtime.value.host.root(async (root) => {
		const place = await root.get(ThingPlace, { thing: board });
		const workspace = place.workspace.value;
		place.release();
		const ref = await root.get(BoardKind.contract, { workspace, thing: board });
		try {
			const write = withTicks(ref, "write");
			if (write !== undefined) await write.sync(root);
		} finally {
			ref.release();
		}
	}, ctx);
}

/** The current minute as a key: two passes in the same minute share it. */
function minuteKey(when: Date): string {
	return `${when.getFullYear()}-${when.getMonth() + 1}-${when.getDate()} ${when.getHours()}:${when.getMinutes()}`;
}
