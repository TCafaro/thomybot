
import {
  InteractionType,
  InteractionResponseType,
  verifyKey,
} from "discord-interactions";
import getRawBody from "raw-body";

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
                  "❌ Formato inválido. Usa el formato: `NdY` o `NdY+X` o múltiples dados como `1d20+4+2d8+3+1`",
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

          // Build the response prefix
          let responsePrefix = "";
          
          // Add message if provided
          if (mensaje) {
            responsePrefix += `${mensaje}. `;
          }
          
          // Add "Tirando" with formatted dice notation
          responsePrefix += `Tirando ${formatDiceNotation(parsed)}`;
          
          // Add advantage/disadvantage if present
          if (advantage) {
            const count = advantage.extraRolls; // Number of extra rolls
            if (advantage.type === "ventaja") {
              responsePrefix += count === 1 ? " con ventaja" : ` con ${count} ventajas`;
            } else {
              responsePrefix += count === 1 ? " con desventaja" : ` con ${count} desventajas`;
            }
          }
          
          responsePrefix += ": ";

          // Format the response
          const responseParts = [];

          // Add all dice rolls
          for (const rollData of allRollData) {
            if (rollData.hasAdvantage) {
              // Format: [roll1] [roll2] **[selectedRoll]**
              const formattedRolls = rollData.allRollSets.map((rolls, idx) => {
                const rollStr = `[${rolls.join(", ")}]`;
                return idx === rollData.selectedIndex
                  ? `**${rollStr}**`
                  : rollStr;
              });
              responseParts.push(formattedRolls.join(" "));
            } else {
              responseParts.push(`[${rollData.rolls.join(", ")}]`);
            }
          }

          // Add all modifiers
          for (const modifier of parsed.modifiers) {
            responseParts.push(modifier.toString());
          }

          // Join with + and add total
          let response = responsePrefix + responseParts.join(" + ");
          response += ` = **${total}**`;

          // Create embed with green border for successful roll
          const embed = {
            description: response,
            color: 0x00d26a, // Green color
          };

          return res.status(200).json({
            type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
            data: {
              embeds: [embed],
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
