import type axiosType from "axios";

jest.mock("axios");
jest.mock("@/index.js", () => ({ database: { get: jest.fn(), set: jest.fn(), delete: jest.fn() } }));

describe("wallpaperManager failure backoff", () => {
	let getBgPool: typeof import("@/utilities/hsr/wallpaperManager.js").getBgPool;
	let mockedAxios: jest.Mocked<typeof axiosType>;
	beforeEach(async () => {
		// fresh module state per test; re-import axios so we hold the same mock the module uses
		jest.resetModules();
		jest.spyOn(console, "error").mockImplementation(() => {});
		jest.spyOn(console, "log").mockImplementation(() => {});
		mockedAxios = (await import("axios")).default as jest.Mocked<typeof axiosType>;
		({ getBgPool } = await import("@/utilities/hsr/wallpaperManager.js"));
	});
	afterEach(() => jest.restoreAllMocks());

	it("does not retry the remote for 5 minutes after a failure, then retries", async () => {
		mockedAxios.get.mockRejectedValue(new Error("down"));
		const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
		await getBgPool();
		const callsAfterFirst = mockedAxios.get.mock.calls.length;
		expect(callsAfterFirst).toBeGreaterThan(0);

		now.mockReturnValue(1_000_000 + 4 * 60_000);
		await getBgPool();
		expect(mockedAxios.get).toHaveBeenCalledTimes(callsAfterFirst);

		now.mockReturnValue(1_000_000 + 5 * 60_000 + 1);
		await getBgPool();
		expect(mockedAxios.get.mock.calls.length).toBeGreaterThan(callsAfterFirst);
	});
});
