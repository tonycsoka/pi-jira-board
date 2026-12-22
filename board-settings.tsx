// The board's Settings part: its two JQL queries and its Jira site address. Edit (people, Editor) offers the fields;
// a reader sees the values.
import { Input, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./board.module.css";
import type { BoardKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["mineJql", "subtasksJql", "siteUrl"] as const;

/** The three settings a board holds. */
type Field = (typeof SETTINGS_READ)[number];

/** One field of the part: its key, its label's message and whether it takes a multi-line field. */
const FIELDS: readonly { field: Field; label: "mineJqlLabel" | "subtasksJqlLabel" | "siteUrlLabel"; rows: number }[] = [
	{ field: "mineJql", label: "mineJqlLabel", rows: 2 },
	{ field: "subtasksJql", label: "subtasksJqlLabel", rows: 2 },
	{ field: "siteUrl", label: "siteUrlLabel", rows: 1 },
];

/** A board's settings: JQL queries and site address, fields for Edit (unless shown read-only), lines for a reader. */
export function BoardSettings({ held, readOnly }: ThingSettingsProps<typeof BoardKind, typeof SETTINGS_READ>) {
	const { mineJql, subtasksJql, siteUrl } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	// What the person typed and the server hasn't taken yet, by field; none: the field shows the value as it is now.
	const [drafts, setDrafts] = useState<Partial<Record<Field, string>>>({});
	const current: Record<Field, string> = { mineJql, subtasksJql, siteUrl };
	const save = async (field: Field) => {
		if (edit === undefined) return;
		const draft = drafts[field];
		if (draft === undefined) return;
		// Typed back to the value: nothing to write, and the field follows the value again, unless a write is out.
		if (draft === current[field] && !action.pending) return setDrafts((now) => ({ ...now, [field]: undefined }));
		const sent = draft;
		const args =
			field === "mineJql" ? { mineJql: sent } : field === "subtasksJql" ? { subtasksJql: sent } : { siteUrl: sent };
		// A save while the last one is out goes too (`overlap`): each value typed counts.
		const result = await action.overlap((ctx) => edit.setQueries(args, ctx));
		// Taken: the field follows the value again, unless the person typed on since.
		if (result.kind === "done") setDrafts((now) => (now[field] === sent ? { ...now, [field]: undefined } : now));
	};
	return (
		<Stack gap="small" align="stretch">
			{FIELDS.map(({ field, label, rows }) => (
				<div key={field} className={styles.settingsField}>
					<span className={styles.settingsLabel}>{t(label)}</span>
					{edit === undefined ? (
						<Text className={styles.settingValue} data-setting={field}>
							{current[field]}
						</Text>
					) : rows > 1 ? (
						<TextArea
							monospace
							rows={rows}
							data-setting={field}
							aria-label={t(label)}
							value={drafts[field] ?? current[field]}
							onChange={(event) => {
								const value = event.currentTarget.value;
								setDrafts((now) => ({ ...now, [field]: value }));
							}}
							onBlur={() => void save(field)}
						/>
					) : (
						<Input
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
