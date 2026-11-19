import {
	buildMimoRedeemCards,
	redeemSummaryText,
	redeemCardRows
} from "../src/utilities/mimo/card";
import { renderSettingsPreview } from "../src/utilities/mimo/presentation";
import { rewardIcon } from "../src/utilities/mimo/rewards";

const payload = {
	source: "mimo" as const,
	locale: "tw",
	at: 1793628000000,
	points: { earned: 30, spent: 100, remaining: 15 },
	accounts: [
		{
			nickname: "測試開拓者",
			uid: "800000001",
			codes: [
				{
					code: "NEVER_SHOW_PRIVATE",
					privateCode: true,
					status: "success" as const,
					rewardDetails: [
						{
							name: "Stellar Jade",
							kind: "stellarJade",
							quantity: 60
						},
						{ name: "Credit", kind: "credit", quantity: 10000 }
					]
				},
				{
					code: "PENDING_PRIVATE",
					privateCode: true,
					status: "awaiting" as const,
					rewardDetails: [
						{
							name: "Traveler's Guide",
							kind: "travelersGuide",
							quantity: 5
						}
					]
				}
			]
		}
	]
};
test.each(["tw", "cn", "en"])(
	"renders HSR %s rewards and points with private codes removed from fallback text",
	async locale => {
		const pages = await buildMimoRedeemCards({ ...payload, locale });
		expect(pages).toHaveLength(1);
		expect(pages[0]!.subarray(1, 4).toString()).toBe("PNG");
		const summary = redeemSummaryText({ ...payload, locale });
		expect(summary).not.toContain("PRIVATE");
		expect(summary).toContain("+30");
		expect(summary).toContain("-100");
		expect(redeemCardRows(payload).map(row => row.result.status)).toEqual([
			"success",
			"success",
			"awaiting"
		]);
	}
);
test("supports points-only receipts and multi-page reward history", async () => {
	expect(
		await buildMimoRedeemCards({
			...payload,
			accounts: [{ ...payload.accounts[0]!, codes: [] }]
		})
	).toHaveLength(1);
	expect(
		await buildMimoRedeemCards({
			...payload,
			accounts: [
				{
					...payload.accounts[0]!,
					codes: Array(15).fill(payload.accounts[0]!.codes[0])
				}
			]
		})
	).toHaveLength(5);
});
test("settings previews use HSR reward icons", async () => {
	const png = await renderSettingsPreview("tw", "Auto Mimo", [
		{
			name: "星瓊",
			icon: rewardIcon("stellarJade"),
			selected: true,
			rank: 1
		}
	]);
	expect(png.subarray(1, 4).toString()).toBe("PNG");
});
