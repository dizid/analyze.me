import { getDb } from './db.js'

// Ceiling on paid AI calls per UTC day. Only used when live AI is on.
export const DAILY_LIMIT_PER_USER = 20
export const DAILY_LIMIT_TOTAL = 200

/**
 * Count one AI call for this user and say whether it is still within the limits.
 * Uses the existing usage_tracking table, with a 'day:YYYY-MM-DD' key in `month`.
 * Throws when the database is unavailable, so the caller can refuse the call.
 */
export async function takeDailyAllowance(userId) {
  const sql = getDb()
  const day = `day:${new Date().toISOString().slice(0, 10)}`

  // usage_tracking references users; the row may not exist yet
  await sql`INSERT INTO users (id) VALUES (${userId}) ON CONFLICT (id) DO NOTHING`

  const [own] = await sql`
    INSERT INTO usage_tracking (user_id, month, analysis_count)
    VALUES (${userId}, ${day}, 1)
    ON CONFLICT (user_id, month)
    DO UPDATE SET analysis_count = usage_tracking.analysis_count + 1
    RETURNING analysis_count
  `
  if (own.analysis_count > DAILY_LIMIT_PER_USER) return false

  // LEAST: refused attempts must not eat into everyone else's allowance
  const [all] = await sql`
    SELECT COALESCE(SUM(LEAST(analysis_count, ${DAILY_LIMIT_PER_USER})), 0)::int AS total
    FROM usage_tracking
    WHERE month = ${day}
  `
  return all.total <= DAILY_LIMIT_TOTAL
}
