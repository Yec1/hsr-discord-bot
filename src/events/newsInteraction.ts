import { isNewsReadingInteraction } from "../utilities/news/reader.js";
import { Events, type BaseInteraction } from "discord.js";
import { client, cluster } from "../index.js";
import { getNewsRuntime } from "../utilities/news/runtime.js";
import { isNewsInteraction } from "../utilities/news/wizard.js";

client.on(Events.InteractionCreate, async (interaction: BaseInteraction) => {
  if (
    !("customId" in interaction) ||
    typeof interaction.customId !== "string" ||
    !isNewsInteraction(interaction.customId)
  )
    return;
  const runtime = getNewsRuntime(client, "hsr");
  if (isNewsReadingInteraction(interaction.customId)) await runtime.reader.handle(interaction);
  else await runtime.wizard.handle(interaction);
});
client.once(Events.ClientReady, () => {
  if (cluster.id === 0) getNewsRuntime(client, "hsr").service.start();
});
