jest.mock("../src/utilities/accountStore.js", () => ({
	getHoyolabs: jest.fn()
}));
jest.mock("../src/utilities/mimo/panelUi.js", () => ({
	openSettingPanel: jest.fn()
}));
jest.mock("../src/utilities/mimo/presentation.js", () => ({
	uiLocale: () => "tw",
	uiText: (_l: string, key: string) => key
}));
jest.mock("../src/utilities/mimo/runtime.js", () => ({
	getMimoStore: () => mockStore,
	mimoAccount: jest.fn()
}));
jest.mock("../src/utilities/mimo/api.js", () => ({ MimoApi: jest.fn() }));
jest.mock("../src/utilities/mimo/card.js", () => ({
	buildMimoRedeemCards: jest.fn()
}));
import { openMimoSettings } from "../src/utilities/mimo/panel.js";
import { getHoyolabs } from "../src/utilities/accountStore.js";
import { openSettingPanel } from "../src/utilities/mimo/panelUi.js";
import { MimoApi } from "../src/utilities/mimo/api.js";
import { defaultMimoConfig } from "../src/utilities/mimo/store.js";
const mockStore = { get: jest.fn(), save: jest.fn((c: any) => c) };
async function panel(invalid = true) {
	jest.mocked(getHoyolabs).mockResolvedValue([
		{
			ltuid_v2: "foreign",
			cookie: "cookie",
			characters: [{ uid: "600000001" }]
		},
		{
			ltuid_v2: "mine",
			cookie: "cookie",
			invalid,
			characters: [{ uid: "800000001" }]
		}
	] as any);
	mockStore.get.mockImplementation((id: string) =>
		id === "foreign" ? { owner: "someone-else" } : undefined
	);
	await openMimoSettings(
		{} as any,
		{ user: { id: "owner" }, deferred: true } as any,
		{ get: async () => "tw" }
	);
	return jest.mocked(openSettingPanel).mock.calls[0]![1] as any;
}
test("does not expose another user's account or fetch rewards with an invalid login", async () => {
	const s = await panel();
	expect(s.data.accounts.map((a: any) => a.ltuid)).toEqual(["mine"]);
	await expect(s.action(s, "edit-rewards", {})).rejects.toThrow("auth");
	expect(MimoApi).not.toHaveBeenCalled();
});
test("notification settings can be disabled even if the account login expired", async () => {
	const s = await panel();
	await s.action(s, "edit-notification", {});
	s.draft.notifyType = "off";
	await s.action(s, "save", {});
	expect(mockStore.save).toHaveBeenCalled();
	expect(MimoApi).not.toHaveBeenCalled();
});
test("an enabled account can be stopped even when its login expired", async () => {
	const s = await panel();
	s.draft = {
		...defaultMimoConfig("owner", "mine", "800000001"),
		enabled: true
	};
	await s.action(s, "toggle", {});
	expect(mockStore.save).toHaveBeenCalledWith(
		expect.objectContaining({ enabled: false }),
		expect.anything(),
		expect.anything()
	);
});
test("saving a channel requires user and bot permissions", async () => {
	const s = await panel(false);
	s.page = "notification";
	s.draft.notifyType = "channel";
	s.draft.channelId = "not-in-guild";
	await expect(s.action(s, "save", {})).rejects.toThrow("invalid");
	expect(mockStore.save).not.toHaveBeenCalled();
});

test("multi-server migration asks for a recipient instead of reporting a login error", async () => {
	const s = await panel(false);
	s.draft.uid = "";
	await s.action(s, "toggle", {});
	expect(s.page).toBe("account");
	expect(s.notice).toBe("choose");
	expect(mockStore.save).not.toHaveBeenCalled();
});
