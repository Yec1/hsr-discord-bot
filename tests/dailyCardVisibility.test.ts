const mockTexts: string[] = [];
let mockBoxes = 0;
jest.mock("@napi-rs/canvas", () => {
  const actual = jest.requireActual("@napi-rs/canvas");
  return { ...actual, createCanvas: (...args: unknown[]) => {
    const canvas = actual.createCanvas(...args);
    const ctx = canvas.getContext("2d");
    const fillText = ctx.fillText.bind(ctx), stroke = ctx.stroke.bind(ctx);
    ctx.fillText = (text: string, ...rest: unknown[]) => { mockTexts.push(text); return fillText(text, ...rest); };
    ctx.stroke = (...rest: unknown[]) => { mockBoxes++; return stroke(...rest); };
    return canvas;
  }};
});
import { buildHSRDailyCard } from "../src/utilities/canvas/dailyCard.js";
import { dailyAwardAt } from "../src/utilities/core/dailyRewards.js";
beforeEach(() => { mockTexts.length = 0; mockBoxes = 0; });
test.each([
  ["2026-09-29", 5, ["9/28", "9/29", "9/30"], ["10/01", "10/02"], 3],
  ["2026-10-01", 1, ["10/01", "10/02", "10/03", "10/04"], ["9/30"], 4],
] as const)("only draws available slots for %s", async (today, days, visible, hidden, count) => {
  const info = { today, total_sign_day: days, is_sign: true };
  const rewards = { month: Number(today.slice(5, 7)), awards: Array.from({length:31}, () => ({name:"Reward",cnt:1})) };
  const mk = (offset: number) => { const r = dailyAwardAt(info, rewards, offset); return r ? {name:r.name,count:r.cnt} : undefined; };
  await buildHSRDailyCard({locale:"en", uid:"1", nickname:"Test", status:"success",totalDays:days,month:rewards.month,signDate:today,
    ...(mk(-1) ? {yesterdayReward:{...mk(-1)!,claimed:true}} : {}), todayReward:mk(0),nextRewards:[mk(1),mk(2),mk(3)]});
  for (const date of visible) expect(mockTexts).toContain(date);
  for (const date of hidden) expect(mockTexts).not.toContain(date);
  expect(mockBoxes).toBe(count);
});
test("missing all rewards draws no boxes or dates, but keeps confirmed status", async () => {
  await buildHSRDailyCard({locale:"en",uid:"1",nickname:"Test",status:"success",totalDays:1,month:10,signDate:"2026-10-01",nextRewards:[undefined,undefined,undefined]});
  expect(mockBoxes).toBe(0);
  expect(mockTexts).not.toContain("10/01");
  expect(mockTexts.some(text => /checked|signed/i.test(text))).toBe(true);
});
