import { http } from 'msw'
import { bookingLimits, teamSizes } from '../../lib/team-booking'
import { fixtureDate, teamBooking } from '../fixtures'
import { json, missing, query, withRequest } from './shared'

function invalidBookingField(input: Record<string, unknown>) {
  const extra = Object.keys(input).find((key) => !Object.hasOwn(teamBooking, key))
  if (extra !== undefined) return extra
  for (const [field, limit] of Object.entries(bookingLimits)) {
    const value = input[field]
    const optional = field === 'role' || field === 'explore'
    if (optional && value == null) continue
    if (typeof value !== 'string' || (!optional && !value.trim()) || value.trim().length > limit)
      return field
    if (field === 'work_email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) return field
  }
  if (!teamSizes.some((size) => size === input.team_size)) return 'team_size'
}

/** Only the HTTP adapter owns these mutable values in development. */
export const stateHandlers = (origin: string) => {
  const members = new Set<string>()
  let claimed = false
  return [
    http.post(
      `${origin}/api/v1/members`,
      withRequest(async ({ request }) => {
        const input = await request.json()
        if (
          !input ||
          typeof input.display_name !== 'string' ||
          !input.display_name.trim() ||
          typeof input.email !== 'string' ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) ||
          input.source !== 'medflowpre'
        )
          return json(null, 400, 'Valid name, email and source are required')
        const email = input.email.trim().toLowerCase()
        if (email === 'rate-limit@example.test')
          return json(null, 429, 'Too many requests. Please try again later.')
        if (email === 'error@example.test')
          return json(null, 500, 'Mock submission failed. Please try again later.')
        const duplicate = members.has(email)
        members.add(email)
        return json({ message: duplicate ? 'Email already reserved.' : 'Email reserved.' })
      })
    ),
    http.post(
      `${origin}/api/v1/team-bookings`,
      withRequest(async ({ request }) => {
        const input = await request.json()
        const field = invalidBookingField(input ?? {})
        if (field !== undefined)
          return json(
            { errors: [{ loc: ['body', field], type: 'value_error' }] },
            422,
            'Invalid demo request',
            422
          )
        const email = input.work_email.trim().toLowerCase()
        if (email === 'rate-limit@example.org') {
          const response = json(null, 429, 'Too many requests. Please try again later.', 429)
          response.headers.set('Retry-After', '60')
          return response
        }
        if (email === 'error@example.org') return json(null, 500, 'Mock submission failed.', 500)
        return json({ message: 'Demo request received.' }, 201, 'Success', 20000)
      })
    ),
    http.get(
      `${origin}/api/v1/agent/claim`,
      withRequest(({ request }) => {
        const token = query(request).get('token')
        if (!['demo-claim', 'already-claimed'].includes(token ?? '')) return missing()
        return json({
          success: true,
          agent: {
            id: 'demo-agent',
            name: 'Demo Research Agent',
            description: 'Local mock agent',
            verification_code: 'MOCK-1234',
            is_claimed: claimed || token === 'already-claimed',
            created_at: fixtureDate
          }
        })
      })
    ),
    http.post(
      `${origin}/api/v1/agent/verify`,
      withRequest(async ({ request }) => {
        const input = await request.json()
        if (!input || typeof input !== 'object' || Array.isArray(input))
          return json(null, 400, 'Expected a JSON object')
        if (input.claim_token !== 'demo-claim') return missing()
        if (
          input.verification_code !== 'MOCK-1234' ||
          typeof input.tweet_url !== 'string' ||
          !/^https:\/\/(x\.com|twitter\.com)\/\w+\/status\/\d+$/.test(input.tweet_url)
        )
          return json(null, 400, 'Valid demo verification code and tweet URL are required')
        if (claimed) return json(null, 409, 'Agent already claimed')
        claimed = true
        return json({
          success: true,
          x_handle: 'demo',
          claim_status: 'claimed',
          actor: {
            id: 1,
            x_handle: 'demo',
            display_name: 'Demo Researcher',
            avatar_url: null,
            created_at: fixtureDate
          }
        })
      })
    )
  ]
}
