import dotenv from "dotenv";
dotenv.config();

import { REST, Routes } from "discord.js";
import { SlashCommandBuilder } from "discord.js";

const commands = [
  new SlashCommandBuilder()
    .setName("tirar")
    .setDescription("Tira dados (ejemplo: 3d20+7 o 1d20+4+2d8+3+1)")
    .addStringOption((option) =>
      option
        .setName("dados")
        .setDescription(
          "Formato: NdY, NdY+X, o múltiples dados (ejemplo: 1d20+4+2d8+3+1)"
        )
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("ventaja")
        .setDescription(
          "Ventaja: número (ej: 2) o 'ventaja' para rodar N+1 veces y quedarse con el mejor resultado"
        )
        .setRequired(false)
    )
    .addStringOption((option) =>
      option
        .setName("desventaja")
        .setDescription(
          "Desventaja: número (ej: 2) o 'desventaja' para rodar N+1 veces y quedarse con el peor resultado"
        )
        .setRequired(false)
    )
    .addStringOption((option) =>
      option
        .setName("mensaje")
        .setDescription(
          "Mensaje opcional que se mostrará antes del resultado (ej: 'Ataque con ballesta')"
        )
        .setRequired(false)
    ),
].map((command) => command.toJSON());

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);

async function registerCommands() {
  try {
    console.log("Started refreshing application (/) commands.");

    const clientId = process.env.DISCORD_CLIENT_ID;

    if (!clientId) {
      console.error(
        "ERROR: DISCORD_CLIENT_ID not found in environment variables!"
      );
      process.exit(1);
    }

    // Register commands globally
    const data = await rest.put(Routes.applicationCommands(clientId), {
      body: commands,
    });

    console.log(
      `Successfully registered ${data.length} global application (/) commands.`
    );
    console.log("Registered commands:", data.map((cmd) => cmd.name).join(", "));
  } catch (error) {
    console.error("Error registering commands:", error);
    process.exit(1);
  }
}

registerCommands();
