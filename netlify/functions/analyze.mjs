// POST /api/analyze: the AI endpoint.
// A v2 function so Netlify itself enforces the rate limit below, across all
// instances. The request logic lives in utils/analyze-handler.js.
import { handler } from './utils/analyze-handler.js'

export default async (request, context) => {
  const result = await handler({
    httpMethod: request.method,
    headers: {
      ...Object.fromEntries(request.headers),
      // Set by the platform, so a visitor cannot fake it
      'x-nf-client-connection-ip': context.ip,
    },
    body: await request.text(),
  })
  return new Response(result.body, { status: result.statusCode, headers: result.headers })
}

export const config = {
  path: '/api/analyze',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}
