import { client, cluster } from "@/index.js";
import { Events, EmbedBuilder, Guild } from "discord.js";
import moment from "moment";
import { loadConfig } from "@/utilities/core/config.js";
import { createWebhookClient } from "@/utilities/core/webhook.js";
const config = loadConfig();
const webhook = createWebhookClient(config.JLWEBHOOK);

client.on(Events.GuildCreate, async (guild: Guild) => {
	let totalGuilds = client.guilds.cache.size;
	if (cluster) {
		const results = await cluster.broadcastEval(
			(c: any) => c.guilds.cache.size
		);
		totalGuilds = results.reduce(
			(prev: number, val: number) => prev + val,
			0
		);
	} else {
		totalGuilds = client.guilds.cache.size;
	}

	if (!webhook) return;
	void webhook.send({
		embeds: [
			new EmbedBuilder()
				.setColor(guild.memberCount > 100 ? "#FFFF80" : "#57F287")
				.setThumbnail(guild.iconURL())
				.setTitle("新的伺服器出現了")
				.addFields({
					name: "名稱",
					value: `\`${guild.name}\``,
					inline: false
				})
				.addFields({
					name: "ID",
					value: `\`${guild.id}\``,
					inline: false
				})
				.addFields({
					name: "擁有者",
					value: `<@${guild.ownerId}>`,
					inline: false
				})
				.addFields({
					name: "人數",
					value: `\`${guild.memberCount}\` 個成員`,
					inline: false
				})
				.addFields({
					name: "建立時間",
					value: `<t:${moment(guild.createdAt).unix()}:F>`,
					inline: false
				})
				.addFields({
					name: `${client.user?.username || "Bot"} 的伺服器數量`,
					value: `\`${totalGuilds}\` 個伺服器`,
					inline: false
				})
				.setTimestamp()
		]
	}).catch(console.error);
});
