import { isAxiosError } from 'axios'
import { apiClient } from './index'
import type { API } from './types'

export const teamSizes = ['2–10', '11–50', '51–200', '200+'] as const

export interface TeamBooking {
  first_name: string
  last_name: string
  work_email: string
  organization: string
  role: string | null
  team_size: (typeof teamSizes)[number]
  explore: string | null
}

export async function submitTeamBooking(booking: TeamBooking) {
  const { data } = await apiClient.post<API.GeneralResponse<{ message: string }>>(
    '/v1/team-bookings',
    booking,
    { timeout: 15000 }
  )
  if (data.code !== 20000 || !data.data?.message) throw new Error('Demo submission failed')
}

const fieldLabels: Record<string, string> = {
  first_name: 'first name',
  last_name: 'last name',
  work_email: 'work email',
  organization: 'organization',
  role: 'role',
  team_size: 'team size',
  explore: 'description'
}

export function bookingErrorMessage(error: unknown) {
  if (isAxiosError(error)) {
    if (error.response?.status === 429) return 'Too many requests. Please try again later.'
    if (error.response?.status === 422) {
      const field = error.response.data?.data?.errors?.[0]?.loc?.[1]
      const label = Object.hasOwn(fieldLabels, field) ? fieldLabels[field] : 'details'
      return `Please edit your request and check your ${label}.`
    }
  }
  return 'We couldn’t confirm your request. Please try again later.'
}
