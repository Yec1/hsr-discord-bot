import { createCanvas, loadImage, GlobalFonts } from "@napi-rs/canvas";
import fs from "fs";
import moment from "moment-timezone";
import path from "path";
import type { TranslationFunction } from "@/types/index.js";
import { createTranslator, type BotLocale } from "@/utilities/core/i18n.js";
import {
  parseRedeemRewards,
  redeemRewardIconPath,
  redeemRewardName,
  type RedeemReward,
} from "@/utilities/hsr/redeemRewards.js";

const assetDir = path.join(process.cwd(), "src/assets");
const fontCandidates = [
  { file: "YaHei.ttf", family: "HSRFont" },
  { file: "zh-tw.ttf", family: "HSRFontTW" },
];
for (const { file, family } of fontCandidates) {
  const candidates = [
    path.join(assetDir, file),
    path.join(process.cwd(), "dist/assets", file),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      GlobalFonts.registerFromPath(candidate, family);
      break;
    }
  }
}

export interface HSRRedeemCodeResult {
  code: string;
  /** Reward text from the codes API; only drawn for successful codes. */
  rewards?: string;
  /** Why the code failed; drawn on its status row. */
  detail?: string;
  status: "success" | "already_claimed" | "invalid" | "failed";
}

export interface HSRRedeemAccountResult {
  uid: string;
  nickname?: string;
  title?: string;
  codes: HSRRedeemCodeResult[];
}

export interface HSRRedeemGroup {
  result: HSRRedeemCodeResult;
  rewards: RedeemReward[];
}

export interface HSRRedeemPage {
  groups: HSRRedeemGroup[];
  rows: HSRRedeemCodeResult[];
}

const STATUS_LABELS = {
  success: "redeem_Success",
  already_claimed: "redeem_Already",
  invalid: "redeem_Invalid",
  failed: "redeem_Failed",
};

const STATUS_COLORS = {
  success: "#C9F36A",
  already_claimed: "#8FD7FF",
  invalid: "#FFD86B",
  failed: "#FF9B9B",
};

// A page holds at most 9 reward tiles; a status row costs half a tile.
const PAGE_CAPACITY = 9;
const ROW_WEIGHT = 0.5;

const WIDTH = 920;
const MARGIN = 28;
const HEADER_HEIGHT = 98;
const ACCOUNT_HEIGHT = 64;
const FOOTER_HEIGHT = 36;
const COLUMNS = 4;
const BLOCK_GAP = 15;
const COLUMN_STEP = (WIDTH - MARGIN * 2 + BLOCK_GAP) / COLUMNS;
const BLOCK_HEADER = 54;
const TILE_HEIGHT = 150;
const TILE_GAP = 10;
const ICON_SIZE = 70;
const ROW_HEIGHT = 42;
const ROW_GAP = 6;

const BACKGROUND = path.join(assetDir, "daily-bg.jpg");
const FONT = '"HSRFont", "HSRFontTW", sans-serif';

export function paginateHSRRedeemCodes(
  codes: HSRRedeemCodeResult[],
): HSRRedeemPage[] {
  const pages: HSRRedeemPage[] = [{ groups: [], rows: [] }];
  let used = 0;
  const place = (weight: number, add: (page: HSRRedeemPage) => void) => {
    if (used > 0 && used + weight > PAGE_CAPACITY) {
      pages.push({ groups: [], rows: [] });
      used = 0;
    }
    add(pages[pages.length - 1]!);
    used += weight;
  };

  for (const result of codes.filter(({ status }) => status === "success")) {
    const rewards = parseRedeemRewards(result.rewards);
    place(Math.max(1, rewards.length), (page) =>
      page.groups.push({ result, rewards }),
    );
  }
  for (const result of codes.filter(({ status }) => status !== "success")) {
    place(ROW_WEIGHT, (page) => page.rows.push(result));
  }
  return pages;
}

interface GroupBlock {
  group: HSRRedeemGroup;
  x: number;
  y: number;
  width: number;
  height: number;
  columns: number;
}

// Larger groups wrap onto two rows so a smaller group can sit beside them.
const groupColumns = (tiles: number) =>
  Math.min(COLUMNS, tiles <= COLUMNS ? tiles : Math.ceil(tiles / 2));

/** Packs reward groups onto shelves of up to four columns. */
function layoutGroups(groups: HSRRedeemGroup[]) {
  const blocks: GroupBlock[] = [];
  let cursor = 0;
  let usedColumns = 0;
  let shelfHeight = 0;

  for (const group of groups) {
    const tiles = Math.max(1, group.rewards.length);
    const columns = groupColumns(tiles);
    if (usedColumns + columns > COLUMNS) {
      cursor += shelfHeight;
      usedColumns = 0;
      shelfHeight = 0;
    }
    const height =
      BLOCK_HEADER + Math.ceil(tiles / columns) * (TILE_HEIGHT + TILE_GAP);
    blocks.push({
      group,
      x: MARGIN + usedColumns * COLUMN_STEP,
      y: cursor,
      width: columns * COLUMN_STEP - BLOCK_GAP,
      height,
      columns,
    });
    usedColumns += columns;
    shelfHeight = Math.max(shelfHeight, height + BLOCK_GAP);
  }
  return { blocks, height: cursor + shelfHeight };
}

const imageCache = new Map<string, Promise<any | null>>();

function loadCachedImage(file: string): Promise<any | null> {
  let image = imageCache.get(file);
  if (!image) {
    image = loadImage(file).catch(() => null);
    imageCache.set(file, image);
  }
  return image;
}

async function drawBackground(ctx: any, height: number): Promise<void> {
  const image = await loadCachedImage(BACKGROUND);
  if (image) {
    const scale = Math.max(WIDTH / image.width, height / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    ctx.drawImage(
      image,
      (WIDTH - drawWidth) / 2,
      (height - drawHeight) / 2,
      drawWidth,
      drawHeight,
    );
  }
  const overlay = ctx.createLinearGradient(0, 0, WIDTH, height);
  overlay.addColorStop(0, image ? "rgba(7, 10, 29, 0.55)" : "#151228");
  overlay.addColorStop(1, image ? "rgba(14, 8, 31, 0.68)" : "#080B19");
  ctx.fillStyle = overlay;
  ctx.fillRect(0, 0, WIDTH, height);
}

function drawPanel(
  ctx: any,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 12);
  ctx.fillStyle = "rgba(5, 8, 24, 0.72)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Keeps missing artwork distinct from a broken image. */
function drawGift(ctx: any, center: number, y: number): void {
  ctx.fillStyle = "#8793A1";
  ctx.fillRect(center - 22, y + 30, 44, 29);
  ctx.fillRect(center - 26, y + 20, 52, 10);
  ctx.fillStyle = "#C7D0DA";
  ctx.fillRect(center - 2, y + 20, 4, 39);
}

async function drawTile(
  ctx: any,
  reward: RedeemReward | undefined,
  x: number,
  y: number,
  width: number,
  color: string,
  tr: TranslationFunction,
  locale: BotLocale,
): Promise<void> {
  const center = x + width / 2;
  ctx.beginPath();
  ctx.roundRect(x, y, width, TILE_HEIGHT, 9);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fill();

  const icon = reward?.kind
    ? await loadCachedImage(redeemRewardIconPath(reward.kind))
    : null;
  if (icon) {
    ctx.drawImage(icon, center - ICON_SIZE / 2, y + 8, ICON_SIZE, ICON_SIZE);
  } else {
    drawGift(ctx, center, y + 8);
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#F2F4F7";
  ctx.font = `17px ${FONT}`;
  const name = reward
    ? redeemRewardName(reward, locale)
    : tr("redeem_RewardsUnknown");
  ctx.fillText(name, center, y + 100, width - 20);

  if (reward?.quantity !== undefined) {
    ctx.fillStyle = color;
    ctx.font = `bold 23px ${FONT}`;
    ctx.fillText(
      `× ${reward.quantity.toLocaleString("en-US")}`,
      center,
      y + 133,
      width - 20,
    );
  }
  ctx.textAlign = "left";
}

async function drawGroup(
  ctx: any,
  block: GroupBlock,
  top: number,
  tr: TranslationFunction,
  locale: BotLocale,
): Promise<void> {
  const { group, x, width, height, columns } = block;
  const { result, rewards } = group;
  const color = STATUS_COLORS[result.status];

  drawPanel(ctx, x, top, width, height);
  ctx.fillStyle = color;
  ctx.fillRect(x + 14, top, width - 28, 3);

  ctx.font = `bold 15px ${FONT}`;
  ctx.fillText(tr(STATUS_LABELS[result.status]), x + 14, top + 25, width - 90);
  if (rewards.length > 1) {
    ctx.textAlign = "right";
    ctx.fillText(
      tr("redeem_CardItems", { count: rewards.length }),
      x + width - 14,
      top + 25,
      70,
    );
    ctx.textAlign = "left";
  }
  ctx.fillStyle = "rgba(255,255,255,0.68)";
  ctx.font = `13px ${FONT}`;
  ctx.fillText(result.code, x + 14, top + 44, width - 28);

  const tileWidth = (width - 20 - (columns - 1) * TILE_GAP) / columns;
  const tiles = rewards.length ? rewards : [undefined];
  for (const [index, reward] of tiles.entries()) {
    await drawTile(
      ctx,
      reward,
      x + 10 + (index % columns) * (tileWidth + TILE_GAP),
      top + BLOCK_HEADER + Math.floor(index / columns) * (TILE_HEIGHT + TILE_GAP),
      tileWidth,
      color,
      tr,
      locale,
    );
  }
}

function drawStatusRow(
  ctx: any,
  result: HSRRedeemCodeResult,
  y: number,
  tr: TranslationFunction,
): void {
  const width = WIDTH - MARGIN * 2;
  const color = STATUS_COLORS[result.status];
  drawPanel(ctx, MARGIN, y, width, ROW_HEIGHT);
  ctx.fillStyle = color;
  ctx.fillRect(MARGIN, y + 10, 3, ROW_HEIGHT - 20);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `bold 16px ${FONT}`;
  ctx.fillText(result.code, MARGIN + 18, y + 27, 300);
  if (result.detail) {
    const detailX =
      MARGIN + 18 + Math.min(300, ctx.measureText(result.code).width) + 18;
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = `14px ${FONT}`;
    ctx.fillText(result.detail, detailX, y + 27, MARGIN + 700 - detailX);
  }
  ctx.textAlign = "right";
  ctx.fillStyle = color;
  ctx.font = `bold 14px ${FONT}`;
  ctx.fillText(tr(STATUS_LABELS[result.status]), MARGIN + width - 16, y + 27, 130);
  ctx.textAlign = "left";
}

interface PageContext {
  account: HSRRedeemAccountResult;
  timestamp: string;
  tr: TranslationFunction;
  locale: BotLocale;
  pageNumber: number;
  pageCount: number;
}

async function renderPage(
  page: HSRRedeemPage,
  { account, timestamp, tr, locale, pageNumber, pageCount }: PageContext,
): Promise<Buffer> {
  const { blocks, height: groupsHeight } = layoutGroups(page.groups);
  const rowCount = Math.max(page.rows.length, page.groups.length ? 0 : 1);
  const rowsHeight = rowCount ? rowCount * (ROW_HEIGHT + ROW_GAP) : 0;
  const contentTop = HEADER_HEIGHT + ACCOUNT_HEIGHT;
  const height = contentTop + groupsHeight + rowsHeight + FOOTER_HEIGHT;

  const canvas = createCanvas(WIDTH, height);
  const ctx = canvas.getContext("2d") as any;
  await drawBackground(ctx, height);

  ctx.fillStyle = "#DABEFF";
  ctx.fillRect(MARGIN + 2, 27, 5, 31);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `bold 27px ${FONT}`;
  ctx.fillText(account.title?.trim() || tr("autoRedeem_Title"), MARGIN + 20, 52);
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.font = `15px ${FONT}`;
  ctx.fillText(timestamp, MARGIN + 2, 82);
  if (pageCount > 1) {
    ctx.textAlign = "right";
    ctx.fillText(`${pageNumber} / ${pageCount}`, WIDTH - MARGIN - 2, 50);
    ctx.textAlign = "left";
  }

  ctx.fillStyle = "#F5F2FF";
  ctx.font = `bold 22px ${FONT}`;
  ctx.fillText(
    account.nickname?.trim() || tr("common_Trailblazer"),
    MARGIN + 2,
    HEADER_HEIGHT + 20,
    560,
  );
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.font = `16px ${FONT}`;
  ctx.fillText(`UID ${account.uid}`, MARGIN + 2, HEADER_HEIGHT + 45);

  for (const block of blocks) {
    await drawGroup(ctx, block, contentTop + block.y, tr, locale);
  }

  const rowsTop = contentTop + groupsHeight;
  page.rows.forEach((row, index) => {
    drawStatusRow(ctx, row, rowsTop + index * (ROW_HEIGHT + ROW_GAP), tr);
  });
  if (!page.groups.length && !page.rows.length) {
    drawPanel(ctx, MARGIN, rowsTop, WIDTH - MARGIN * 2, ROW_HEIGHT);
    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.font = `16px ${FONT}`;
    ctx.fillText(tr("redeem_NoNewCodes"), MARGIN + 18, rowsTop + 27);
  }

  if (page.groups.length) {
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = `14px ${FONT}`;
    ctx.fillText(tr("redeem_RewardMail"), MARGIN + 2, height - 14);
  }

  return canvas.toBuffer("image/png");
}

/** Renders one PNG per page; a code is never split across pages. */
export async function buildHSRRedeemCards(
  account: HSRRedeemAccountResult,
  locale: BotLocale,
  at: number = Date.now(),
): Promise<Buffer[]> {
  const tr = createTranslator(locale) as TranslationFunction;
  const timestamp = `${moment(at).tz("Asia/Taipei").format("YYYY/MM/DD HH:mm")} · UTC+8`;
  const pages = paginateHSRRedeemCodes(account.codes);

  const buffers: Buffer[] = [];
  for (const [index, page] of pages.entries()) {
    buffers.push(
      await renderPage(page, {
        account,
        timestamp,
        tr,
        locale,
        pageNumber: index + 1,
        pageCount: pages.length,
      }),
    );
  }
  return buffers;
}
