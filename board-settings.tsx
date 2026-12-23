// The board's Settings part: its two JQL queries. Edit (people, Editor) offers the fields; a reader sees the values.
// The Jira site's address is the Jira account's, not the board's: the board's cached copy follows it at each sync.
import { Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./board.module.css";
import type { BoardKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["mineJql", "subtasksJql"] as const;

/** The two settings the part edits. */
type Field = (typeof SETTINGS_READ)[number];

/** One field of the part: its key and its label's message. */
const FIELDS: readonly { field: Field; label: "mineJqlLabel" | "subtasksJqlLabel" }[] = [
	{ field: "mineJql", label: "mineJqlLabel" },
	{ field: "subtasksJql", label: "subtasksJqlLabel" },
];

/** A board's settings: its JQL queries, fields for Edit (unless shown read-only), lines for a reader. */
export function BoardSettings({ held, readOnly }: ThingSettingsProps<typeof BoardKind, typeof SETTINGS_READ>) {
	const { mineJql, subtasksJql } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	// What the person typed and the server hasn't taken yet, by field; none: the field shows the value as it is now.
	const [drafts, setDrafts] = useState<Partial<Record<Field, string>>>({});
	const current: Record<Field, string> = { mineJql, subtasksJql };
	const save = async (field: Field) => {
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
	return (
		<Stack gap="small" align="stretch">
			{FIELDS.map(({ field, label }) => (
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
			<ErrorLine text={action.error} />
			<Text>{t("accountHint")}</Text>
		</Stack>
	);
}
