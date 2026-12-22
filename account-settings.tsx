// The Jira account's Settings part: the Atlassian account email, the Jira site's address and the Jira API token set,
// replaced or removed. The token is typed into a masked field and goes straight to Pi's vault in the server's method:
// it is never held in state, read back to the page, or shown.
import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./board.module.css";
import type { AccountKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const ACCOUNT_READ = ["email", "siteUrl", "hasToken"] as const;

/** A Jira account's settings: its email, site address and API token for Edit (unless shown read-only), lines for a reader. */
export function AccountSettings({ held, readOnly }: ThingSettingsProps<typeof AccountKind, typeof ACCOUNT_READ>) {
	const { email, siteUrl, hasToken } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	// What the person typed and the server hasn't taken yet: none means the fields show the values as they are now.
	const [emailDraft, setEmailDraft] = useState<string>();
	const [siteDraft, setSiteDraft] = useState<string>();
	const [tokenDraft, setTokenDraft] = useState<string>();
	const saveText = async (field: "email" | "siteUrl", draft: string, current: string) => {
		if (edit === undefined) return;
		const clear = () => (field === "email" ? setEmailDraft(undefined) : setSiteDraft(undefined));
		if (draft === current && !action.pending) return clear();
		const sent = draft;
		const result = await action.overlap((ctx) =>
			edit.setCredentials(field === "email" ? { email: sent } : { siteUrl: sent }, ctx),
		);
		if (result.kind === "done") {
			if (field === "email") setEmailDraft((now) => (now === sent ? undefined : now));
			else setSiteDraft((now) => (now === sent ? undefined : now));
		}
	};
	const saveToken = async () => {
		if (edit === undefined || tokenDraft === undefined || tokenDraft === "") return;
		const sent = tokenDraft;
		const result = await action.overlap((ctx) => edit.setCredentials({ token: sent }, ctx));
		// Taken: the field clears, so the secret is not left in the page.
		if (result.kind === "done") setTokenDraft((now) => (now === sent ? undefined : now));
	};
	return (
		<Stack gap="small" align="stretch">
			<div className={styles.settingsField}>
				<span className={styles.settingsLabel}>{t("emailLabel")}</span>
				{edit === undefined ? (
					<Text data-jira-account-email="">{email}</Text>
				) : (
					<Input
						data-jira-account-email=""
						aria-label={t("emailLabel")}
						value={emailDraft ?? email}
						onChange={(event) => setEmailDraft(event.currentTarget.value)}
						onBlur={() => void saveText("email", emailDraft ?? email, email)}
					/>
				)}
			</div>
			<div className={styles.settingsField}>
				<span className={styles.settingsLabel}>{t("siteUrlLabel")}</span>
				{edit === undefined ? (
					<Text data-jira-account-site="">{siteUrl}</Text>
				) : (
					<Input
						data-jira-account-site=""
						aria-label={t("siteUrlLabel")}
						value={siteDraft ?? siteUrl}
						onChange={(event) => setSiteDraft(event.currentTarget.value)}
						onBlur={() => void saveText("siteUrl", siteDraft ?? siteUrl, siteUrl)}
					/>
				)}
			</div>
			<div className={styles.settingsField}>
				<span className={styles.settingsLabel}>{t("tokenLabel")}</span>
				{edit === undefined ? (
					<Text data-jira-account-token="">{hasToken ? t("tokenSaved") : t("noToken")}</Text>
				) : (
					<>
						<Input
							data-jira-account-token=""
							type="password"
							aria-label={t("tokenLabel")}
							placeholder={hasToken ? t("tokenSaved") : t("noToken")}
							value={tokenDraft ?? ""}
							onChange={(event) => setTokenDraft(event.currentTarget.value)}
							onBlur={() => void saveToken()}
						/>
						{hasToken && tokenDraft === undefined && (
							<Button
								data-jira-account-remove=""
								pending={action.pending}
								onClick={() => void action.run((ctx) => edit.clearToken(ctx))}
							>
								{t("removeToken")}
							</Button>
						)}
					</>
				)}
			</div>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
