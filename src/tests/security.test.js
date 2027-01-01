// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

vi.mock('axios', () => ({ default: { post: vi.fn() } }))

const originalEnv = { ...process.env }

afterEach(() => {
  process.env = { ...originalEnv }
  vi.resetModules()
  vi.doUnmock('../../netlify/functions/utils/auth.js')
  vi.doUnmock('../../netlify/functions/utils/daily-limit.js')
  vi.doUnmock('../../netlify/functions/utils/db.js')
  vi.doUnmock('google-auth-library')
})

const post = (body, headers = {}) => ({
  httpMethod: 'POST',
  headers: { authorization: 'Bearer t', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
})

const loadHandler = async (allowance = async () => true) => {
  process.env.DEMO_MODE = 'false'
  process.env.ANTHROPIC_API_KEY = 'test-key'
  vi.doMock('../../netlify/functions/utils/auth.js', () => ({
    getUserIdFromHeaders: async () => 'user-1',
    unauthorized: () => ({ statusCode: 401 }),
  }))
  vi.doMock('../../netlify/functions/utils/daily-limit.js', () => ({ takeDailyAllowance: allowance }))
  const axios = (await import('axios')).default
  axios.post.mockReset()
  axios.post.mockResolvedValue({ data: { content: [{ text: 'ok' }], usage: {} } })
  const { handler } = await import('../../netlify/functions/utils/analyze-handler.js')
  return { handler, axios }
}

describe('Content-Security-Policy', () => {
  const toml = readFileSync('netlify.toml', 'utf8')
  const scriptSrc = toml.match(/script-src ([^;]+);/)[1]

  it('does not allow arbitrary inline scripts', () => {
    expect(scriptSrc).not.toContain('unsafe-inline')
  })

  it.each(['index.html', 'public/callback/github/index.html', 'public/callback/spotify/index.html'])(
    'has the hash of every inline script in %s',
    (file) => {
      const scripts = [...readFileSync(file, 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)]
      expect(scripts.length).toBeGreaterThan(0)
      for (const [, source] of scripts) {
        expect(scriptSrc).toContain(`'sha256-${createHash('sha256').update(source).digest('base64')}'`)
      }
    }
  )
})

describe('AI endpoint abuse limits', () => {
  it('a changing x-forwarded-for does not get around the rate limit', async () => {
    const { handler } = await loadHandler()
    const statuses = []
    for (let i = 0; i < 12; i++) {
      const res = await handler(post({ content: 'a', prompt: 'b' }, { 'x-forwarded-for': `10.0.0.${i}` }))
      statuses.push(res.statusCode)
    }
    expect(statuses.slice(10)).toEqual([429, 429])
  })

  it.each([
    ['a prompt over 5,000 characters', { content: 'a', prompt: 'x'.repeat(5001) }],
    ['content that is not a string', { content: ['x'.repeat(60000)], prompt: 'b' }],
    ['a body that is not JSON', '{oops'],
    ['a null body', 'null'],
  ])('refuses %s without calling the model', async (_name, body) => {
    const { handler, axios } = await loadHandler()
    const res = await handler(post(body))
    expect(res.statusCode).toBe(400)
    expect(axios.post).not.toHaveBeenCalled()
  })

  it.each([-1, 'lots', 1.5])('uses the default for max_tokens %s', async (max_tokens) => {
    const { handler, axios } = await loadHandler()
    await handler(post({ content: 'a', prompt: 'b', max_tokens }))
    expect(axios.post.mock.calls[0][1].max_tokens).toBe(400)
  })

  it('returns 429 over the daily limit without calling the model', async () => {
    const { handler, axios } = await loadHandler(async () => false)
    const res = await handler(post({ content: 'a', prompt: 'b' }))
    expect(res.statusCode).toBe(429)
    expect(axios.post).not.toHaveBeenCalled()
  })

  it('refuses the call when the daily limit cannot be checked', async () => {
    const { handler, axios } = await loadHandler(async () => { throw new Error('db down') })
    const res = await handler(post({ content: 'a', prompt: 'b' }))
    expect(res.statusCode).toBe(503)
    expect(res.body).not.toContain('db down')
    expect(axios.post).not.toHaveBeenCalled()
  })

  it('the function wrapper passes the platform IP and rejects anonymous calls', async () => {
    const { default: analyze, config } = await import('../../netlify/functions/analyze.mjs')
    expect(config.path).toBe('/api/analyze')
    expect(config.rateLimit).toEqual({ windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] })
    const res = await analyze(
      new Request('https://example.test/api/analyze', { method: 'POST', body: '{}' }),
      { ip: '203.0.113.1' }
    )
    expect(res.status).toBe(401)
  })
})

describe('Google token check', () => {
  it('rejects every token when no client ID is configured', async () => {
    delete process.env.VITE_GOOGLE_CLIENT_ID
    const verifyIdToken = vi.fn(async () => ({ getPayload: () => ({ sub: 'someone' }) }))
    vi.doMock('google-auth-library', () => ({ OAuth2Client: class { verifyIdToken = verifyIdToken } }))
    const { getUserIdFromHeaders } = await import('../../netlify/functions/utils/auth.js')
    expect(await getUserIdFromHeaders({ authorization: 'Bearer t' })).toBeNull()
    expect(verifyIdToken).not.toHaveBeenCalled()
  })
})
