import { isAxiosError } from 'axios'
import type { teamSizes } from '@/lib/team-booking'
import { apiClient } from './index'
import type { API } from './types'

export interface TeamBooking {
  first_name: string
  last_name: string
  work_email: string
  organization: string
  role: string | null
  team_size: (typeof teamSizes)[number]
  explore: string | null
}

type BookingResult = { ok: true } | { ok: false; message: string }
type ValidationDetails = { errors: { loc: (string | number)[] }[] }

const fieldLabels: Record<keyof TeamBooking, string> = {
  first_name: 'first name',
  last_name: 'last name',
  work_email: 'work email',
  organization: 'organization',
  role: 'role',
  team_size: 'team size',
  explore: 'description'
}

export async function submitTeamBooking(booking: TeamBooking): Promise<BookingResult> {
  try {
    const { data } = await apiClient.post<API.GeneralResponse<unknown>>(
      '/v1/team-bookings',
      booking,
      { timeout: 15000 }
    )
    if (data.code === 20000) return { ok: true }
  } catch (error) {
    if (isAxiosError<API.GeneralResponse<ValidationDetails | null>>(error)) {
      const response = error.response
      if (response?.status === 429) {
        return { ok: false, message: 'Too many requests. Please try again later.' }
      }
      if (response?.status === 422) {
        const field = response.data?.data?.errors?.[0]?.loc?.[1]
        const label =
          field && Object.hasOwn(fieldLabels, field)
            ? fieldLabels[field as keyof TeamBooking]
            : 'details'
        return { ok: false, message: `Please edit your request and check your ${label}.` }
      }
    }
  }
  return { ok: false, message: 'We couldn’t confirm your request. Please try again later.' }
}
