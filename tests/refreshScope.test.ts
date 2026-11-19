jest.mock("@/index.js", () => ({
	database: {
		get: jest.fn(),
		set: jest.fn(),
		delete: jest.fn(),
		has: jest.fn()
	},
	client: {}
}));

jest.mock("@/utilities/accountStore.js", () => ({
	getLegacyAccountAtIndex: jest.fn(async () => ({
		uid: "800000001",
		cookie: "ltuid_v2=synthetic; cookie_token_v2=old"
	})),
	updateAccountCookieAtIndex: jest.fn(async () => ({
		uid: "800000001",
		cookie: "ltuid_v2=synthetic; cookie_token_v2=new",
		nickname: null,
		lastUpdate: "2026-08-14T00:00:00.000Z",
		invalid: true
	})),
	getLegacyAccounts: jest.fn(async () => [])
}));

jest.mock("@/utilities/core/config.js", () => ({
	loadConfig: jest.fn(() => ({}))
}));

jest.mock("@/utilities/core/proxy.js", () => ({
	withProxy: jest.fn(async (_proxy: unknown, operation: () => unknown) =>
		operation()
	)
}));

import {
	autoRefreshCookie,
	updateCookie,
	updateTokensBySToken
} from "@/utilities/index";
import { updateAccountCookieAtIndex } from "@/utilities/accountStore";

const mockedUpdateAccountCookieAtIndex =
	updateAccountCookieAtIndex as jest.MockedFunction<
		typeof updateAccountCookieAtIndex
	>;

const jsonResponse = (body: unknown): Response =>
	({
		ok: true,
		status: 200,
		text: jest.fn(async () => JSON.stringify(body)),
		json: jest.fn(async () => body)
	} as unknown as Response);

describe("feature-scoped refresh writes", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		(globalThis.fetch as unknown as jest.Mock) = jest
			.fn()
			.mockResolvedValue(
				jsonResponse({
					code: 200,
					data: { cookie_info: { cookie_token: "new" } }
				})
			);
	});

	it("does not restore general validity for a redeem-scoped cookie write", async () => {
		await updateCookie(
			"discord-user",
			0,
			"ltuid_v2=synthetic; ltoken_v2=old",
			"redeem"
		);

		expect(mockedUpdateAccountCookieAtIndex).toHaveBeenCalledWith(
			expect.anything(),
			"discord-user",
			0,
			expect.any(String),
			{ restoreValidity: false }
		);
	});

	it("does not restore general validity for a redeem-scoped stoken exchange", async () => {
		(globalThis.fetch as unknown as jest.Mock).mockResolvedValueOnce(
			jsonResponse({
				retcode: 0,
				data: {
					tokens: [
						{ token_type: 2, token: "new-ltoken" },
						{ token_type: 4, token: "new-cookie-token" }
					]
				}
			})
		);

		await updateTokensBySToken(
			"discord-user",
			0,
			{
				stoken: "synthetic",
				ltuid_v2: "synthetic",
				ltmid_v2: "synthetic"
			},
			[
				"ltuid_v2=synthetic",
				"ltoken_v2=old",
				"cookie_token_v2=old"
			],
			"800000001",
			"redeem"
		);

		expect(mockedUpdateAccountCookieAtIndex).toHaveBeenCalledWith(
			expect.anything(),
			"discord-user",
			0,
			expect.any(String),
			{ restoreValidity: false }
		);
	});

	it("propagates redeem scope through the auto-refresh fallback", async () => {
		const fetchMock = globalThis.fetch as unknown as jest.Mock;
		fetchMock.mockReset();
		fetchMock
			.mockResolvedValueOnce(
				jsonResponse({ retcode: 10001, message: "expired" })
			)
			.mockResolvedValueOnce(
				jsonResponse({ retcode: 10001, message: "expired" })
			)
			.mockResolvedValueOnce(
				jsonResponse({
					code: 200,
					data: { cookie_info: { cookie_token: "new" } }
				})
			);

		await expect(
			autoRefreshCookie(
				"discord-user",
				0,
				"ltuid_v2=synthetic; ltoken_v2=old",
				"redeem"
			)
		).resolves.toMatchObject({ success: true });

		expect(fetchMock).toHaveBeenCalledTimes(3);
		expect(mockedUpdateAccountCookieAtIndex).toHaveBeenCalledWith(
			expect.anything(),
			"discord-user",
			0,
			expect.any(String),
			{ restoreValidity: false }
		);
	});

});
