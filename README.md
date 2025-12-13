# ThomyBot - Discord Dice Bot (Serverless)

A Discord bot for rolling dice, deployed as a serverless function on Vercel.

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Environment Variables

You'll need the following environment variables:

- `DISCORD_TOKEN` - Your Discord bot token
- `DISCORD_CLIENT_ID` - Your Discord application/client ID
- `DISCORD_PUBLIC_KEY` - Your Discord application public key (found in the Discord Developer Portal)

### 3. Register Commands

Before deploying, register your slash commands with Discord:

```bash
npm run register
```

This only needs to be run once (or whenever you change commands).

### 4. Deploy to Vercel

1. Install Vercel CLI: `npm i -g vercel`
2. Run `vercel` in the project directory
3. Add your environment variables in the Vercel dashboard:
   - Go to your project settings
   - Navigate to Environment Variables
   - Add `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and `DISCORD_PUBLIC_KEY`

### 5. Configure Discord Webhook

1. Go to the Discord Developer Portal
2. Navigate to your application
3. Go to the "General Information" tab
4. Under "Interactions Endpoint URL", enter: `https://your-vercel-url.vercel.app/api/bot`
5. Save changes

## How It Works

- The bot runs as a serverless function at `/api/bot`
- Discord sends interaction webhooks to this endpoint
- The function verifies the request signature and handles slash commands
- No persistent connection needed - it's fully serverless!

## Commands

- `/tirar` - Roll dice with various options
