// The Jira account's Settings part on page stand-ins (`/v1/testing/page`): the email and the masked API token field
// write the account's credentials; a token taken clears the field and offers Remove token, which clears the token.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ACCOUNT_READ, AccountSettings } from "../account-settings.tsx";
import { AccountKind } from "../contract.ts";

const pi = ids.workspace("pi");
const account = ids.thing("a1", AccountKind);

/** The account's values, as the test sets them, and the calls the part made. */
type State = {
	email: ReturnType<typeof standInValue<string>>;
	siteUrl: ReturnType<typeof standInValue<string>>;
	hasToken: ReturnType<typeof standInValue<boolean>>;
	calls: { email?: string; siteUrl?: string; token?: string }[];
	cleared: number;
};

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The Settings part, held as its host holds it. */
function Settings() {
	const hold = useThing(AccountKind, pi, account, ACCOUNT_READ);
	return hold.kind === "ready" ? (
		<AccountSettings held={hold.held} readOnly={false} kept={null} route={NO_ROUTE} thing={account} workspace={pi} />
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part over the account stand-in: Read and Edit, the email `email`, no token until one is set. */
async function opened(email = "first.last@example.com"): Promise<PageStandIns & { state: State }> {
	const state: State = {
		email: standInValue(email),
		siteUrl: standInValue("https://example.atlassian.net"),
		hasToken: standInValue(false),
		calls: [],
		cleared: 0,
	};
	const vaultToken = standInValue("");
	const openedPage = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: account, kind: AccountKind.name, name: "Jira account", ticks: ["read", "edit"] }],
			},
			serve: [
				standIn(AccountKind, ({ self }) => ({
					email: () => state.email.watch(self),
					siteUrl: () => state.siteUrl.watch(self),
					hasToken: () => state.hasToken.watch(self),
					vaultToken: () => vaultToken.watch(self),
					setCredentials: async (args) => {
						state.calls.push(args);
						if (args.email !== undefined) state.email.set(args.email);
						if (args.siteUrl !== undefined) state.siteUrl.set(args.siteUrl);
						if (args.token !== undefined) state.hasToken.set(true);
						return null;
					},
					clearToken: async () => {
						state.cleared += 1;
						state.hasToken.set(false);
						return null;
					},
				})),
			],
		},
		context,
	);
	page = openedPage;
	openedPage.render(<Settings />);
	return Object.assign(openedPage, { state });
}

const emailField = () => document.querySelector<HTMLInputElement>("input[data-jira-account-email]");
const tokenField = () => document.querySelector<HTMLInputElement>("input[data-jira-account-token]");
const removeButton = () => document.querySelector<HTMLButtonElement>("[data-jira-account-remove]");

describe("the Jira account's settings", () => {
	it("saves the email and the masked API token, then removes the token", async () => {
		const on = await opened();
		await waitFor(() => assert.equal(emailField()?.value, "first.last@example.com"));
		await on.user.clear(emailField()!);
		await on.user.type(emailField()!, "me@example.com");
		await on.user.tab();
		await waitFor(() => assert.deepEqual(on.state.calls.at(-1), { email: "me@example.com" }));
		// The site address saves the same way.
		const site = document.querySelector<HTMLInputElement>("input[data-jira-account-site]")!;
		await waitFor(() => assert.equal(site.value, "https://example.atlassian.net"));
		await on.user.clear(site);
		await on.user.type(site, "https://other.atlassian.net");
		await on.user.tab();
		await waitFor(() => assert.deepEqual(on.state.calls.at(-1), { siteUrl: "https://other.atlassian.net" }));
		// The token is a masked field, empty until typed: saving it writes it once and clears the field.
		assert.equal(tokenField()?.type, "password");
		assert.equal(tokenField()?.value, "");
		await on.user.type(tokenField()!, "secret-token");
		await on.user.tab();
		await waitFor(() => assert.deepEqual(on.state.calls.at(-1), { token: "secret-token" }));
		await waitFor(() => assert.notEqual(removeButton(), null, "Remove token shows once a token is saved"));
		assert.equal(tokenField()?.value, "", "the secret is not left in the page");
		await on.user.click(removeButton()!);
		await waitFor(() => assert.equal(on.state.cleared, 1));
		await waitFor(() => assert.equal(removeButton(), null));
		assert.deepEqual(on.errors, []);
	});
});
