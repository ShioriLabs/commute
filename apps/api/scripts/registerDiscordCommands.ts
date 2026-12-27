import { COMMANDS } from '../src/utils/discord/commands'

// Send the slash commands to one Discord server, replacing the ones there. Run `pnpm
// discord:register` with the three values below in .env. The token stays off the Worker.

async function main() {
  const { DISCORD_APP_ID, DISCORD_GUILD_ID, DISCORD_BOT_TOKEN } = process.env
  if (!DISCORD_APP_ID || !DISCORD_GUILD_ID || !DISCORD_BOT_TOKEN) {
    throw new Error('Set DISCORD_APP_ID, DISCORD_GUILD_ID and DISCORD_BOT_TOKEN in apps/api/.env')
  }

  const response = await fetch(
    `https://discord.com/api/v10/applications/${DISCORD_APP_ID}/guilds/${DISCORD_GUILD_ID}/commands`,
    {
      method: 'PUT',
      headers: { 'Authorization': `Bot ${DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(COMMANDS)
    }
  )

  if (!response.ok) throw new Error(`Discord answered ${response.status}: ${await response.text()}`)
  console.log(`Registered ${COMMANDS.map(({ name }) => `/${name}`).join(' and ')}`)
}

main().catch((error: Error) => {
  console.error(error.message)
  process.exit(1)
})
