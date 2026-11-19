import axios from "axios";

const mockLoadStarRailRes = jest.fn(async (_locale?: unknown, _options?: unknown) => {
	throw new Error("bundle probe");
});

jest.mock("axios");
jest.mock("@/utilities/hsr/starRailRes.js", () => ({
	loadStarRailRes: (locale: unknown, options?: unknown) =>
		options === undefined
			? mockLoadStarRailRes(locale)
			: mockLoadStarRailRes(locale, options)
}));

import {
	clearEnkaCache,
	requestPlayerData
} from "@/utilities/hsr/playerData";

const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("public UID locale routing", () => {
	beforeEach(() => {
		clearEnkaCache();
		mockLoadStarRailRes.mockClear();
		mockedAxios.get.mockResolvedValue({
			data: {
				uid: "800000001",
				ttl: 60,
				detailInfo: {
					uid: 800000001,
					nickname: "Player",
					level: 70,
					avatarDetailList: [{ avatarId: 1502, level: 80, promotion: 6, rank: 0 }]
				}
			}
		});
	});

	it.each(["tw", "cn", "en"] as const)(
		"loads the %s StarRailRes bundle",
		async locale => {
			await requestPlayerData("800000001", locale);
			expect(mockLoadStarRailRes).toHaveBeenLastCalledWith(locale);
		}
	);
});
