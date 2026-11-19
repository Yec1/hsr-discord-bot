import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { client, database } from "../../../index.js";
import { getNewsRuntime } from "../../../utilities/news/runtime.js";

export default {
  data: new SlashCommandBuilder().setName("news").setDescription("Subscribe to official news and game updates, or browse recent articles")
    .setNameLocalizations({ "zh-TW": "新聞", "zh-CN": "新闻" })
    .setDescriptionLocalizations({ "zh-TW": "設定官方新聞、遊戲更新通知，或瀏覽最新消息", "zh-CN": "设置官方新闻、游戏更新通知，或浏览最新消息" }),
  async execute(interaction: ChatInputCommandInteraction) {
    await getNewsRuntime(client, "hsr").wizard.open(interaction, await database.get(`${interaction.user.id}.locale`));
  },
};
