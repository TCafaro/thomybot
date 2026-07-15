// SOLO PARA USAR EN LOCAL. PARA DESPLEGAR, USAR API/BOT.JS

import dotenv from "dotenv";
dotenv.config();

import {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  REST,
  Routes,
  EmbedBuilder,
} from "discord.js";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

// Register slash commands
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
    ),
].map((command) => command.toJSON());

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);

// Function to parse dice notation with multiple dice types and modifiers
// e.g., "1d20+4+2d8+3+1" or "3d20+7"
function parseDiceNotation(diceString) {
  // Remove all whitespace and convert to lowercase
  diceString = diceString.replace(/\s/g, "").toLowerCase();

  // Split by + signs
  const parts = diceString.split("+").filter((part) => part.length > 0);

  if (parts.length === 0) {
    return null;
  }

  const diceExpressions = [];
  const modifiers = [];

  for (const part of parts) {
    // Check if it's a dice expression (contains 'd')
    if (part.includes("d")) {
      const diceMatch = part.match(/^(\d+)d(\d+)$/);
      if (!diceMatch) {
        return null; // Invalid dice format
      }

      const numDice = parseInt(diceMatch[1], 10);
      const numFaces = parseInt(diceMatch[2], 10);

      // Validate
      if (numDice < 1 || numDice > 100) {
        return null; // Reasonable limit
      }
      if (numFaces < 1 || numFaces > 1000) {
        return null; // Reasonable limit
      }

      diceExpressions.push({ numDice, numFaces });
    } else {
      // It's a modifier (just a number)
      const modifier = parseInt(part, 10);
      if (isNaN(modifier)) {
        return null; // Invalid modifier
      }
      modifiers.push(modifier);
    }
  }

  // Must have at least one dice expression or one modifier
  if (diceExpressions.length === 0 && modifiers.length === 0) {
    return null;
  }

  return { diceExpressions, modifiers };
}

// Function to parse advantage/disadvantage parameter
// Returns { type: 'ventaja'|'desventaja'|null, extraRolls: number }
function parseAdvantage(ventajaStr, desventajaStr) {
  if (ventajaStr && desventajaStr) {
    return null; // Can't have both
  }

  if (ventajaStr) {
    const trimmed = ventajaStr.trim().toLowerCase();

    // Check if it's just a number (e.g., "2" when user types ventaja:2)
    const numMatch = trimmed.match(/^(\d+)$/);
    if (numMatch) {
      const extraRolls = parseInt(numMatch[1], 10);
      return { type: "ventaja", extraRolls };
    }

    // Check if it's "ventaja" (default to 1 extra roll)
    if (trimmed === "ventaja") {
      return { type: "ventaja", extraRolls: 1 }; // 1 extra = 2 total
    }

    // Try to parse "ventaja N" (for backwards compatibility)
    const match = trimmed.match(/^ventaja\s+(\d+)$/);
    if (match) {
      const extraRolls = parseInt(match[1], 10);
      return { type: "ventaja", extraRolls };
    }
    return null;
  }

  if (desventajaStr) {
    const trimmed = desventajaStr.trim().toLowerCase();

    // Check if it's just a number (e.g., "2" when user types desventaja:2)
    const numMatch = trimmed.match(/^(\d+)$/);
    if (numMatch) {
      const extraRolls = parseInt(numMatch[1], 10);
      return { type: "desventaja", extraRolls };
    }

    // Check if it's "desventaja" (default to 1 extra roll)
    if (trimmed === "desventaja") {
      return { type: "desventaja", extraRolls: 1 }; // 1 extra = 2 total
    }

    // Try to parse "desventaja N" (for backwards compatibility)
    const match = trimmed.match(/^desventaja\s+(\d+)$/);
    if (match) {
      const extraRolls = parseInt(match[1], 10);
      return { type: "desventaja", extraRolls };
    }
    return null;
  }

  return null;
}

// Function to roll dice
function rollDice(numDice, numFaces) {
  const rolls = [];
  for (let i = 0; i < numDice; i++) {
    rolls.push(Math.floor(Math.random() * numFaces) + 1);
  }
  return rolls;
}

// Function to roll dice with advantage/disadvantage
// Returns { allRollSets: array of roll arrays, selectedIndex: index of kept roll set }
function rollDiceWithAdvantage(numDice, numFaces, advantageType, extraRolls) {
  const totalRolls = 1 + extraRolls; // Original + extra
  const allRollSets = [];

  // Roll multiple times
  for (let i = 0; i < totalRolls; i++) {
    allRollSets.push(rollDice(numDice, numFaces));
  }

  // Calculate sums for each roll set
  const sums = allRollSets.map((rolls) => rolls.reduce((a, b) => a + b, 0));

  let selectedIndex;
  if (advantageType === "ventaja") {
    // Find index with highest sum
    selectedIndex = sums.reduce(
      (maxIdx, sum, idx) => (sum > sums[maxIdx] ? idx : maxIdx),
      0
    );
  } else {
    // desventaja - find index with lowest sum
    selectedIndex = sums.reduce(
      (minIdx, sum, idx) => (sum < sums[minIdx] ? idx : minIdx),
      0
    );
  }

  return { allRollSets, selectedIndex };
}

client.once("clientReady", async () => {
  try {
    // Register commands to all guilds for instant availability (for testing)
    // Global registration takes up to 1 hour to propagate
    const guilds = client.guilds.cache;

    for (const [guildId, guild] of guilds) {
      try {
        const data = await rest.put(
          Routes.applicationGuildCommands(client.user.id, guildId),
          { body: commands }
        );
        console.log(
          `✓ Registered ${data.length} commands to guild: ${guild.name} (${guildId})`
        );
      } catch (error) {
        console.error(
          `Error registering commands to guild ${guild.name}:`,
          error
        );
      }
    }

    // Also register globally (for when bot joins new servers)
    try {
      const globalData = await rest.put(
        Routes.applicationCommands(client.user.id),
        {
          body: commands,
        }
      );
      console.log(
        `✓ Registered ${globalData.length} commands globally (may take up to 1 hour to propagate)`
      );
    } catch (error) {
      console.error("Error registering global commands:", error);
    }

    console.log(
      "Registered commands:",
      commands.map((cmd) => cmd.name || "unknown").join(", ")
    );
  } catch (error) {
    console.error("Error registering commands:", error);
  }
});

client.on("interactionCreate", async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName !== "tirar") return;

  try {
    const diceString = interaction.options.getString("dados");
    const ventajaStr = interaction.options.getString("ventaja");
    const desventajaStr = interaction.options.getString("desventaja");

    if (!diceString) {
      await interaction.reply({
        content: "❌ Falta el parámetro 'dados'. Usa: `/tirar dados:1d20`",
        ephemeral: true,
      });
      return;
    }

    // Parse the dice notation
    const parsed = parseDiceNotation(diceString);

    if (!parsed) {
      await interaction.reply({
        content:
          "❌ Formato inválido. Usa el formato: `NdY` o `NdY+X` o múltiples dados como `1d20+4+2d8+3+1`",
        ephemeral: true,
      });
      return;
    }

    // Parse advantage/disadvantage
    const advantage = parseAdvantage(ventajaStr, desventajaStr);
    if (ventajaStr || desventajaStr) {
      if (!advantage) {
        await interaction.reply({
          content:
            "❌ Formato inválido de ventaja/desventaja. Usa: un número (ej: `2`), `ventaja`, o `desventaja`",
          ephemeral: true,
        });
        return;
      }
    }

    // Roll all dice expressions
    const allRollData = []; // Array of { rolls, allRollSets, selectedIndex } or just { rolls }
    let total = 0;

    for (const diceExpr of parsed.diceExpressions) {
      if (advantage) {
        // Roll with advantage/disadvantage
        const result = rollDiceWithAdvantage(
          diceExpr.numDice,
          diceExpr.numFaces,
          advantage.type,
          advantage.extraRolls
        );
        allRollData.push({
          hasAdvantage: true,
          allRollSets: result.allRollSets,
          selectedIndex: result.selectedIndex,
        });
        // Use the selected roll set for total
        const selectedRolls = result.allRollSets[result.selectedIndex];
        total += selectedRolls.reduce((a, b) => a + b, 0);
      } else {
        // Normal roll
        const rolls = rollDice(diceExpr.numDice, diceExpr.numFaces);
        allRollData.push({ hasAdvantage: false, rolls });
        total += rolls.reduce((a, b) => a + b, 0);
      }
    }

    // Add all modifiers
    for (const modifier of parsed.modifiers) {
      total += modifier;
    }

    // Format the response
    const responseParts = [];

    // Add all dice rolls
    for (const rollData of allRollData) {
      if (rollData.hasAdvantage) {
        // Format: [roll1], [roll2], **[selectedRoll]**
        const formattedRolls = rollData.allRollSets.map((rolls, idx) => {
          const rollStr = `[${rolls.join(", ")}]`;
          return idx === rollData.selectedIndex ? `**${rollStr}**` : rollStr;
        });
        responseParts.push(formattedRolls.join(", "));
      } else {
        responseParts.push(`[${rollData.rolls.join(", ")}]`);
      }
    }

    // Add all modifiers
    for (const modifier of parsed.modifiers) {
      responseParts.push(modifier.toString());
    }

    // Join with + and add total
    let response = responseParts.join(" + ");
    response += ` = **${total}**`;

    // Create embed with green border for successful roll
    const embed = new EmbedBuilder()
      .setDescription(response)
      .setColor(0x00d26a); // Green color

    await interaction.reply({ embeds: [embed] });
  } catch (error) {
    console.error("Error processing /tirar command:", error);
    try {
      await interaction.reply({
        content: "❌ Ocurrió un error al procesar el comando.",
        ephemeral: true,
      });
    } catch (replyError) {
      console.error("Error replying to interaction:", replyError);
    }
  }
});

// Add error handlers
client.on("error", (error) => {
  console.error("Discord client error:", error);
});

client.on("warn", (warning) => {
  console.warn("Discord client warning:", warning);
});

// Verify token exists
if (!process.env.DISCORD_TOKEN) {
  console.error("ERROR: DISCORD_TOKEN not found in environment variables!");
  process.exit(1);
}

console.log("Attempting to login to Discord...");
client.login(process.env.DISCORD_TOKEN).catch((error) => {
  console.error("Failed to login:", error);
  process.exit(1);
});
