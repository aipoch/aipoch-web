import { afterEach, expect, mock, test } from 'bun:test'
import { fetchBlogPost, fetchBlogPosts, fetchBlogSitemap } from '@/service/blog'
import { fetchLeaderboardResultDetail } from '@/service/leaderboard-results'
import { fetchSkillDetail, fetchSkillsForServer } from '@/service/skills'

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
})

test('public SSR reads opt out of response cloning and consume the JSON body', async () => {
  const bodies: Response[] = []
  const request = mock(async (_url: string, _init?: RequestInit) => {
    const response = Response.json({ code: 20000, data: { items: [], slug: 'demo' } })
    bodies.push(response)
    return response
  })
  globalThis.fetch = request as unknown as typeof fetch

  expect((await fetchBlogPost('demo'))?.slug).toBe('demo')
  await fetchBlogPosts({ page: 3 })
  await fetchBlogSitemap({ baseUrl: 'https://aipoch.com/blog' })
  await fetchSkillDetail('demo')
  await fetchSkillsForServer()
  await fetchLeaderboardResultDetail('demo')

  expect(request.mock.calls).toHaveLength(6)
  for (const [, init] of request.mock.calls) {
    expect(init?.cache).toBe('no-store')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  }
  expect(bodies.every((response) => response.bodyUsed)).toBe(true)
})

test('failed public reads release the body and preserve endpoint error handling', async () => {
  const cancel = mock()
  globalThis.fetch = mock(
    async () => new Response(new ReadableStream({ cancel }), { status: 503 })
  ) as unknown as typeof fetch

  expect(await fetchBlogPost('missing')).toBeNull()
  expect((await fetchBlogPosts()).items).toEqual([])
  expect(await fetchBlogSitemap({ baseUrl: 'https://aipoch.com/blog' })).toEqual([])
  await expect(fetchSkillDetail('missing')).rejects.toThrow('Failed to fetch skill detail: 503')
  expect(await fetchSkillsForServer()).toBeNull()
  await expect(fetchLeaderboardResultDetail('missing')).rejects.toThrow('503')
  expect(cancel).toHaveBeenCalledTimes(6)
})
