// Shared CORS headers for all API functions.
// Allow both the current primary and the live dizid.com alias without
// switching primary. ALLOWED_ORIGIN may also be a comma-separated list.
const DEFAULT_ALLOWED_ORIGINS = [
  'https://readmymind.me',
  'https://www.readmymind.me',
  'https://readmymind.dizid.com',
  'http://localhost:3000',
]

export function getAllowedOrigins() {
  const fromEnv = (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...fromEnv])
}

export function corsOrigin(event) {
  const origin = event?.headers?.origin || event?.headers?.Origin || ''
  const allowed = getAllowedOrigins()
  if (origin && allowed.has(origin)) return origin
  return process.env.ALLOWED_ORIGIN?.split(',')[0]?.trim() || 'https://readmymind.me'
}

export function getCorsHeaders(event) {
  return {
    'Access-Control-Allow-Origin': corsOrigin(event),
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  }
}

// Handle OPTIONS preflight request
export function handlePreflight(event) {
  return {
    statusCode: 200,
    headers: getCorsHeaders(event),
    body: '',
  }
}
