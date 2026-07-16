import {
  InteractionType,
  InteractionResponseType,
  verifyKey,
} from "discord-interactions";
import getRawBody from "raw-body";
import { EmbedBuilder } from "discord.js"; 

// Function to parse dice notation with multiple dice types and modifiers
// e.g., "1d20-4+2d8+3*1" or "3d20+7"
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

// Function to format dice notation for display (e.g., "2d20+1d6" -> "2d20 + 1d6")
function formatDiceNotation(parsed) {
  const parts = [];
  
  // Add dice expressions
  for (const diceExpr of parsed.diceExpressions) {
    parts.push(`${diceExpr.numDice}d${diceExpr.numFaces}`);
  }
  
  // Add modifiers
  for (const modifier of parsed.modifiers) {
    parts.push(modifier.toString());
  }
  
  return parts.join(" + ");
}

// Helper to get raw body from request stream
// This is critical for Discord signature verification
async function getRawBodyString(req) {
  try {
    // Try using raw-body package first (more reliable)
    const body = await getRawBody(req, {
      encoding: "utf8",
      limit: "1mb",
    });
    return typeof body === "string" ? body : body.toString("utf8");
  } catch (error) {
    // Fallback to stream reading
    return new Promise((resolve, reject) => {
      let body = "";

      req.on("data", (chunk) => {
        body += chunk.toString("utf8");
      });

      req.on("end", () => {
        resolve(body);
      });

      req.on("error", (err) => {
        reject(err);
      });
    });
  }
}

export default async function handler(req, res) {
  // Only handle POST requests
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    // Get raw body for signature verification (must be string, not bytes)
    const rawBody = await getRawBodyString(req);

    if (!rawBody || rawBody.length === 0) {
      console.error("Empty or missing request body");
      return res.status(400).json({ error: "Missing request body" });
    }

    console.log("Raw body received, length:", rawBody.length);

    // Verify the request signature
    const signature = req.headers["x-signature-ed25519"];
    const timestamp = req.headers["x-signature-timestamp"];

    if (!signature || !timestamp) {
      console.error("Missing signature headers", {
        hasSignature: !!signature,
        hasTimestamp: !!timestamp,
      });
      return res.status(401).json({ error: "Bad request signature" });
    }

    if (!process.env.DISCORD_PUBLIC_KEY) {
      console.error("DISCORD_PUBLIC_KEY not set in environment variables");
      return res.status(500).json({ error: "Server configuration error" });
    }

    // Log public key length for debugging (first 10 chars only for security)
    const publicKeyPreview = process.env.DISCORD_PUBLIC_KEY.substring(0, 10);
    console.log(
      "Public key preview:",
      publicKeyPreview + "...",
      "Length:",
      process.env.DISCORD_PUBLIC_KEY.length
    );

    // Verify the signature using discord-interactions library
    // IMPORTANT: verifyKey is async and must be awaited!
    const isValidRequest = await verifyKey(
      rawBody,
      signature,
      timestamp,
      process.env.DISCORD_PUBLIC_KEY
    );

    if (!isValidRequest) {
      console.error("Invalid request signature - verification failed", {
        rawBodyLength: rawBody.length,
        hasSignature: !!signature,
        hasTimestamp: !!timestamp,
        hasPublicKey: !!process.env.DISCORD_PUBLIC_KEY,
      });
      return res.status(401).json({ error: "Bad request signature" });
    }

    console.log("Signature verification passed");

    // Parse the body after verification
    const message = JSON.parse(rawBody);
    console.log("Parsed message type:", message.type);

    // Handle PING from Discord (verification request)
    // Discord requires: 200 response with { type: 1 } and valid Content-Type header
    // Must respond synchronously in the same request
    if (message.type === InteractionType.PING) {
      console.log("Received PING from Discord - responding with PONG");
      // Discord requires exactly { type: 1 }
      const pongResponse = { type: 1 };
      console.log("Sending PONG response:", JSON.stringify(pongResponse));

      // Send response with explicit status 200 and Content-Type
      res.status(200).json(pongResponse);
      return;
    }

    // Handle APPLICATION_COMMAND interactions
    if (message.type === InteractionType.APPLICATION_COMMAND) {
      const { name, options } = message.data;

      if (name === "tirar") {
        try {
          // Extract options
          const diceString = options?.find(
            (opt) => opt.name === "dados"
          )?.value;
          const ventajaStr = options?.find(
            (opt) => opt.name === "ventaja"
          )?.value;
          const desventajaStr = options?.find(
            (opt) => opt.name === "desventaja"
          )?.value;
          const mensaje = options?.find((opt) => opt.name === "mensaje")?.value;

          if (!diceString) {
            return res.status(200).json({
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                content:
                  "❌ Falta el parámetro 'dados'. Usa: `/tirar dados:1d20`",
                flags: 64, // EPHEMERAL
              },
            });
          }

          // Parse the dice notation
          const parsed = parseDiceNotation(diceString);

          if (!parsed) {
            return res.status(200).json({
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                content:
                  "❌ Formato inválido. Usa operaciones válidas como: `(1d20+4)*2`, `3d6-(2d4/2)` o `1d10*3+5`",
                flags: 64, // EPHEMERAL
              },
            });
          }

          // Parse advantage/disadvantage
          const advantage = parseAdvantage(ventajaStr, desventajaStr);
          if (ventajaStr || desventajaStr) {
            if (!advantage) {
              return res.status(200).json({
                type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
                data: {
                  content:
                    "❌ Formato inválido de ventaja/desventaja. Usa: un número (ej: `2`), `ventaja`, o `desventaja`",
                  flags: 64, // EPHEMERAL
                },
              });
            }
          }

          // Roll all dice expressions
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
            return res.status(200).json({
              type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
              data: {
                content: "❌ Error matemático. Revisa los paréntesis de tu fórmula.",
                flags: 64, // EPHEMERAL
              },
            });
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
      
          if (mensaje) {
            embed.setTitle(`📝 ${mensaje}`);
          }
      
          return res.status(200).json({
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              embeds: [embed.toJSON()],
            },
          });
        } catch (error) {
          console.error("Error processing /tirar command:", error);
          return res.status(200).json({
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              content: "❌ Ocurrió un error al procesar el comando.",
              flags: 64, // EPHEMERAL
            },
          });
        }
      }
    }

    // Unknown interaction type
    return res.status(400).json({ error: "Unknown interaction type" });
  } catch (error) {
    console.error("Error handling request:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
}