import { createCanvas } from "@napi-rs/canvas";
import { drawEnhancementBars, getProfileLeftLayout, getPropertyIconBox } from "@/utilities/hsr/profileLayout.js";

describe("profile card layout", () => {
	it.each([0, 10, 12, 16, 20])("keeps %i attributes and all chips above the footer", count => {
		{
			const l = getProfileLeftLayout(count, 9);
			expect(l.spacing).toBeGreaterThan(0);
			expect(l.attributeTop + count * l.spacing).toBeLessThan(l.attributeBottom);
			expect(l.panelTop).toBeGreaterThan(l.attributeBottom);
			expect(l.panelBottom).toBeGreaterThan(l.panelTop + 27 + 4 * 30 + 24);
			expect(l.scoreY - 26).toBeGreaterThan(l.panelBottom);
			expect(l.scoreY).toBeLessThan(1030);
		}
	});

	it("centers Joy within the same slot and leaves other icon sizes unchanged", () => {
		expect(getPropertyIconBox("icon/property/iconJoy.png", 50, 340, 48)).toEqual({ x: 58, y: 348, size: 32 });
		expect(getPropertyIconBox("icon/property/IconAttack.png", 50, 340, 48)).toEqual({ x: 50, y: 340, size: 48 });
	});

	it("renders separated bars under the right-aligned value", () => {
		const ctx = createCanvas(100, 20).getContext("2d");
		ctx.fillStyle = "white";
		drawEnhancementBars(ctx, 5, 90, 10);
		const alpha = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
		expect(alpha(89, 11)).toBe(255);
		expect(alpha(75, 11)).toBe(0);
		expect(alpha(8, 11)).toBe(255);
		expect(alpha(7, 11)).toBe(0);
		expect(alpha(90, 11)).toBe(0);
		expect(alpha(89, 9)).toBe(0);
	});
});
