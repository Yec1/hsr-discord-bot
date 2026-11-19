import axios from "axios";
import { clearEnkaCache, requestEnkaPlayer } from "@/utilities/hsr/playerData.js";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

const body = (uid: string) => ({
	ttl: 60,
	detailInfo: { uid: Number(uid), nickname: "p", level: 70, avatarDetailList: [{ avatarId: 1502 }] }
});

describe("Enka response cache bounds", () => {
	beforeEach(() => {
		clearEnkaCache();
		mockedAxios.get.mockImplementation(async (url: string) => ({ data: body(url.split("/").pop()!) }));
	});
	afterEach(() => jest.restoreAllMocks());

	it("refetches after the entry has expired", async () => {
		const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
		await requestEnkaPlayer("800000001");
		await requestEnkaPlayer("800000001");
		expect(mockedAxios.get).toHaveBeenCalledTimes(1);
		now.mockReturnValue(1_000_000 + 61_000);
		await requestEnkaPlayer("800000001");
		expect(mockedAxios.get).toHaveBeenCalledTimes(2);
	});

	it("keeps at most 200 entries, evicting the least recently used", async () => {
		const uid = (n: number) => String(800000000 + n);
		for (let i = 0; i < 200; i++) await requestEnkaPlayer(uid(i));
		await requestEnkaPlayer(uid(0)); // hit: refreshes 0
		expect(mockedAxios.get).toHaveBeenCalledTimes(200);
		await requestEnkaPlayer(uid(200)); // 201st entry evicts uid(1), not uid(0)
		expect(mockedAxios.get).toHaveBeenCalledTimes(201);
		await requestEnkaPlayer(uid(0));
		expect(mockedAxios.get).toHaveBeenCalledTimes(201);
		await requestEnkaPlayer(uid(1));
		expect(mockedAxios.get).toHaveBeenCalledTimes(202);
	});
});
