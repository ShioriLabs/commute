import { COMMANDS } from '../src/utils/discord/commands'

// Send the slash commands to one Discord server, replacing the ones there. Run `pnpm
// discord:register` with the three values below in the shell. The token stays off the Worker.

const { DISCORD_APP_ID, DISCORD_GUILD_ID, DISCORD_BOT_TOKEN } = process.env
if (!DISCORD_APP_ID || !DISCORD_GUILD_ID || !DISCORD_BOT_TOKEN) {
  console.error('Set DISCORD_APP_ID, DISCORD_GUILD_ID and DISCORD_BOT_TOKEN')
  process.exit(1)
}

const response = await fetch(
  `https://discord.com/api/v10/applications/${DISCORD_APP_ID}/guilds/${DISCORD_GUILD_ID}/commands`,
  {
    method: 'PUT',
    headers: { 'Authorization': `Bot ${DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(COMMANDS)
  }
)

if (!response.ok) {
  console.error(`Discord answered ${response.status}: ${await response.text()}`)
  process.exit(1)
}
console.log(`Registered ${COMMANDS.map(({ name }) => `/${name}`).join(' and ')}`)
