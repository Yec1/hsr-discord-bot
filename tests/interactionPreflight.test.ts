import { getInteractionPreflight } from "../src/utilities/core/interactionPreflight.js";

type FakeInteraction = {
	commandName: string;
	options: {
		getString: (name: string) => string | null;
	};
};

function fakeInteraction(
	commandName: string,
	option: string | null = null,
): FakeInteraction {
	return {
		commandName,
		options: {
			getString: () => option,
		},
	};
}

describe("interaction preflight", () => {
	it("does not defer or drain account web-login initial replies", () => {
		expect(
			getInteractionPreflight(
				fakeInteraction("account", "BindAccountByWebLogin"),
			),
		).toEqual({
			deferBeforeLocale: false,
			skipLocaleLookup: true,
			skipPendingLoginDrain: true,
		});
	});

	it("does not defer or drain account cookie modals", () => {
		expect(
			getInteractionPreflight(
				fakeInteraction("account", "BindAccountByCookie"),
			),
		).toEqual({
			deferBeforeLocale: false,
			skipLocaleLookup: true,
			skipPendingLoginDrain: true,
		});
	});

	it("does not defer or drain the account setup guide reply", () => {
		expect(
			getInteractionPreflight(
				fakeInteraction("account", "HowToSetUpAccount"),
			),
		).toEqual({
			deferBeforeLocale: false,
			skipLocaleLookup: true,
			skipPendingLoginDrain: true,
		});
	});

	it("defers account view/edit/delete paths before preflight work", () => {
		expect(
			getInteractionPreflight(fakeInteraction("account", "ViewAccount")),
		).toEqual({
			deferBeforeLocale: true,
			skipLocaleLookup: false,
			skipPendingLoginDrain: false,
		});
	});

	it("keeps unrelated commands unchanged", () => {
		expect(getInteractionPreflight(fakeInteraction("profile"))).toEqual({
			deferBeforeLocale: false,
			skipLocaleLookup: false,
			skipPendingLoginDrain: false,
		});
	});

	it("preserves resolver context when reading the account option", () => {
		type ContextualOptions = {
			value: string;
			getString(this: ContextualOptions, name: string): string | null;
		};
		const options: ContextualOptions = {
			value: "BindAccountByCookie",
			getString(this: ContextualOptions) {
				return this.value;
			},
		};

		expect(
			getInteractionPreflight({ commandName: "account", options }),
		).toEqual({
			deferBeforeLocale: false,
			skipLocaleLookup: true,
			skipPendingLoginDrain: true,
		});
	});
});
