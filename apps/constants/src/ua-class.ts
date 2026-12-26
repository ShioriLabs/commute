/** Label a User-Agent for the request logs. First match wins; needles are in lowercase. */
const UA_CLASSES: readonly [label: string, needle: string][] = [
  ['googlebot', 'googlebot'],
  ['bingbot', 'bingbot'],
  ['facebook', 'facebookexternalhit'],
  ['twitter', 'twitterbot'],
  ['slack', 'slackbot'],
  ['discord', 'discordbot'],
  ['whatsapp', 'whatsapp'],
  ['telegram', 'telegrambot'],
  ['linkedin', 'linkedinbot'],
  ['pinterest', 'pinterest'],
  ['reddit', 'redditbot'],
  ['embedly', 'embedly'],
  ['skype', 'skypeuripreview'],
  ['applebot', 'applebot'],
  ['yandex', 'yandex'],
  ['duckduckbot', 'duckduckbot'],
  ['baidu', 'baiduspider']
]

/** AI bots, labelled `ai-<name>`. */
const AI_BOTS: readonly string[] = [
  // Fetching for a person who asked.
  'chatgpt-user',
  'claude-user',
  'claude-code',
  'perplexity-user',
  'meta-externalfetcher',
  'mistralai-user',
  'gemini-deep-research',
  'google-notebooklm',
  'duckassistbot',
  // Building a search index.
  'oai-searchbot',
  'claude-searchbot',
  'perplexitybot',
  // Collecting training data, or a mix.
  'gptbot',
  'claudebot',
  'meta-externalagent',
  'amazonbot',
  'bytespider',
  'ccbot',
  'deepseekbot',
  'grokbot',
  'kimibot'
]

export function classifyUa(ua: string | undefined): string {
  if (!ua) return 'none'
  const lower = ua.toLowerCase()
  for (const [label, needle] of UA_CLASSES) {
    if (lower.includes(needle)) return label
  }
  for (const bot of AI_BOTS) {
    if (lower.includes(bot)) return `ai-${bot}`
  }
  // Browsers always send "Mozilla/"; anything else is its own bucket.
  return lower.includes('mozilla/') ? 'browser' : 'other'
}
