import type { LeaderboardBreadcrumb } from '@/app/(commonLayout)/leaderboard/items/[slug]/components/build-leaderboard-eval-props'
import { INTERNAL_API_URL } from '@/lib/config'
import { fetchSsrJson } from './ssr-json'

/** Data returned by GET `/v1/leaderboards/results/{result_path}`. */
export interface LeaderboardResultDetailData {
  raw_result_json: unknown
  breadcrumb?: LeaderboardBreadcrumb
}

export interface LeaderboardResultDetailEnvelope {
  code: number
  msg: string
  data: LeaderboardResultDetailData
}

/** `result_path` is the evaluation path used as the slug in `/leaderboard/items/[slug]`. */
export async function fetchLeaderboardResultDetail(
  resultPath: string
): Promise<LeaderboardResultDetailEnvelope> {
  const base = INTERNAL_API_URL.replace(/\/$/, '')
  const url = `${base}/v1/leaderboards/results/${encodeURIComponent(resultPath)}`

  const res = await fetchSsrJson<LeaderboardResultDetailEnvelope>(url)
  if (!res.ok) {
    throw new Error(`Failed to fetch leaderboard result: ${res.status} — ${url}`)
  }

  return res.data
}
