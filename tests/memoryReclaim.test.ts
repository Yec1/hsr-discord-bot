jest.mock("../src/utilities/core/logger.js", () => ({
	__esModule: true,
	default: class {
		info() {}
		warn() {}
		error() {}
	}
}));

import "../src/utilities/canvas/loadImageFix";
import {
	describeCaches,
	exposeGc,
	reclaimNativeMemory
} from "../src/utilities/core/memoryReclaim";

describe("native memory reclaim", () => {
	it("gets a working gc() without --expose-gc", () => {
		const gc = exposeGc();
		expect(typeof gc).toBe("function");
		expect(() => gc!()).not.toThrow();
	});

	it("collects twice, an event-loop turn apart", async () => {
		const gc = jest.fn();
		await reclaimNativeMemory(gc);
		expect(gc).toHaveBeenCalledTimes(2);
	});

	it("describes the caches for the memory log", () => {
		const channel = (overwrites: number, thread = false) => ({
			permissionOverwrites: thread
				? undefined
				: { cache: { size: overwrites } },
			isThread: () => thread
		});
		const guild = (roles: number, channels: any[]) => ({
			roles: { cache: { size: roles } },
			channels: { cache: new Map(channels.map((c, i) => [String(i), c])) }
		});
		const client = {
			guilds: {
				cache: new Map([
					["1", guild(3, [channel(2), channel(0, true)])],
					["2", guild(5, [channel(4)])]
				])
			},
			channels: { cache: { size: 3 } }
		};
		expect(describeCaches(client)).toMatch(
			/^guilds 2 · channels 3 \(threads 1\) · roles 8 · overwrites 6 · decoded images \d+ MB · loadImage fix on \(\d+ files, \d+ MB read\)$/
		);
		expect(describeCaches()).toMatch(
			/^decoded images \d+ MB · loadImage fix on/
		);
	});
});
