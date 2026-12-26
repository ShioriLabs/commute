import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { matchTrap, renderTrap } from '@commute/constants'

import { honeypot } from './honeypot'

const app = new Hono()
app.use('*', honeypot())
app.get('/stations', c => c.text('real'))

describe('matchTrap', () => {
  it.each(['/wp-admin', '/WP-Admin/', '/wp-login.php', '/.env', '/.git/config', '/phpmyadmin/index.php', '/wp-content/plugins/x.php'])(
    'matches %s', (path) => {
      expect(matchTrap(path)).not.toBeNull()
    })

  it.each(['/', '/stations/KCI/AC', '/openapi.json', '/_internal/trips', '/uploads/trips', '/fares/KCI-AC/KCI-JNG', '/sitemap.xml', '/.well-known/security.txt'])(
    'leaves %s alone', (path) => {
      expect(matchTrap(path)).toBeNull()
    })
})

describe('renderTrap', () => {
  it('serves a login form whose script reveals the rickroll', () => {
    const res = renderTrap(matchTrap('/wp-login.php')!)
    expect(res.contentType).toContain('text/html')
    expect(res.body).toContain('<form')
    expect(res.body).toContain('dQw4w9WgXcQ')
  })

  it('serves a fake env file with only documentation credentials', () => {
    const { body, contentType } = renderTrap(matchTrap('/.env')!)
    expect(contentType).toContain('text/plain')
    expect(body).toContain('AKIAIOSFODNN7EXAMPLE')
    expect(atob(/^DB_PASSWORD=(.+)$/m.exec(body)![1]!)).toBe('nevergonnagiveyouup')
    expect(body).toContain('OPENAI_API_KEY=sk-proj-d33zNu7s')
    expect(body).toContain('ANTHROPIC_API_KEY=sk-ant-api03-d33zNu7s')
    expect(body).not.toMatch(/AKIA(?!IOSFODNN7EXAMPLE)[A-Z0-9]{16}/)
  })
})

describe('honeypot middleware', () => {
  it('answers a trap with 200 and no-store', async () => {
    const res = await app.request('/.env')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('passes real routes through', async () => {
    const res = await app.request('/stations')
    expect(await res.text()).toBe('real')
  })
})
