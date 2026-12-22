// The Jira account's credentials as the plugin's server code reads them: the seeded account thing's email, site
// address and the vault's token for its API token; the API token itself comes out of Pi's vault only inside
// `withSecret`'s callback. Read as the server (`host.root`), so a caller's role at the account decides nothing.
import { type Ctx, invalid, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { OneThing, type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { AccountKind } from "./contract.ts";
import type { JiraAuth } from "./jira-rest.ts";
import { messages } from "./messages.ts";

/** The Jira account's credentials for a Jira request: the site's address, the email and the API token from the vault. */
export async function jiraAuth(
	runtime: { readonly value: ServerRuntime },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<JiraAuth> {
	return runtime.value.host.root(async (root) => {
		const one = await root.get(OneThing, { kind: AccountKind.name });
		const account = await until(one.thing, (id) => id !== "", root);
		if (account === "") {
			throw invalid("args", "jackdaw.jira-board: no Jira account in Pi", { message: messages.message("noAccount") });
		}
		const things = await root.get(Things, {});
		const pi = await things.pi({}, root);
		const ref = await root.get(AccountKind.contract, { workspace: pi, thing: account });
		const siteUrl = ref.siteUrl?.value ?? "";
		const email = ref.email?.value ?? "";
		const hasToken = ref.hasToken?.value ?? false;
		const token = ref.vaultToken?.value ?? "";
		if (siteUrl === "" || email === "" || !hasToken || token === "") {
			throw invalid("args", "jackdaw.jira-board: the Jira account has no email, site address or API token set", {
				message: messages.message("noCredentials"),
			});
		}
		const secrets = await root.get(Secrets, {});
		const value = await withSecret(
			secrets,
			{ thing: account, token },
			(bytes) => new TextDecoder().decode(bytes),
			root,
		);
		return { siteUrl, email, token: value };
	}, ctx);
}
