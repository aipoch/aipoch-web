import { HttpResponse, http } from 'msw'
import { indexNowFixture } from '../fixtures'

const { host, key, pages } = indexNowFixture
const keyLocation = `https://${host}/indexnow.txt`
type Submission = { host: string; key: string; keyLocation: string; urlList: string[] }

export const indexNowHandlers = [
  http.get(`https://${host}/sitemap.xml`, () =>
    HttpResponse.xml(
      `<urlset>${pages
        .map(({ loc, lastmod }) => `<url><loc>${loc}</loc><lastmod>${lastmod}</lastmod></url>`)
        .join('')}</urlset>`
    )
  ),
  http.get(keyLocation, () => HttpResponse.text(key)),
  http.post<never, Submission>('https://api.indexnow.org/indexnow', async ({ request }) => {
    const body = await request.json().catch(() => null)
    if (
      !Array.isArray(body?.urlList) ||
      !body.urlList.length ||
      body.urlList.length > 10_000 ||
      !request.headers.get('content-type')?.startsWith('application/json')
    ) {
      return new HttpResponse(null, { status: 400 })
    }
    if (body.key !== key || body.keyLocation !== keyLocation) {
      return new HttpResponse(null, { status: 403 })
    }
    if (
      body.host !== host ||
      body.urlList.some(
        (url) =>
          typeof url !== 'string' || !URL.canParse(url) || new URL(url).origin !== `https://${host}`
      )
    ) {
      return new HttpResponse(null, { status: 422 })
    }
    return new HttpResponse(null, { status: 200 })
  })
]
