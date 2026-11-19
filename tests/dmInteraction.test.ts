import { EventEmitter } from "node:events";
import { ChannelType, Events } from "discord.js";

const mockClient = new EventEmitter() as any;
const mockExecute = jest.fn(async () => undefined);
const mockSlashGet = jest.fn((..._args: any[]) => ({
  data: { name: "profile" },
  execute: mockExecute,
}));
const mockGetUserLang = jest.fn(async (..._args: any[]) => "en");
const mockDrainPendingLogins = jest.fn(async (..._args: any[]) => undefined);

jest.mock("@/index.js", () => ({
  client: mockClient,
  database: {
    has: jest.fn(async () => false),
    set: jest.fn(async () => undefined),
  },
  commands: { slash: { get: (...args: any[]) => mockSlashGet(...(args as any[])) } },
}));
jest.mock("@/utilities/core/i18n.js", () => ({
  createTranslator: () => (key: string) => key,
  resolveBotLocale: (saved?: string, discord?: string) => saved || (discord?.startsWith("zh") ? "tw" : "en"),
  toI18nLang: () => "en",
}));
jest.mock("@/utilities/index.js", () => ({
  setupDefaultLang: jest.fn(async () => undefined),
  getUserLang: (...args: any[]) => mockGetUserLang(...(args as any[])),
  replyOrfollowUp: jest.fn(async () => undefined),
}));
jest.mock("@/utilities/core/config.js", () => ({
  loadConfig: () => ({ CMDWEBHOOK: undefined }),
}));
jest.mock("@/utilities/core/webhook.js", () => ({
  createWebhookClient: () => null,
}));
jest.mock("@/utilities/webhookLogin.js", () => ({
  drainPendingLogins: (...args: any[]) => mockDrainPendingLogins(...(args as any[])),
}));
jest.mock("@/utilities/core/logger.js", () => ({
  __esModule: true,
  default: class {
    command() {}
    error() {}
  },
}));

import "@/events/interactionCreate";

describe("HSR DM interaction routing", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("acknowledges news before locale lookup and skips pending game logins", async () => {
    const order: string[] = [];
    mockGetUserLang.mockImplementationOnce(async () => { order.push("locale"); return "en"; });
    const interaction: any = {
      user: { id: "user-1", username: "tester", displayName: "tester", displayAvatarURL: () => "" },
      guild: null, member: null, locale: "en-US", commandName: "news", options: { data: [] }, createdTimestamp: Date.now(),
      deferred: false, replied: false,
      isChatInputCommand: () => true, isCommand: () => true, isContextMenuCommand: () => false,
      deferReply: jest.fn(async () => { order.push("ack"); interaction.deferred = true; }),
    };
    mockClient.emit(Events.InteractionCreate, interaction);
    await new Promise(resolve => setImmediate(resolve));
    expect(order).toEqual(["ack", "locale"]);
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(mockDrainPendingLogins).not.toHaveBeenCalled();
  });

  it("executes a slash command received through a DM", async () => {
    const interaction: any = {
      channel: { type: ChannelType.DM },
      user: {
        id: "user-1",
        username: "tester",
        displayName: "tester",
        displayAvatarURL: () => "",
      },
      locale: "en-US",
      commandName: "profile",
      createdTimestamp: Date.now(),
      options: { data: [] },
      member: null,
      isCommand: () => true,
      isContextMenuCommand: () => false,
    };

    mockClient.emit(Events.InteractionCreate, interaction);
    await new Promise((resolve) => setImmediate(resolve));

    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(mockDrainPendingLogins).toHaveBeenCalledWith("user-1");
  });
});
