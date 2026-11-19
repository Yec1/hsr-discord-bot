const mockDb = {
	get: jest.fn(),
	set: jest.fn(),
	delete: jest.fn()
};
const mockSendRestMessage = jest.fn();
const mockSendRestDm = jest.fn();
const mockBuildDailyCard = jest.fn();
const mockClient = {
	users: { fetch: jest.fn() },
	cluster: { broadcastEval: jest.fn() },
	rest: { get: jest.fn() }
};

jest.mock("@/index.js", () => ({
	client: mockClient,
	cluster: { id: 0 },
	database: mockDb
}));

jest.mock("@/utilities/core/config.js", () => ({
	loadConfig: () => ({ LOGWEBHOOK: "not-a-valid-webhook-url", ERRWEBHOOK: "" })
}));

jest.mock("@/utilities/core/webhook.js", () => ({
	createWebhookClient: () => null
}));

jest.mock("@/utilities/core/logger.js", () => ({
	__esModule: true,
	default: class MockLogger {
		info(): void {}
		warn(): void {}
		error(): void {}
		success(): void {}
		command(): void {}
	}
}));

jest.mock("@/utilities/core/sendRestMessage.js", () => ({
	sendRestMessage: (...args: unknown[]) => mockSendRestMessage(...args),
	sendRestDm: (...args: unknown[]) => mockSendRestDm(...args)
}));

jest.mock("@/utilities/canvas/dailyCard.js", () => ({
	buildHSRDailyCard: (...args: unknown[]) => mockBuildDailyCard(...args)
}));

jest.mock("@yeci226/hoyoapi", () => ({
	HonkaiStarRail: jest.fn(),
	LanguageEnum: {
		TRADIIONAL_CHINESE: "tw",
		SIMPLIFIED_CHINESE: "cn",
		ENGLISH: "en"
	}
}));

import { AutoDailySignSystem } from "@/utilities/hsr/autoDaily";

describe("HSR auto-daily delivery integration", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockBuildDailyCard.mockResolvedValue(Buffer.from("synthetic-png"));
		mockDb.set.mockResolvedValue(undefined);
	});

	it("does not send a DM when channel delivery fails", async () => {
		mockSendRestMessage.mockRejectedValue(new Error("channel failed"));
		mockSendRestDm.mockResolvedValue(undefined);
		const service = new AutoDailySignSystem(mockClient as any);

		await expect(
			service.sendSuccessMessage(
				"channel-1",
				{
					locale: "en",
					nickname: "Test",
					uid: "800000001",
					status: "success",
					totalDays: 1,
					month: 8,
					todayReward: { name: "Reward", count: 1 },
					nextRewards: [
						{ name: "Next 1", count: 1 },
						{ name: "Next 2", count: 1 },
						{ name: "Next 3", count: 1 }
					]
				},
				"",
				"user-1"
			)
		).resolves.toBe(false);
		expect(mockSendRestMessage).toHaveBeenCalledTimes(1);
		expect(mockSendRestDm).not.toHaveBeenCalled();
	});

	it("uses DM only when the stored setting is explicitly dm", async () => {
		mockSendRestMessage.mockResolvedValue(undefined);
		mockSendRestDm.mockResolvedValue(undefined);
		const service = new AutoDailySignSystem(mockClient as any);

		await expect(
			service.sendSuccessMessage(
				"channel-1",
				{
					locale: "en",
					nickname: "Test",
					uid: "800000001",
					status: "success",
					totalDays: 1,
					month: 8,
					todayReward: { name: "Reward", count: 1 },
					nextRewards: [
						{ name: "Next 1", count: 1 },
						{ name: "Next 2", count: 1 },
						{ name: "Next 3", count: 1 }
					]
				},
				"",
				"user-1",
				"dm"
			)
		).resolves.toBe(true);
		expect(mockSendRestDm).toHaveBeenCalledTimes(1);
		expect(mockSendRestMessage).not.toHaveBeenCalled();
	});

	it("does not send an error notification by DM when its channel fails", async () => {
		mockSendRestMessage.mockRejectedValue(new Error("channel failed"));
		mockSendRestDm.mockResolvedValue(undefined);
		const service = new AutoDailySignSystem(mockClient as any);

		await service.sendErrorMessage(
			"channel-1",
			{ content: "failure", embeds: [] },
			"user-1"
		);

		expect(mockSendRestMessage).toHaveBeenCalledTimes(1);
		expect(mockSendRestDm).not.toHaveBeenCalled();
	});
});

test("statistics stay local even when LOGWEBHOOK is configured", async () => {
 jest.clearAllMocks();
 const service = new AutoDailySignSystem(mockClient as any);
 await expect(service.updateStatistics(Date.now(), "test")).resolves.toBeUndefined();
 expect(service.getStats().total).toBe(0);
 expect(mockSendRestMessage).not.toHaveBeenCalled();
 expect(mockSendRestDm).not.toHaveBeenCalled();
});
