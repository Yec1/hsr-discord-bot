jest.mock("@/index.js", () => ({ database: {} }));
jest.mock("@/utilities/index.js", () => ({ autoRefreshCookie: jest.fn() }));
jest.mock("@/utilities/core/logger.js", () => ({
	__esModule: true,
	default: class {
		info = jest.fn();
		error = jest.fn();
	}
}));
jest.mock("@/utilities/hsr/starRailRes.js", () => ({
	loadStarRailRes: jest.fn(async () => ({ characters: {}, lightCones: {} }))
}));
jest.mock("@/utilities/hsr/imageCache.js", () => ({
	getSharedImage: jest.fn(async () => null)
}));
jest.mock("@/utilities/hsr/simulator/assets.js", () => ({
	...jest.requireActual("@/utilities/hsr/simulator/assets.js"),
	getSimAsset: jest.fn(async () => null)
}));

import {
	mergeOfficialWarpStore,
	OFFICIAL_WARP_POOL_ORDER,
	type OfficialWarpSnapshot
} from "@/utilities/hsr/officialWarp.js";
import { renderOfficialWarpCard } from "@/utilities/canvas/officialWarpCard.js";
import { getSharedImage } from "@/utilities/hsr/imageCache.js";
import { getSimAsset } from "@/utilities/hsr/simulator/assets.js";

const CDN =
	"https://act-webstatic.hoyoverse.com/darkmatter/hkrpg/prod_gf_cn/item_icon_u140pe/";
const BG =
	"https://act.hoyolab.com/sr/event/gt-aio/gacha-records/bg.b456cad1.png";

function store() {
	const pools = Object.fromEntries(
		OFFICIAL_WARP_POOL_ORDER.map(pool => [
			pool,
			{ versionId: "4.8", currentPity: 0, records: [] }
		])
	) as unknown as OfficialWarpSnapshot["pools"];
	pools.character.records = [
		{
			sourceId: "five-1",
			item: {
				itemId: "1309",
				name: "Robin",
				icon: `${CDN}record.png`,
				rarity: 5
			},
			gachaCount: 70,
			isUp: true
		}
	];
	return mergeOfficialWarpStore(
		null,
		{
			observedAt: "2026-12-01T00:00:00.000Z",
			pools,
			poolCards: [
				{
					gachaId: "banner-1",
					pool: "character",
					version: "4.8",
					poolName: "Banner",
					totalCount: 70,
					upCount: 1,
					upItem: {
						itemId: "1309",
						name: "Robin",
						icon: `${CDN}card.png`,
						bigIcon: `${CDN}card-big.png`,
						rarity: 5
					}
				}
			]
		},
		"command"
	);
}

it("loads official CDN icons through the on-disk asset cache and the pool background once per process", async () => {
	const previous = process.env.NODE_ENV;
	process.env.NODE_ENV = "production";
	try {
		for (let i = 0; i < 2; i++)
			await renderOfficialWarpCard({
				store: store(),
				uid: "800000001",
				nickname: null,
				view: "overview",
				page: 1,
				locale: "tw"
			});
	} finally {
		process.env.NODE_ENV = previous;
	}
	const cached = jest.mocked(getSimAsset).mock.calls.map(call => call[0]);
	expect(new Set(cached)).toEqual(
		new Set([`${CDN}record.png`, `${CDN}card.png`, `${CDN}card-big.png`])
	);
	expect(jest.mocked(getSharedImage).mock.calls).toEqual([[BG]]);
});
