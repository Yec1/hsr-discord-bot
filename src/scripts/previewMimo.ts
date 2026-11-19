import { mkdir, writeFile } from "node:fs/promises";
import { buildMimoRedeemCards } from "../utilities/mimo/card.js";
import { renderSettingsPreview } from "../utilities/mimo/presentation.js";
import { rewardIcon, rewardName } from "../utilities/mimo/rewards.js";

const directory = "previews/auto-mimo";
await mkdir(directory, { recursive: true });
for (const locale of ["tw", "cn", "en"] as const) {
	const pages = await buildMimoRedeemCards({
		locale,
		source: "mimo",
		at: Date.UTC(2026, 10, 2, 14),
		points: { earned: 30, spent: 100, remaining: 15 },
		accounts: [
			{
				nickname:
					locale === "en"
						? "Trailblazer · Preview"
						: "開拓者 · 示意圖",
				uid: "800000001",
				codes: [
					{
						code: "",
						privateCode: true,
						status: "success",
						rewardDetails: [
							{
								name: "Stellar Jade",
								kind: "stellarJade",
								quantity: 60
							}
						]
					},
					{
						code: "",
						privateCode: true,
						status: "success",
						rewardDetails: [
							{ name: "Credit", kind: "credit", quantity: 10000 }
						]
					},
					{
						code: "",
						privateCode: true,
						status: "awaiting",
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
	});
	await writeFile(`${directory}/result-${locale}.png`, pages[0]!);
	await writeFile(
		`${directory}/settings-${locale}.png`,
		await renderSettingsPreview(
			locale,
			"Auto Mimo · HSR",
			["stellarJade", "credit", "travelersGuide", "refinedAether"].map(
				(kind, i) => ({
					name: rewardName(kind, locale),
					icon: rewardIcon(kind),
					selected: i < 2,
					...(i < 2 ? { rank: i + 1 } : {})
				})
			)
		)
	);
}
console.log(`Synthetic Mimo previews written to ${directory}`);
