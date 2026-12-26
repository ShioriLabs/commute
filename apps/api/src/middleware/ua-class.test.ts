import { describe, expect, it } from 'vitest'
import { classifyUa } from '@commute/constants'

describe('classifyUa', () => {
  it.each([
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot', 'ai-chatgpt-user'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.4; +https://openai.com/gptbot)', 'ai-gptbot'],
    ['Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)', 'ai-oai-searchbot'],
    ['Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', 'ai-claudebot'],
    // The contact address must not turn these into ClaudeBot.
    ['Mozilla/5.0 (compatible; Claude-User/1.0; +Claude-User@anthropic.com)', 'ai-claude-user'],
    ['Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)', 'ai-claude-searchbot'],
    ['Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)', 'ai-perplexity-user'],
    ['meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)', 'ai-meta-externalagent']
  ])('labels AI bots: %s', (ua, label) => {
    expect(classifyUa(ua)).toBe(label)
  })

  it.each([
    ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'googlebot'],
    ['facebookexternalhit/1.1', 'facebook'],
    ['Mozilla/5.0 (compatible; DuckDuckBot/1.1; https://duckduckgo.com/duckduckbot)', 'duckduckbot'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', 'browser'],
    ['Commute-Android/1.0.0 (Closed Test 4)', 'other'],
    ['KeretaWidget/1.0 (Android)', 'other'],
    [undefined, 'none']
  ])('keeps the other labels: %s', (ua, label) => {
    expect(classifyUa(ua)).toBe(label)
  })
})
