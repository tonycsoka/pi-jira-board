// The Jira board on the page: the kind's title and icon, its one view (three kanban columns of cards, by Jira's status
// category, cards dragged from one column to another), its Settings part, the move request's line in a transcript and
// its texts.
import { Button, Chip, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	KeyIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { type EntryRendererProps, entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import type { DragEvent, ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ACCOUNT_READ, AccountSettings } from "./account-settings.tsx";
import styles from "./board.module.css";
import { BoardSettings, SETTINGS_READ } from "./board-settings.tsx";
import {
	AccountKind,
	BoardKind,
	BoardView,
	type Column,
	type MoveRequestData,
	MoveRequested,
	type Ticket,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** What the view reads: its registration's `read`, there in `held.data` from the first render. */
const BOARD_READ = ["siteUrl", "tickets", "syncedAt"] as const;

export default defineFacet((_host, self) => {
	thingPage(self, BoardKind, {
		title: messages.message("kindTitle"),
		icon: ViewColumn2Icon,
		views: [
			{
				id: BoardView,
				title: messages.message("view"),
				area: "main",
				component: BoardScreen,
				read: BOARD_READ,
			},
		],
		settings: { component: BoardSettings, read: SETTINGS_READ },
	});
	thingPage(self, AccountKind, {
		title: messages.message("accountTitle"),
		icon: KeyIcon,
		views: [],
		configuration: true,
		settings: { component: AccountSettings, read: ACCOUNT_READ },
	});
	entryRenderer(self, MoveRequested, MoveRequestBody);
	self.contribute(Translations, messages.translations);
});

/** The columns, by Jira's status category key: a ticket of an unknown category sits in the first. */
const COLUMNS: readonly { readonly id: Column; readonly label: "columnTodo" | "columnProgress" | "columnDone" }[] = [
	{ id: "new", label: "columnTodo" },
	{ id: "indeterminate", label: "columnProgress" },
	{ id: "done", label: "columnDone" },
];

/** The column a ticket sits in. */
function columnOf(ticket: Ticket): Column {
	return ticket.statusCategory === "indeterminate" || ticket.statusCategory === "done" ? ticket.statusCategory : "new";
}

/** Whether a ticket is an epic: the board leaves epics out. */
function isEpic(ticket: Ticket): boolean {
	return ticket.issueType.trim().toLowerCase() === "epic";
}

/**
 * The board's tickets as shown: epics left out, and a subtask whose parent is shown too (the parent's own card says
 * enough); a subtask whose parent is not on the board keeps its card.
 */
function shownTickets(stored: readonly Ticket[]): Ticket[] {
	const visible = stored.filter((ticket) => !isEpic(ticket));
	const keys = new Set(visible.map((ticket) => ticket.key));
	return visible.filter((ticket) => !(ticket.isSubtask && ticket.parentKey !== "" && keys.has(ticket.parentKey)));
}

/** A board: its ticket count and sync time over three columns of cards as `shownTickets` leaves them; a card dragged to another column moves the ticket in Jira. */
function BoardScreen({ held }: ThingViewProps<typeof BoardKind, typeof BOARD_READ>) {
	const { tickets: stored, syncedAt, siteUrl } = held.data;
	const tickets = shownTickets(stored);
	const write = held.can.write; // undefined without Write: no card drags
	const action = useAction(held);
	const { t } = useMessages(messages);
	// The card being dragged (its key and the column it is in) and the column it is over now.
	const [dragging, setDragging] = useState<{ readonly key: string; readonly column: Column } | undefined>(undefined);
	const [over, setOver] = useState<Column | undefined>(undefined);
	const base = siteUrl.replace(/\/+$/, "");
	const move = (key: string, to: Column) => {
		if (write === undefined) return;
		void action.run((ctx) => write.requestMove({ key, to }, ctx));
	};
	return (
		<div className={styles.board} data-board="">
			<div className={styles.bar}>
				<span className={styles.count} data-board-count="">
					{t("tickets", tickets.length)}
				</span>
				{syncedAt > 0 && <span data-board-synced="">{t("syncedAt", new Date(syncedAt).toLocaleString())}</span>}
				{write !== undefined && (
					<Button
						data-board-sync=""
						className={styles.sync}
						pending={action.pending}
						onClick={() => void action.run((ctx) => write.sync(ctx))}
					>
						{t("syncNow")}
					</Button>
				)}
			</div>
			<ErrorLine text={action.error} />
			{tickets.length === 0 ? (
				<Text>{t("noTickets")}</Text>
			) : (
				<div className={styles.columns}>
					{COLUMNS.map(({ id, label }) => {
						const shown = tickets.filter((ticket) => columnOf(ticket) === id);
						const canDrop = dragging !== undefined && dragging.column !== id;
						return (
							<section
								key={id}
								aria-label={t(label)}
								className={over === id ? `${styles.column} ${styles.columnOver}` : styles.column}
								data-board-column={id}
								data-board-column-over={over === id ? "" : undefined}
								onDragOver={(event) => {
									if (dragging === undefined) return;
									event.preventDefault();
									event.dataTransfer.dropEffect = canDrop ? "move" : "none";
									if (canDrop && over !== id) setOver(id);
								}}
								onDragLeave={(event) => {
									if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
										setOver((now) => (now === id ? undefined : now));
									}
								}}
								onDrop={(event) => {
									event.preventDefault();
									const key = event.dataTransfer.getData("text/plain") || dragging?.key || "";
									const from =
										dragging?.column ??
										(key === ""
											? undefined
											: columnOf(tickets.find((one) => one.key === key) ?? tickets[0]!));
									setOver(undefined);
									setDragging(undefined);
									if (key !== "" && from !== id) move(key, id);
								}}
							>
								<h2 className={styles.columnHead}>
									{t(label)}
									<span className={styles.columnCount} data-board-column-count="">
										{shown.length}
									</span>
								</h2>
								<CardList>
									{shown.map((ticket) => (
										<li key={ticket.key}>
											<TicketCard
												ticket={ticket}
												href={base === "" ? undefined : `${base}/browse/${ticket.key}`}
												draggable={write !== undefined}
												onDragStart={(event) => {
													event.dataTransfer.setData("text/plain", ticket.key);
													event.dataTransfer.effectAllowed = "move";
													setDragging({ key: ticket.key, column: id });
													setOver(undefined);
												}}
												onDragEnd={() => {
													setDragging(undefined);
													setOver(undefined);
												}}
											/>
										</li>
									))}
								</CardList>
							</section>
						);
					})}
				</div>
			)}
		</div>
	);
}

/**
 * A column's card list: its own scroll area, marked `data-more` while more cards lie below the visible part, so the
 * column's foot can show a fade-and-blur cue that more are there.
 */
function CardList({ children }: { readonly children: ReactNode }) {
	const list = useRef<HTMLUListElement>(null);
	const [more, setMore] = useState(false);
	const measure = useCallback(() => {
		const element = list.current;
		if (element === null) return;
		setMore(element.scrollHeight - element.scrollTop - element.clientHeight > 1);
	}, []);
	// After each render (cards added or taken away) and whenever the list's box resizes.
	useEffect(measure);
	useEffect(() => {
		const element = list.current;
		if (element === null || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [measure]);
	return (
		<div className={styles.cardsWrap} data-more={more ? "" : undefined}>
			<ul ref={list} className={styles.cards} onScroll={measure}>
				{children}
			</ul>
		</div>
	);
}

/** One ticket's card: its key (linked to Jira when the board knows its site), type and status, summary, parent, priority, assignee. */
function TicketCard({
	ticket,
	href,
	draggable,
	onDragStart,
	onDragEnd,
}: {
	readonly ticket: Ticket;
	readonly href: string | undefined;
	readonly draggable: boolean;
	readonly onDragStart: (event: DragEvent<HTMLElement>) => void;
	readonly onDragEnd: () => void;
}) {
	const { t } = useMessages(messages);
	const meta = [ticket.issueType, ticket.status].filter((one) => one !== "").join(" · ");
	return (
		<article
			className={styles.card}
			data-ticket={ticket.key}
			draggable={draggable}
			onDragStart={draggable ? onDragStart : undefined}
			onDragEnd={draggable ? onDragEnd : undefined}
		>
			<div className={styles.cardHead}>
				{href === undefined ? (
					<span className={styles.key} data-ticket-key="">
						{ticket.key}
					</span>
				) : (
					<a className={styles.key} data-ticket-key="" href={href} target="_blank" rel="noreferrer">
						{ticket.key}
					</a>
				)}
				{meta !== "" && <span className={styles.meta}>{meta}</span>}
			</div>
			<p className={styles.summary}>{ticket.summary}</p>
			{ticket.parentKey !== "" && (
				<p className={styles.parent} data-ticket-parent={ticket.parentKey}>
					{t("parentOf", ticket.parentKey, ticket.parentSummary)}
				</p>
			)}
			<div className={styles.foot}>
				{ticket.priority !== "" && (
					<Chip.Root variant="outline" density="compact">
						<Chip.Label>{ticket.priority}</Chip.Label>
					</Chip.Root>
				)}
				{ticket.isSubtask && (
					<Chip.Root variant="soft" density="compact">
						<Chip.Label>{t("subtask")}</Chip.Label>
					</Chip.Root>
				)}
				{ticket.assignee !== "" && <span className={styles.assignee}>{ticket.assignee}</span>}
			</div>
		</article>
	);
}

/** A card dropped on another column's line in the transcript: the ticket, its summary and the columns it moves between. */
function MoveRequestBody({ entry }: EntryRendererProps<MoveRequestData>) {
	const { t } = useMessages(messages);
	const { key, summary, from, to } = entry.data;
	const label = (column: Column) => t(COLUMNS.find((one) => one.id === column)?.label ?? "columnTodo");
	return (
		<div className={styles.moveEntry} data-jira-board-move={key}>
			<span className={styles.key}>{key}</span> — {summary} · {label(from)} → {label(to)}
		</div>
	);
}
