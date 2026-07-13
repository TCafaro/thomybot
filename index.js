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
  // Limpiar espacios y pasar a minúsculas
  diceString = diceString.replace(/\s/g, "").toLowerCase();

  // Validar que solo contenga números, la letra 'd', y operadores válidos o paréntesis
  if (/[^0-9d+\-*x\/()]/.test(diceString)) return null;

  // Reemplazar la 'x' por '*' para estandarizar la multiplicación
  diceString = diceString.replace(/x/g, "*");

  // Buscar todos los patrones de dados (ej: 1d20, 3d6)
  const diceRegex = /(\d+)d(\d+)/g;
  const diceExpressions = [];
  let match;

  while ((match = diceRegex.exec(diceString)) !== null) {
    const numDice = parseInt(match[1], 10);
    const numFaces = parseInt(match[2], 10);

    if (numDice < 1 || numDice > 100 || numFaces < 1 || numFaces > 1000) {
      return null; // Límites razonables
    }
    diceExpressions.push({ raw: match[0], numDice, numFaces });
  }

  // Devolvemos la cadena limpia y la lista de dados encontrados
  return { cleanedString: diceString, diceExpressions };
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
    const mensajeStr = interaction.options.getString("mensaje");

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
        content: "❌ Formato inválido. Usa operaciones válidas como: `(1d20+4)*2`, `3d6-(2d4/2)` o `1d10*3+5`.",
        ephemeral: true,
      });
      return;
    }

    // Parse advantage/disadvantage
    const advantage = parseAdvantage(ventajaStr, desventajaStr);
    if (ventajaStr || desventajaStr) {
      if (!advantage) {
        await interaction.reply({
          content: "❌ Formato inválido de ventaja/desventaja.",
          ephemeral: true,
        });
        return;
      }
    }

    let finalFormulaText = parsed.cleanedString;
    const detailsLog = [];

    // 1. Simular y resolver cada grupo de dados primero
    for (const diceExpr of parsed.diceExpressions) {
      let diceSum = 0;
      let rollVisual = "";

      if (advantage) {
        const result = rollDiceWithAdvantage(
          diceExpr.numDice,
          diceExpr.numFaces,
          advantage.type,
          advantage.extraRolls
        );
        const selectedRolls = result.allRollSets[result.selectedIndex];
        diceSum = selectedRolls.reduce((a, b) => a + b, 0);

        // Formato visual: [roll1], **[selected]**
        const formattedSets = result.allRollSets.map((rolls, idx) => {
          const str = `[${rolls.join(", ")}]`;
          return idx === result.selectedIndex ? `**${str}**` : str;
        });
        rollVisual = formattedSets.join(", ");
      } else {
        const rolls = rollDice(diceExpr.numDice, diceExpr.numFaces);
        diceSum = rolls.reduce((a, b) => a + b, 0);
        rollVisual = `[${rolls.join(", ")}]`;
      }

      // Guardamos el registro para mostrarle al usuario qué salió en cada dado
      detailsLog.push(`${diceExpr.raw}: ${rollVisual}`);

      // Reemplazamos el texto "2d6" en la fórmula por su resultado numérico real (ej: "7")
      // Usamos un reemplazo preciso para no romper otras partes
      finalFormulaText = finalFormulaText.replace(diceExpr.raw, diceSum);
    }

    // 2. Resolver la ecuación matemática respetando paréntesis y prioridades
    let total = 0;
    try {
      // new Function es seguro aquí porque parseDiceNotation ya garantizó 
      // que finalFormulaText SOLO contiene números, (), +, -, *, /
      total = new Function(`return Math.round(${finalFormulaText})`)();
    } catch (mathError) {
      await interaction.reply({
        content: "❌ Error matemático. Revisa los paréntesis de tu fórmula.",
        ephemeral: true,
      });
      return;
    }

    // 3. Formatear la respuesta elegante para Discord
    let response = "";
    if (detailsLog.length > 0) {
      response += `🎲 **Dados:** ${detailsLog.join(" | ")}\n`;
    }
    
    // Mostramos la fórmula sustituida y el total
    // Ej: Recorrido: (15 + 4) * 2 = 38
    const formulaFormat = parsed.cleanedString
      .replace(/\*/g, " * ")
      .replace(/\+/g, " + ")
      .replace(/\-/g, " - ")
      .replace(/\//g, " / ");

    response += `🧮 **Fórmula:** \`${formulaFormat}\` ➔ \`${finalFormulaText.replace(/\*/g, "*")}\`\n`;
    response += `🏆 **Resultado:** **${total}**`;

    const embed = new EmbedBuilder()
      .setDescription(response)
      .setColor(0x00d26a);

    if (mensajeStr) {
      embed.setTitle(`📝 ${mensajeStr}`);
    }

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
