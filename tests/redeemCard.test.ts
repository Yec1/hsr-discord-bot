import { createCanvas } from "@napi-rs/canvas";
import {
	buildHSRRedeemCards,
	paginateHSRRedeemCodes,
	type HSRRedeemCodeResult
} from "@/utilities/canvas/redeemCard.js";

const success = (code: string, rewards?: string): HSRRedeemCodeResult => ({
	code,
	status: "success",
	...(rewards !== undefined ? { rewards } : {})
});

// Snapshot of the live hoyo-codes list: 28 reward tiles across 13 codes.
const LIVE_CODES: HSRRedeemCodeResult[] = [
	success("5S6ZHRWTDNJB", "60 stellar jade"),
	success(
		"4TKSX77Y58QK",
		"30 stellar jade, three traveler’s guides, five condensed aether, four lost gold fragments, and 20k credits"
	),
	success(
		"STARRAILGIFT",
		"50 stellar jade, 10k credits, two traveler’s guides, and five bottled soda"
	),
	success("PEARLAPPRAISE", "three traveler's guides and two cold jokes"),
	success("IFYOUAREREADINGTHIS", "60 stellar jade and one fuel"),
	success("FAREWELL", "60 stellar jade and one fuel"),
	success("CTK5DRQVT48F", ""),
	success("CREATIONNYMPH", "60 stellar jade and one fuel"),
	success("OMEGA", "60 stellar jade and one fuel"),
	success("DSLSPNBREASP", "50 stellar jade and 10k credits"),
	success("AHABLESSYOU", "Stellar Jade x100, Refined Aether x4"),
	success("NEVERGONNAMAKE", "Stellar Jade x100, Traveler's Guide x5"),
	success("NEVERGONNAGIVE", "Stellar Jade x100, Credit x50000")
];

describe("paginateHSRRedeemCodes", () => {
	it("fits the live code list on four pages without splitting a code", () => {
		const pages = paginateHSRRedeemCodes(LIVE_CODES);

		expect(pages.map(page => page.groups.length)).toEqual([2, 3, 5, 3]);
		expect(
			pages.flatMap(page => page.groups.map(group => group.result.code))
		).toEqual(LIVE_CODES.map(code => code.code));
	});

	it("lists successes before every other outcome", () => {
		const pages = paginateHSRRedeemCodes([
			{ code: "BAD", status: "invalid" },
			success("GOOD", "60 stellar jade")
		]);

		expect(pages).toHaveLength(1);
		expect(pages[0]!.groups.map(group => group.result.code)).toEqual([
			"GOOD"
		]);
		expect(pages[0]!.rows.map(row => row.code)).toEqual(["BAD"]);
	});

	it.each(["invalid", "failed", "already_claimed"] as const)(
		"never gives a %s code reward tiles",
		status => {
			const [page] = paginateHSRRedeemCodes([
				{ code: "NOPE", status, rewards: "60 stellar jade" }
			]);

			expect(page!.groups).toEqual([]);
			expect(page!.rows.map(row => row.code)).toEqual(["NOPE"]);
		}
	);

	it("gives an oversized code its own page instead of looping forever", () => {
		const oversized = success(
			"HUGE",
			Array.from({ length: 10 }, (_, i) => `item${i} x1`).join(", ")
		);

		const pages = paginateHSRRedeemCodes([
			success("A", "60 stellar jade"),
			oversized,
			success("B", "60 stellar jade")
		]);

		expect(
			pages.map(page => page.groups.map(group => group.result.code))
		).toEqual([["A"], ["HUGE"], ["B"]]);
	});

	it("wraps long failure lists after eighteen rows", () => {
		const codes = Array.from({ length: 19 }, (_, i) => ({
			code: `BAD${i}`,
			status: "invalid" as const
		}));

		expect(
			paginateHSRRedeemCodes(codes).map(page => page.rows.length)
		).toEqual([18, 1]);
	});

	it("still produces one page when there are no codes", () => {
		expect(paginateHSRRedeemCodes([])).toEqual([{ groups: [], rows: [] }]);
	});
});

describe("buildHSRRedeemCards", () => {
	const context = Object.getPrototypeOf(
		createCanvas(1, 1).getContext("2d")
	) as { fillText: unknown; drawImage: unknown };
	let fillText: jest.SpyInstance;
	let drawImage: jest.SpyInstance;
	const drawnText = () => fillText.mock.calls.map(call => String(call[0]));

	beforeEach(() => {
		fillText = jest.spyOn(context as never, "fillText" as never);
		drawImage = jest.spyOn(context as never, "drawImage" as never);
	});

	afterEach(() => jest.restoreAllMocks());

	it("renders one 920px wide PNG per page", async () => {
		const pages = await buildHSRRedeemCards(
			{ uid: "800123456", codes: LIVE_CODES },
			"tw"
		);

		expect(pages).toHaveLength(4);
		for (const page of pages) {
			expect(page.subarray(1, 4).toString()).toBe("PNG");
			expect(page.readUInt32BE(16)).toBe(920);
		}
	});

	const heightOf = async (codes: HSRRedeemCodeResult[]) => {
		const [page] = await buildHSRRedeemCards({ uid: "800123456", codes }, "tw");
		return page!.readUInt32BE(20);
	};
	const FIVE_REWARDS = "1 fuel, 2 fuel, 3 fuel, 4 fuel, 5 fuel";

	it("places two-reward codes side by side", async () => {
		const single = await heightOf([success("A", "1 fuel and 2 fuel")]);
		const pair = await heightOf([
			success("A", "1 fuel and 2 fuel"),
			success("B", "1 fuel and 2 fuel")
		]);

		expect(pair).toBe(single);
	});

	it("fits a single-reward code beside a five-reward code", async () => {
		const alone = await heightOf([success("A", FIVE_REWARDS)]);
		const together = await heightOf([
			success("A", FIVE_REWARDS),
			success("B", "1 fuel")
		]);

		expect(together).toBe(alone);
	});

	it("shows the full UID and the nickname", async () => {
		await buildHSRRedeemCards(
			{
				uid: "800123456",
				nickname: "銀河球棒俠",
				codes: [success("A", "60 stellar jade")]
			},
			"tw"
		);

		expect(drawnText()).toEqual(
			expect.arrayContaining(["UID 800123456", "銀河球棒俠"])
		);
	});

	it("draws localized reward names with grouped quantities", async () => {
		await buildHSRRedeemCards(
			{
				uid: "800123456",
				codes: [success("A", "Stellar Jade x100, Credit x50000")]
			},
			"tw"
		);

		expect(drawnText()).toEqual(
			expect.arrayContaining([
				"星瓊",
				"× 100",
				"信用點",
				"× 50,000",
				"自動兌換",
				"兌換成功",
				"2 項"
			])
		);
	});

	it("switches every label with the locale", async () => {
		await buildHSRRedeemCards(
			{
				uid: "800123456",
				title: "Custom Title",
				codes: [success("A", "60 stellar jade")]
			},
			"en"
		);

		expect(drawnText()).toEqual(
			expect.arrayContaining([
				"Custom Title",
				"Redeem successful",
				"Stellar Jade",
				"Rewards will be sent via in-game mail"
			])
		);
		expect(drawnText()).not.toContain("兌換成功");
	});

	it("prints the redeem time in UTC+8", async () => {
		await buildHSRRedeemCards(
			{ uid: "800123456", codes: [] },
			"tw",
			Date.UTC(2026, 9, 31, 13, 30)
		);

		expect(drawnText()).toContain("2026/10/31 21:30 · UTC+8");
	});

	it("draws the page counter only on multi-page cards", async () => {
		await buildHSRRedeemCards(
			{ uid: "800123456", codes: [success("A", "60 stellar jade")] },
			"en"
		);
		expect(drawnText().filter(text => /^\d+ \/ \d+$/.test(text))).toEqual(
			[]
		);

		fillText.mockClear();
		await buildHSRRedeemCards({ uid: "800123456", codes: LIVE_CODES }, "en");
		expect(drawnText().filter(text => /^\d+ \/ \d+$/.test(text))).toEqual([
			"1 / 4",
			"2 / 4",
			"3 / 4",
			"4 / 4"
		]);
	});

	it("does not draw the rewards of a code that was not redeemed", async () => {
		await buildHSRRedeemCards(
			{
				uid: "800123456",
				codes: [
					{ code: "OLD", status: "invalid", rewards: "60 stellar jade" }
				]
			},
			"tw"
		);

		expect(drawnText()).toEqual(
			expect.arrayContaining(["OLD", "無效或過期"])
		);
		expect(drawnText()).not.toContain("星瓊");
	});

	it("shows the failure detail on the status row", async () => {
		await buildHSRRedeemCards(
			{ uid: "800123456", codes: [{ code: "A", status: "failed", detail: "Cookie expired" }] },
			"en"
		);

		expect(drawnText()).toContain("Cookie expired");
	});

	it("tells the reader when a redeemed code has no known rewards", async () => {
		await buildHSRRedeemCards(
			{ uid: "800123456", codes: [success("CTK5DRQVT48F", "")] },
			"tw"
		);

		expect(drawnText()).toContain("獎勵內容未提供");
	});

	it("loads item art only for rewards it recognizes", async () => {
		await buildHSRRedeemCards(
			{ uid: "800123456", codes: [success("A", "two moon cakes")] },
			"en"
		);
		const withoutArt = drawImage.mock.calls.length;

		drawImage.mockClear();
		await buildHSRRedeemCards(
			{ uid: "800123456", codes: [success("A", "60 stellar jade")] },
			"en"
		);

		expect(drawImage.mock.calls.length).toBe(withoutArt + 1);
	});

	it("keeps unknown rewards readable", async () => {
		await buildHSRRedeemCards(
			{ uid: "800123456", codes: [success("A", "two moon cakes")] },
			"en"
		);

		expect(drawnText()).toEqual(
			expect.arrayContaining(["moon cakes", "× 2"])
		);
	});

	it("renders an explicit empty state", async () => {
		const pages = await buildHSRRedeemCards(
			{ uid: "800123456", codes: [] },
			"tw"
		);

		expect(pages).toHaveLength(1);
		expect(drawnText()).toContain("沒有新的兌換碼");
	});
});
