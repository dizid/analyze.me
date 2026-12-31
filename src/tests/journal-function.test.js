// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../netlify/functions/utils/auth.js', () => ({
  getUserIdFromHeaders: vi.fn(async () => 'user-1'),
  unauthorized: () => ({ statusCode: 401 }),
}))
vi.mock('../../netlify/functions/utils/db.js', () => ({
  getDb: () => async () => [],
}))

const { handler } = await import('../../netlify/functions/journal.js')

describe('journal function', () => {
  // Regression: the response helper used an undefined `event` and crashed every request
  it('answers a signed-in GET with entries and CORS headers', async () => {
    const result = await handler({ httpMethod: 'GET', headers: { origin: 'https://readmymind.dizid.com' } })
    expect(result.statusCode).toBe(200)
    expect(JSON.parse(result.body)).toEqual({ entries: [] })
    expect(result.headers['Access-Control-Allow-Origin']).toBe('https://readmymind.dizid.com')
  })
})
