// The board kind on the server: its queries, site address, tickets and last sync time, each a value per board that the
// base stores, versions and retires with the board; and what a board is for one caller (the things layer admits;
// nothing here checks a caller).
import {
	bool,
	type Ctx,
	callerKeyOf,
	defineFacet,
	EpochMs,
	invalid,
	type PiRoamPrincipal,
	str,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Gives, ServerRuntime, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	AccountEmail,
	AccountKind,
	BoardKind,
	CronSchedule,
	DEFAULT_MINE_JQL,
	DEFAULT_SUBTASKS_JQL,
	DEFAULT_SYNC_SCHEDULE,
	Jql,
	SessionsMap,
	SiteAddress,
	Tickets,
} from "./contract.ts";
import { parseCron } from "./cron.ts";
import { jiraAuth } from "./jira-account.ts";
import { listTransitions, transitionIssue, transitionTo } from "./jira-rest.ts";
import { collectTickets } from "./jira-sync.ts";
import { messages } from "./messages.ts";
import { COLUMN_WORDS, columnOf, sessionPlace } from "./move-request.ts";
import { jiraBoardPlugin } from "./plugin.ts";
import { SyncSchedules, serveSyncSchedules } from "./scheduler.ts";
import { startSessionFor } from "./ticket-session.ts";

/** A board's JQL for its own tickets: the default until changed. */
const MineJql = jiraBoardPlugin.thingValue(BoardKind, "mine-jql", {
	version: 1,
	schema: Jql,
	empty: DEFAULT_MINE_JQL,
});

/** A board's JQL for subtasks of others' tickets: the default until changed. */
const SubtasksJql = jiraBoardPlugin.thingValue(BoardKind, "subtasks-jql", {
	version: 1,
	schema: Jql,
	empty: DEFAULT_SUBTASKS_JQL,
});

/** A board's Jira site address: "" until set. */
const SiteUrl = jiraBoardPlugin.thingValue(BoardKind, "site-url", {
	version: 1,
	schema: SiteAddress,
	empty: "",
});

/** The tickets the last sync stored: none until the first sync. */
const TicketsValue = jiraBoardPlugin.thingValue(BoardKind, "tickets", {
	version: 1,
	schema: Tickets,
	empty: [],
});

/** When the last sync stored the tickets: 0 before the first sync. */
const SyncedAt = jiraBoardPlugin.thingValue(BoardKind, "synced-at", {
	version: 1,
	schema: EpochMs,
	empty: 0 as EpochMs,
});

/** The chat session started for each ticket, by the ticket's key: none before a ticket moves to In Progress. */
const Sessions = jiraBoardPlugin.thingValue(BoardKind, "sessions", {
	version: 1,
	schema: SessionsMap,
	empty: {},
});

/** A board's sync schedule: the default until changed. */
const SyncSchedule = jiraBoardPlugin.thingValue(BoardKind, "sync-schedule", {
	version: 1,
	schema: CronSchedule,
	empty: DEFAULT_SYNC_SCHEDULE,
});

/** The Jira account's email: "" until set. */
const AccountEmailValue = jiraBoardPlugin.thingValue(AccountKind, "email", {
	version: 1,
	schema: AccountEmail,
	empty: "",
});

/** Whether the Jira account keeps an API token: none until set. */
const HasToken = jiraBoardPlugin.thingValue(AccountKind, "has-token", {
	version: 1,
	schema: bool(),
	empty: false,
});

/** The vault's token for the API token kept: "" while there is none. */
const VaultToken = jiraBoardPlugin.thingValue(AccountKind, "vault-token", {
	version: 1,
	schema: str({ max: 200 }),
	empty: "",
});

/** The Jira account's site address: "" until set. */
const AccountSiteUrlValue = jiraBoardPlugin.thingValue(AccountKind, "account-site-url", {
	version: 1,
	schema: SiteAddress,
	empty: "",
});

export default defineFacet((host) => {
	serveSyncSchedules(host);
	thingServer(host, AccountKind, {
		values: [AccountEmailValue, AccountSiteUrlValue, HasToken, VaultToken],
		implement: ({ thing, self }) => {
			const email = AccountEmailValue.at(self, thing);
			const siteUrl = AccountSiteUrlValue.at(self, thing);
			const hasToken = HasToken.at(self, thing);
			const vaultToken = VaultToken.at(self, thing);
			/** Puts `token` into Pi's vault under the account, replacing the one kept before when there was one. */
			const keepToken = async (token: string, ctx: Parameters<typeof email.update>[1]) => {
				const secrets = await ctx.get(Secrets, {});
				const value = new TextEncoder().encode(token);
				const kept = vaultToken.value.value;
				if (kept === "") {
					const saved = await secrets.put({ thing, value }, ctx);
					await vaultToken.update(() => saved as string, ctx);
				} else {
					await secrets.replace({ thing, token: kept, value }, ctx);
				}
				await hasToken.update(() => true, ctx);
			};
			return {
				email: () => email.value,
				siteUrl: () => siteUrl.value,
				hasToken: () => hasToken.value,
				vaultToken: () => vaultToken.value,
				setCredentials: async ({ email: next, siteUrl: site, token }, ctx) => {
					if (next !== undefined) await email.update(() => next, ctx);
					if (site !== undefined) await siteUrl.update(() => site, ctx);
					if (token !== undefined && token !== "") await keepToken(token, ctx);
					return null;
				},
				clearToken: async (ctx) => {
					const kept = vaultToken.value.value;
					if (kept !== "") {
						const secrets = await ctx.get(Secrets, {});
						await secrets.remove({ thing, token: kept }, ctx);
						await vaultToken.update(() => "", ctx);
					}
					await hasToken.update(() => false, ctx);
					return null;
				},
			};
		},
	});
	thingServer(host, BoardKind, {
		values: [MineJql, SubtasksJql, SiteUrl, TicketsValue, SyncedAt, Sessions, SyncSchedule],
		implement: ({ thing, workspace, caller, self }) => {
			const mineJql = MineJql.at(self, thing);
			const subtasksJql = SubtasksJql.at(self, thing);
			const siteUrl = SiteUrl.at(self, thing);
			const tickets = TicketsValue.at(self, thing);
			const syncedAt = SyncedAt.at(self, thing);
			const sessions = Sessions.at(self, thing);
			const syncSchedule = SyncSchedule.at(self, thing);
			// What the caller gets where they see the board (whether it lives there, its name) and that place's kind:
			// for `requestMove`.
			const given = self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
			const place = self.get(WorkspaceKindOf, { workspace }).kind;
			const runtime = self.registry(ServerRuntime);
			/** Where the chat session for a ticket starts and what it reads (`ticket-session.ts`). */
			const ticketSessionTarget = () => ({
				host: runtime.value.host,
				board: thing,
				tickets: () => tickets.value.value,
				sessions: () => sessions.value.value,
				remember: async (ticketKey: string, session: WorkspaceId, callCtx: Ctx<PiRoamPrincipal>) => {
					await sessions.update((current) => ({ ...current, [ticketKey]: session }), callCtx);
				},
				forget: async (ticketKey: string, callCtx: Ctx<PiRoamPrincipal>) => {
					await sessions.update((current) => {
						const next = { ...current };
						delete next[ticketKey];
						return next;
					}, callCtx);
				},
				siteUrl: () => siteUrl.value.value,
				given,
			});
			/** Runs both queries on Jira with the account's credentials and stores the tickets; answers how many. */
			const syncNow = async (
				auth: Awaited<ReturnType<typeof jiraAuth>>,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<number> => {
				const found = await collectTickets(auth, mineJql.value.value, subtasksJql.value.value);
				await tickets.update(() => found, ctx);
				await syncedAt.update(() => Date.now() as EpochMs, ctx);
				// The card links' base follows the Jira account's site.
				await siteUrl.update(() => auth.siteUrl, ctx);
				return found.length;
			};
			return {
				mineJql: () => mineJql.value,
				subtasksJql: () => subtasksJql.value,
				siteUrl: () => siteUrl.value,
				tickets: () => tickets.value,
				syncedAt: () => syncedAt.value,
				sessions: sessions.value,
				syncSchedule: () => syncSchedule.value,
				setQueries: async ({ mineJql: mine, subtasksJql: subtasks }, ctx) => {
					if (mine !== undefined) await mineJql.update(() => mine, ctx);
					if (subtasks !== undefined) await subtasksJql.update(() => subtasks, ctx);
					return null;
				},
				setSchedule: async ({ schedule }, ctx) => {
					const next = schedule.trim();
					if (next !== "" && parseCron(next) === undefined) {
						throw invalid("args", `jackdaw.jira-board: "${next}" is no cron expression`, {
							message: messages.message("badSchedule"),
						});
					}
					await syncSchedule.update(() => next, ctx);
					await (await ctx.get(SyncSchedules, {})).set({ board: thing, cron: next }, ctx);
					return null;
				},
				storeTickets: async ({ tickets: found, syncedAt: when }, ctx) => {
					await tickets.update(() => found, ctx);
					await syncedAt.update(() => when ?? (Date.now() as EpochMs), ctx);
					return { count: found.length };
				},
				/** Moves the ticket in Jira itself, syncs the board and, into In Progress, starts the ticket's session. */
				requestMove: async ({ key, to }, ctx) => {
					const ticket = tickets.value.value.find((one) => one.key === key);
					if (ticket === undefined) {
						throw invalid("args", `jackdaw.jira-board: no ticket ${key} on board ${thing}`, {
							message: messages.message("noTicket"),
						});
					}
					const from = columnOf(ticket);
					if (from === to) return null;
					const auth = await jiraAuth(runtime, ctx);
					const transitions = await listTransitions(auth, key);
					const id = transitionTo(transitions, to)?.id;
					if (id === undefined) {
						throw invalid(
							"args",
							`jackdaw.jira-board: Jira's workflow offers ${key} no move from ${COLUMN_WORDS[from]} to ${COLUMN_WORDS[to]}`,
							{ message: messages.message("noTransition") },
						);
					}
					await transitionIssue(auth, key, id);
					await syncNow(auth, ctx);
					if (to === "indeterminate") {
						const target = await sessionPlace(runtime, workspace, await until(place, () => true, ctx), ctx);
						await startSessionFor(ticketSessionTarget(), { key, workspace: target }, ctx);
					}
					return null;
				},
				sync: async (ctx) => {
					// A board synced by hand is one the scheduler knows too (also one made before it existed).
					await (await ctx.get(SyncSchedules, {})).set({ board: thing, cron: syncSchedule.value.value }, ctx);
					return { count: await syncNow(await jiraAuth(runtime, ctx), ctx) };
				},
				startTicketSession: (args, ctx) => startSessionFor(ticketSessionTarget(), args, ctx),
			};
		},
		made: async ({ thing }, ctx) => {
			await (await ctx.get(SyncSchedules, {})).set({ board: thing, cron: DEFAULT_SYNC_SCHEDULE }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(SyncSchedules, {})).clear({ board: thing }, ctx);
		},
	});
});
