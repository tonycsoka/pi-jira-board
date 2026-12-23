// The board's Settings part: its two JQL queries and its scheduled sync (a cron expression). Edit (people, Editor)
// offers the fields; a reader sees the values. The Jira site's address is the Jira account's, not the board's: the
// board's cached copy follows it at each sync.
import { Input, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./board.module.css";
import type { BoardKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["mineJql", "subtasksJql", "syncSchedule"] as const;

/** The two queries the part edits as multi-line fields. */
type QueryField = "mineJql" | "subtasksJql";

/** One query field of the part: its key and its label's message. */
const QUERIES: readonly { field: QueryField; label: "mineJqlLabel" | "subtasksJqlLabel" }[] = [
	{ field: "mineJql", label: "mineJqlLabel" },
	{ field: "subtasksJql", label: "subtasksJqlLabel" },
];

/** A board's settings: its JQL queries and sync schedule, fields for Edit (unless shown read-only), lines for a reader. */
export function BoardSettings({ held, readOnly }: ThingSettingsProps<typeof BoardKind, typeof SETTINGS_READ>) {
	const { mineJql, subtasksJql, syncSchedule } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	// What the person typed and the server hasn't taken yet, by field; none: the field shows the value as it is now.
	const [drafts, setDrafts] = useState<Partial<Record<QueryField, string>>>({});
	const [scheduleDraft, setScheduleDraft] = useState<string>();
	const current: Record<QueryField, string> = { mineJql, subtasksJql };
	const save = async (field: QueryField) => {
		if (edit === undefined) return;
		const draft = drafts[field];
		if (draft === undefined) return;
		// Typed back to the value: nothing to write, and the field follows the value again, unless a write is out.
		if (draft === current[field] && !action.pending) return setDrafts((now) => ({ ...now, [field]: undefined }));
		const sent = draft;
		const args = field === "mineJql" ? { mineJql: sent } : { subtasksJql: sent };
		// A save while the last one is out goes too (`overlap`): each value typed counts.
		const result = await action.overlap((ctx) => edit.setQueries(args, ctx));
		// Taken: the field follows the value again, unless the person typed on since.
		if (result.kind === "done") setDrafts((now) => (now[field] === sent ? { ...now, [field]: undefined } : now));
	};
	const saveSchedule = async () => {
		if (edit === undefined || scheduleDraft === undefined) return;
		if (scheduleDraft === syncSchedule && !action.pending) return setScheduleDraft(undefined);
		const sent = scheduleDraft;
		const result = await action.overlap((ctx) => edit.setSchedule({ schedule: sent }, ctx));
		if (result.kind === "done") setScheduleDraft((now) => (now === sent ? undefined : now));
	};
	return (
		<Stack gap="small" align="stretch">
			{QUERIES.map(({ field, label }) => (
				<div key={field} className={styles.settingsField}>
					<span className={styles.settingsLabel}>{t(label)}</span>
					{edit === undefined ? (
						<Text className={styles.settingValue} data-setting={field}>
							{current[field]}
						</Text>
					) : (
						<TextArea
							monospace
							rows={2}
							data-setting={field}
							aria-label={t(label)}
							value={drafts[field] ?? current[field]}
							onChange={(event) => {
								const value = event.currentTarget.value;
								setDrafts((now) => ({ ...now, [field]: value }));
							}}
							onBlur={() => void save(field)}
						/>
					)}
				</div>
			))}
			<div className={styles.settingsField}>
				<span className={styles.settingsLabel}>{t("scheduleLabel")}</span>
				{edit === undefined ? (
					<Text className={styles.settingValue} data-setting="syncSchedule">
						{syncSchedule}
					</Text>
				) : (
					<Input
						data-setting="syncSchedule"
						aria-label={t("scheduleLabel")}
						value={scheduleDraft ?? syncSchedule}
						onChange={(event) => setScheduleDraft(event.currentTarget.value)}
						onBlur={() => void saveSchedule()}
					/>
				)}
				<Text className={styles.settingsHint}>{t("scheduleHint")}</Text>
			</div>
			<ErrorLine text={action.error} />
			<Text>{t("accountHint")}</Text>
		</Stack>
	);
}
