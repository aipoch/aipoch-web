import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  type BrowserContext,
  type BrowserContextOptions,
  chromium,
  devices,
  expect,
  type Locator,
  type Page,
  type Route
} from '@playwright/test'

const galleryPath = '/open-science/use-cases'
const detailPath = `${galleryPath}/rainfall`
const rainfallTitle = 'Rainfall and river discharge'
const legacyTitle = 'Legacy research'
const observations = 'Station A: 18 mm rain, 42 cubic metres per second.'
const fileName = {
  index: 'attachment.json',
  note: 'introduction.md',
  ordinaryMarkdown: 'attachment.md',
  text: 'station-observations.txt',
  image: 'river-discharge.png',
  archive: 'rainfall.science'
}

const profiles = {
  desktop: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 960 } },
  mobile: devices['Pixel 5']
}

type Profile = keyof typeof profiles
type RunJourney = (context: BrowserContext, profile: Profile) => Promise<void>

async function withOfficialCases(
  web: string,
  api: string,
  run: RunJourney,
  selectedProfiles: Profile[] = ['desktop', 'mobile'],
  contextOptions?: BrowserContextOptions
) {
  const update = (mode: string) =>
    fetch(`${api}/__mock/use-case-manifest`, { method: 'PUT', body: JSON.stringify({ mode }) })
  const browser = await chromium.launch()
  try {
    expect((await update('detail-attachments')).ok).toBe(true)
    await expect
      .poll(
        async () => (await (await fetch(`${web}${galleryPath}`)).text()).includes(rainfallTitle),
        { timeout: 15000 }
      )
      .toBe(true)
    for (const profile of selectedProfiles) {
      const context = await browser.newContext({ ...profiles[profile], ...contextOptions })
      context.setDefaultTimeout(15000)
      context.setDefaultNavigationTimeout(30000)
      try {
        await run(context, profile)
      } finally {
        await context.close()
      }
    }
  } finally {
    await browser.close()
    expect((await update('normal')).ok).toBe(true)
    await expect
      .poll(
        async () => (await (await fetch(`${web}${galleryPath}`)).text()).includes(rainfallTitle),
        { timeout: 15000 }
      )
      .toBe(false)
  }
}

async function capture(page: Page, profile: Profile, step: string, subject?: Locator) {
  const output = process.env.CASE_ATTACHMENT_SCREENSHOTS
  if (!output) return
  const directory = join(output, profile)
  await mkdir(directory, { recursive: true })
  await dismissConsent(page)
  await subject?.scrollIntoViewIfNeeded()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await writeFile(
    join(directory, `${step}.png`),
    await page.screenshot({
      animations: 'disabled',
      scale: 'css',
      style: 'nextjs-portal { visibility: hidden }'
    }),
    { flag: 'wx' }
  )
}

export async function expectHiddenAfterResponse(
  page: Page,
  url: string,
  status: number,
  entry: Locator,
  navigate: () => Promise<unknown>
) {
  const [response] = await Promise.all([page.waitForResponse(url), navigate()])
  expect(response.status()).toBe(status)
  await expectUnavailable(page, entry)
}

async function expectUnavailable(page: Page, entry: Locator) {
  await expect(page.locator('[data-attachment-check="unavailable"]')).toBeAttached()
  await expect(entry).toHaveCount(0)
  await expect(page.getByText(/Could not check for attachments/)).toHaveCount(0)
}

function attachmentControls(page: Page, profile: Profile) {
  return {
    root: page.locator('[data-attachment-expanded]'),
    banner: page.getByRole('button', { name: /Session package attachments/i }),
    panel: page.getByRole('region', { name: 'Attachment preview', exact: true }),
    title: page.getByRole('heading', { level: 1, name: rainfallTitle, exact: true }),
    note: page.getByRole('heading', { name: 'Monitoring stations', exact: true }),
    file: (name: string) => page.getByRole('button', { name, exact: true }),
    activate: (locator: Locator) => (profile === 'mobile' ? locator.tap() : locator.click())
  }
}

function observeRainfall(context: BrowserContext, api: string) {
  const base = `${api}/use-case-manifest/rainfall/`
  const asset = (name: string) => `${base}attachment/${name}`
  const requests: string[] = []
  context.on('request', (request) => {
    const url = new URL(request.url())
    const prefix = `${url.origin}${url.pathname}`
    if (prefix.startsWith(base) && !request.serviceWorker())
      requests.push(prefix.slice(base.length))
  })
  return {
    asset,
    discovery: `${base}extracted/manifest.json`,
    archive: `${base}${fileName.archive}`,
    assets: () => requests.filter((path) => path.startsWith('attachment/')),
    packages: () => requests.filter((path) => path === fileName.archive)
  }
}

const area = (locator: Locator) =>
  locator.evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight }))

const packagesServed = async (api: string): Promise<number> => {
  const response = await fetch(`${api}/__mock/use-case-manifest`)
  expect(response.ok).toBe(true)
  return (await response.json()).packageRequests
}

async function bounds(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error(`Missing layout box for ${locator}`)
  return box
}

export async function verifyCaseDetailAttachmentJourney(web: string, api: string) {
  await withOfficialCases(web, api, async (context, profile) => {
    const page = await context.newPage()
    const network = observeRainfall(context, api)
    const { root, banner, panel, title, note, file, activate } = attachmentControls(page, profile)
    const workspace = page.locator('[data-case-detail-workspace]')
    const packageCount = await packagesServed(api)
    const card = page.getByTestId('use-case-grid').locator(`a[href="${detailPath}"]`)
    await page.goto(`${web}${galleryPath}`)
    const consent = page.getByRole('button', { name: 'Reject non-essential' })
    if (await consent.isVisible()) await activate(consent)
    await expect(card).toContainText(rainfallTitle)
    await capture(page, profile, '01-marketplace', card)
    await activate(card)
    await expect(page).toHaveURL(`${web}${detailPath}`, { timeout: 15000 })
    await expect(title).toBeVisible()
    await expect(banner).toHaveAttribute('aria-expanded', 'false')
    await expect(root).toHaveAttribute('data-attachment-expanded', 'false')
    await expect(panel).toHaveCount(0)
    expect(network.assets()).toEqual([`attachment/${fileName.index}`])
    expect(network.packages()).toEqual([])
    expect(await packagesServed(api)).toBe(packageCount)
    const actions = page.getByRole('region', { name: 'Research actions' }).first()
    await expect(actions.getByRole('button', { name: 'Open in Open-Science' })).toBeVisible()
    await expect(actions.getByRole('link', { name: 'Download research package' })).toHaveAttribute(
      'href',
      network.archive
    )
    await expect(actions.getByRole('link', { name: 'View the research session' })).toHaveAttribute(
      'href',
      `${detailPath}/replay`
    )
    const expectDetailLayout = async () => {
      await expect(title).toHaveCSS('box-shadow', 'none')
      const toolbarBox = await bounds(actions)
      expect((await bounds(banner)).y).toBeGreaterThanOrEqual(toolbarBox.y + toolbarBox.height)
    }
    await expectDetailLayout()
    const cover = page.getByRole('img', { name: rainfallTitle, exact: true })
    await cover.scrollIntoViewIfNeeded()
    await expect
      .poll(() => cover.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0)
    const collapsed = await area(workspace)
    await capture(page, profile, '02-collapsed', title)

    await activate(banner)
    await expect(note).toBeVisible()
    await expect(root).toHaveAttribute('data-attachment-expanded', 'true')
    await expect(banner).toHaveAttribute('aria-expanded', 'true')
    await expect(file(fileName.note)).toHaveAttribute('aria-pressed', 'true')
    const ordinaryMarkdown = page
      .getByRole('heading', { name: 'Files', exact: true })
      .locator('..')
      .getByRole('button', { name: fileName.ordinaryMarkdown, exact: true })
    await expect(ordinaryMarkdown).toHaveAttribute('aria-pressed', 'false')
    expect(network.assets()).toEqual([
      `attachment/${fileName.index}`,
      `attachment/${fileName.note}`
    ])
    await expectDetailLayout()
    const panelNode = await panel.elementHandle()
    const headingBox = await bounds(title)
    const bannerBox = await bounds(banner)
    const panelBox = await bounds(panel)
    expect(bannerBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height - 1)
    expect(panelBox.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height - 1)
    if (profile === 'desktop') {
      await expect.poll(async () => (await area(workspace)).width).toBeGreaterThan(collapsed.width)
      await expect(workspace).toHaveCSS('transition-duration', '0.18s')
      expect(panelBox.x).toBeGreaterThanOrEqual(bannerBox.x + bannerBox.width - 1)
      expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(headingBox.x + headingBox.width + 1)
    } else {
      await expect(page.getByRole('separator', { name: 'Resize attachment preview' })).toHaveCount(
        0
      )
      expect(panelBox.y).toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height - 1)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      ).toBeLessThanOrEqual(1)
    }
    await expect.poll(async () => (await area(workspace)).height).toBeGreaterThan(collapsed.height)
    const toolbar = panel.getByRole('toolbar', { name: 'Attachment history' })
    const back = toolbar.getByRole('button', { name: 'Back', exact: true })
    const forward = toolbar.getByRole('button', { name: 'Forward', exact: true })
    await expect(back).toBeDisabled()
    await expect(forward).toBeDisabled()
    await expect(toolbar).toHaveText('')
    await expect(back.locator('svg')).toBeVisible()
    await expect(forward.locator('svg')).toBeVisible()
    await capture(page, profile, '03-default-note', note)

    const textRow = file(fileName.text)
    await expect(textRow).toHaveAttribute('title', fileName.text)
    await expect(textRow.locator('small')).toHaveText(`${Buffer.byteLength(observations)} B`)
    const observation = panel.getByText(observations, { exact: true })
    await activate(file(fileName.text))
    await expect(observation).toBeVisible()
    await expect(file(fileName.text)).toHaveAttribute('aria-pressed', 'true')
    await expect(note).toHaveCount(0)
    expect(await panel.evaluate((element, original) => element === original, panelNode)).toBe(true)
    await capture(page, profile, '04-selected-text', observation)
    if (profile === 'desktop') {
      await back.hover()
      await expect(page.getByRole('tooltip', { name: 'Back' })).toBeVisible()
      await expect(back).toHaveCSS('color', 'rgb(23, 23, 23)')
      await expect(back.locator('..')).toHaveCSS('background-color', 'rgb(237, 237, 237)')
      await capture(page, profile, '04-history-hover')
    }

    await activate(file(fileName.note))
    await expect(note).toBeVisible()
    const noteLink = panel.getByRole('link', { name: 'Read the station observations' })
    await expect(noteLink).toHaveAttribute('target', '_blank')
    await expect(noteLink).toHaveAttribute('rel', 'noopener')
    const [popup] = await Promise.all([page.waitForEvent('popup'), activate(noteLink)])
    await expect(popup).toHaveURL(/\/rainfall\/attachment\?file=/)
    await expect(popup.getByText(observations, { exact: true })).toBeVisible()
    expect(await popup.evaluate(() => window.opener)).toBeNull()
    await popup.reload()
    await expect(popup.getByText(observations, { exact: true })).toBeVisible()
    await popup.close()
    await expect(file(fileName.note)).toHaveAttribute('aria-pressed', 'true')
    await expect(note).toBeVisible()
    await expect(page).toHaveURL(`${web}${detailPath}`)
    expect(await panel.evaluate((element, original) => element === original, panelNode)).toBe(true)
    await capture(page, profile, '05-note-link', note)
    await activate(file(fileName.text))
    await expect(observation).toBeVisible()
    await activate(back)
    await expect(note).toBeVisible()
    await expect(forward).toBeEnabled()
    if (profile === 'desktop') {
      await back.focus()
      await back.press('ArrowRight')
      await expect(forward).toBeFocused()
      await expect(page.getByRole('tooltip', { name: 'Forward' })).toBeVisible()
      await forward.press('Enter')
    } else {
      await activate(forward)
    }
    await expect(observation).toBeVisible()
    await expect(forward).toBeDisabled()
    await activate(back)
    await expect(note).toBeVisible()

    await activate(file(fileName.image))
    const image = panel.getByRole('img', { name: fileName.image, exact: true })
    await expect(image).toBeVisible()
    await expect(forward).toBeDisabled()
    await expect(page).toHaveURL(`${web}${detailPath}`)
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBe(640)
    if (profile === 'mobile') {
      await expect(image).not.toHaveCSS('transform', 'none')
      await expect
        .poll(() =>
          image.evaluate((element) => {
            const plot = element.getBoundingClientRect()
            const frame = element.parentElement?.getBoundingClientRect()
            if (!frame) throw new Error('Missing image preview frame')
            return Math.max(
              frame.left - plot.left,
              plot.right - frame.right,
              frame.top - plot.top,
              plot.bottom - frame.bottom
            )
          })
        )
        .toBeLessThanOrEqual(1)
    }
    expect(await panel.evaluate((element, original) => element === original, panelNode)).toBe(true)
    await capture(page, profile, '06-image', image)
    const download = panel.getByRole('link', { name: `Download ${fileName.image}` })
    const close = panel.getByRole('button', { name: 'Close attachment preview' })
    await expect(download).toHaveText('')
    await expect(close).toHaveText('')
    const { width, height } = await bounds(download)
    const closeBounds = await bounds(close)
    expect(width).toBe(height)
    expect([closeBounds.width, closeBounds.height]).toEqual([width, height])
    if (profile === 'desktop') {
      await download.hover()
      await expect(page.getByRole('tooltip', { name: 'Download', exact: true })).toBeVisible()
      await close.focus()
      await expect(page.getByRole('tooltip', { name: 'Close preview', exact: true })).toBeVisible()
    }
    const beforeDownload = network.assets()
    const downloaded = page.waitForEvent('download', { timeout: 10000 })
    await activate(download)
    const saved = await downloaded
    expect(saved.suggestedFilename()).toBe(fileName.image)
    const downloadedBytes = await Bun.file(await saved.path()).arrayBuffer()
    expect(Bun.CryptoHasher.hash('sha256', downloadedBytes, 'hex')).toBe(
      '4b5e2a526429fcd25be306a259f962fe8a562d5f330f2026fd81cb7c96c5f7c6'
    )
    await saved.delete()
    expect(network.assets()).toEqual(beforeDownload)

    await activate(banner)
    await expect(root).toHaveAttribute('data-attachment-expanded', 'false')
    await expect(banner).toHaveAttribute('aria-expanded', 'false')
    await expect(panel).toHaveCount(0)
    await expect.poll(() => area(workspace)).toEqual(collapsed)
    await expectDetailLayout()
    await capture(page, profile, '07-restored', title)
    if (profile === 'desktop') {
      await expect(banner).toBeFocused()
      await banner.press('Enter')
    } else {
      await activate(banner)
    }
    await expect(note).toBeVisible()
    await expect(back).toBeDisabled()
    await expect(forward).toBeDisabled()
    await capture(page, profile, '08-reopened', note)
    if (profile === 'mobile') {
      const handle = page.getByRole('separator', { name: 'Resize attachment list height' })
      await handle.scrollIntoViewIfNeeded()
      const grip = await bounds(handle)
      const before = (await bounds(root)).height
      const x = grip.x + grip.width / 2
      const y = grip.y + grip.height / 2
      const touch = await context.newCDPSession(page)
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: y - 80 }]
      })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await touch.detach()
      await expect.poll(async () => (await bounds(root)).height).toBeCloseTo(before - 80, 0)
      await capture(page, profile, '12-list-height', handle)
    }

    await activate(
      page.getByRole('link', { name: /Use Cases/, exact: false }).filter({ hasText: '←' })
    )
    await expect(page).toHaveURL(`${web}${galleryPath}`)
    await expect(card).toBeVisible()
    await capture(page, profile, '09-returned', card)
    expect(network.packages()).toEqual([])

    const attachmentsBeforeDirectVisit = network.assets()
    await page.goto(`${web}${detailPath}`)
    await expect(title).toBeVisible()
    await expect(banner).toHaveAttribute('aria-expanded', 'false')
    expect(network.assets()).toEqual([
      ...attachmentsBeforeDirectVisit,
      `attachment/${fileName.index}`
    ])
    expect(network.packages()).toEqual([])
    expect(await packagesServed(api)).toBe(packageCount)
  })
}

export async function verifyCaseDetailAttachmentRecovery(web: string, api: string) {
  await withOfficialCases(web, api, async (context, profile) => {
    const page = await context.newPage()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const network = observeRainfall(context, api)
    const { root, banner, panel, title, note, file, activate } = attachmentControls(page, profile)
    const workspace = page.locator('[data-case-detail-workspace]')
    const packageCount = await packagesServed(api)
    const detailUrl = `${web}${detailPath}`
    const noteUrl = network.asset(fileName.note)
    const indexUrl = network.asset(fileName.index)
    const status = (route: Route, code: number) =>
      route.fulfill({ status: code, headers: { 'Access-Control-Allow-Origin': web } })
    const retry = page.getByRole('button', { name: /^(?:Retry|Try again)$/i })

    await page.addInitScript((url) => {
      const fetchAsset = window.fetch
      const observeFetch = (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === url) {
          init?.signal?.addEventListener(
            'abort',
            () => performance.mark('attachment-read-aborted'),
            { once: true }
          )
        }
        return fetchAsset(input, init)
      }
      window.fetch = Object.assign(observeFetch, fetchAsset)
    }, noteUrl)
    await page.goto(detailUrl)
    const consent = page.getByRole('button', { name: 'Reject non-essential' })
    if (await consent.isVisible()) await activate(consent)
    await expect(banner).toHaveAttribute('aria-expanded', 'false')
    const release = Promise.withResolvers<void>()
    let responseHeld = false
    await context.route(noteUrl, async (route) => {
      responseHeld = true
      await release.promise
      await route.continue().catch(() => undefined)
    })
    try {
      await activate(banner)
      await expect.poll(() => responseHeld).toBe(true)
      await expect(root).toHaveAttribute('data-attachment-expanded', 'true')
      await expect(workspace).toHaveCSS('transition-duration', '0s')
      expect(
        await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
      ).toBe(true)
      await activate(banner)
      await expect(panel).toHaveCount(0)
      await expect(banner).toHaveAttribute('aria-expanded', 'false')
      await expect
        .poll(() =>
          page.evaluate(() => performance.getEntriesByName('attachment-read-aborted').length)
        )
        .toBe(1)
    } finally {
      release.resolve()
      await context.unroute(noteUrl)
    }
    await expect(note).toHaveCount(0)
    await capture(page, profile, '10-cancelled', title)

    await context.route(indexUrl, (route) => status(route, 503), { times: 1 })
    await expectHiddenAfterResponse(page, indexUrl, 503, banner, () => page.reload())
    await expect(panel).toHaveCount(0)
    await capture(page, profile, '11-index-unavailable', title)
    await page.reload()
    await activate(banner)
    await expect(note).toBeVisible()
    await capture(page, profile, '12-reload-recovered', note)

    const textUrl = network.asset(fileName.text)
    await context.route(textUrl, async (route) => {
      const response = await route.fetch()
      const body = await response.body()
      expect(body.toString()).toBe(observations)
      body[0] = 'X'.charCodeAt(0)
      await route.fulfill({ response, body })
    })
    await activate(file(fileName.text))
    await expect(page.getByRole('alert').filter({ hasText: /verify|check/i })).toBeVisible()
    await expect(panel.getByText(observations, { exact: true })).toHaveCount(0)
    await expect(panel.getByText(/Xtation A:/)).toHaveCount(0)
    expect(
      network.assets().filter((asset) => asset === `attachment/${fileName.text}`)
    ).toHaveLength(2)
    expect(network.packages()).toEqual([])
    const textDownload = panel.getByRole('link', { name: `Download ${fileName.text}` })
    await expect(textDownload).toHaveCount(0)
    await capture(page, profile, '13-integrity-error', panel)
    await context.unroute(textUrl)
    await activate(retry)
    await expect(panel.getByText(observations, { exact: true })).toBeVisible()
    await expect(textDownload).toBeVisible()

    // A newly published file may reuse the selected filename with a different identity.
    await context.route(indexUrl, async (route) => {
      const response = await route.fetch()
      const index = await response.json()
      for (const entry of index.files) {
        if (entry.name === fileName.text) entry.id = 'att_replacement'
      }
      await route.fulfill({ response, json: index })
    })
    await context.route(textUrl, (route) => route.fulfill({ body: `${observations} updated` }), {
      times: 1
    })
    await activate(file(fileName.note))
    await expect(note).toBeVisible()
    await activate(file(fileName.text))
    await expect(panel.getByRole('alert')).toContainText('no longer listed')
    await expect(file(fileName.text)).toHaveAttribute('aria-pressed', 'false')
    await expect(textDownload).toHaveCount(0)
    await expect(panel.getByText(observations, { exact: true })).toHaveCount(0)
    await activate(file(fileName.text))
    await expect(panel.getByText(observations, { exact: true })).toBeVisible()
    await context.unroute(indexUrl)

    // A root file with the former name still belongs in Files when the introduction is absent.
    await context.route(indexUrl, async (route) => {
      const response = await route.fetch()
      const index = await response.json()
      await route.fulfill({
        response,
        json: {
          ...index,
          files: index.files.filter((file: { name: string }) => file.name !== fileName.note)
        }
      })
    })
    const ordinaryMarkdown = page
      .getByRole('heading', { name: 'Files', exact: true })
      .locator('..')
      .getByRole('button', { name: fileName.ordinaryMarkdown, exact: true })
    const supplementalNotes = panel.getByRole('heading', {
      name: 'Supplementary field notes',
      exact: true
    })
    await page.reload()
    await activate(banner)
    await expect(panel.getByText(observations, { exact: true })).toBeVisible()
    await expect(ordinaryMarkdown).toHaveAttribute('aria-pressed', 'false')
    await activate(ordinaryMarkdown)
    await expect(supplementalNotes).toBeVisible()
    await context.unroute(indexUrl)

    await context.route(network.discovery, (route) => status(route, 403), { times: 1 })
    await expectHiddenAfterResponse(page, network.discovery, 403, banner, () => page.reload())
    await capture(page, profile, '14-metadata-unavailable', title)

    // Once the index has been verified, a failed file read can still use the archive.
    await context.route(noteUrl, (route) => status(route, 503), { times: 1 })
    await page.reload()
    await expect(banner).toHaveAttribute('aria-expanded', 'false')
    await activate(banner)
    const checkPackage = panel.getByRole('button', { name: 'Check the full package', exact: true })
    await expect(checkPackage).toBeVisible()
    expect(network.packages()).toEqual([])
    expect(await packagesServed(api)).toBe(packageCount)
    const assetsBeforeFallback = network.assets()
    await activate(checkPackage)
    await expect(note).toBeVisible()
    expect(network.packages()).toEqual([fileName.archive])
    expect(network.assets()).toEqual(assetsBeforeFallback)
    expect(await packagesServed(api)).toBe(packageCount + 1)
    await capture(page, profile, '15-whole-package-fallback', note)
    await activate(ordinaryMarkdown)
    await expect(supplementalNotes).toBeVisible()
    expect(network.assets()).toEqual(assetsBeforeFallback)
    expect(await packagesServed(api)).toBe(packageCount + 1)

    await context.route(network.discovery, (route) => status(route, 503))
    const replayEntry = page.getByRole('button', { name: 'Attachments', exact: true })
    await expectHiddenAfterResponse(page, network.discovery, 503, replayEntry, () =>
      page.goto(`${detailUrl}/replay`)
    )
    await expect(page.locator('.osp-session')).toBeAttached()
    await capture(page, profile, '15-replay-unavailable')
    await context.unroute(network.discovery)

    const legacyPath = `${galleryPath}/legacy`
    const legacyBase = `${api}/use-case-manifest/legacy/`
    const legacyMetadata = `${legacyBase}extracted/manifest.json`
    const legacyDiscovery = page.waitForResponse(legacyMetadata)
    await page.goto(`${web}${legacyPath}`)
    const legacyHeading = page.getByRole('heading', { level: 1, name: legacyTitle, exact: true })
    await expect(legacyHeading).toBeVisible()
    expect((await legacyDiscovery).status()).toBe(200)
    await expectUnavailable(page, banner)
    await expect(
      page.getByRole('link', { name: 'Download research package' }).first()
    ).toHaveAttribute('href', `${legacyBase}legacy.science`)
    await capture(page, profile, '16-legacy', legacyHeading)

    await context.route(legacyMetadata, (route) => status(route, 404))
    await expectHiddenAfterResponse(page, legacyMetadata, 404, banner, () => page.reload())
    await expect(panel).toHaveCount(0)
    await capture(page, profile, '17-legacy-missing-manifest', legacyHeading)

    await context.unroute(legacyMetadata)
    await activate(page.getByRole('link', { name: 'View the research session' }).first())
    await expect(page).toHaveURL(`${web}${legacyPath}/replay`, { timeout: 30000 })
    const composer = page.getByRole('region', { name: 'Import to Open-Science' })
    await expect(composer).toBeVisible()
    await expectUnavailable(page, replayEntry)
    expect(await packagesServed(api)).toBe(packageCount + 1)
    await capture(page, profile, '18-legacy-replay', composer)
  })
}

export async function verifyResizableCasePreview(web: string, api: string) {
  await withOfficialCases(
    web,
    api,
    async (context, profile) => {
      const page = await context.newPage()
      await page.setViewportSize({ width: 1440, height: 650 })
      const network = observeRainfall(context, api)
      // Keep the file verifiable while exercising a note longer than the viewport.
      const paragraphs = Array.from(
        { length: 45 },
        (_, i) => `Observation ${i + 1}. ${observations}`
      ).join('\n\n')
      const longName = 'Repeated rainfall measurements across all stations #1 100%.png'
      const longNote = `# Monitoring stations\n\n${paragraphs}`
      await context.route(network.asset(fileName.index), async (route) => {
        const response = await route.fetch()
        const index = await response.json()
        const note = index.files.find((file: { name: string }) => file.name === fileName.note)
        index.files.find((file: { name: string }) => file.name === fileName.image).name = longName
        note.size = Buffer.byteLength(longNote)
        note.sha256 = Bun.CryptoHasher.hash('sha256', longNote, 'hex')
        await route.fulfill({ response, json: index })
      })
      await context.route(network.asset(fileName.note), (route) =>
        route.fulfill({
          body: longNote,
          contentType: 'text/markdown',
          headers: { 'Access-Control-Allow-Origin': web }
        })
      )
      await page.goto(`${web}${detailPath}`)
      const { banner, panel, note } = attachmentControls(page, profile)
      const consent = page.getByRole('button', { name: 'Reject non-essential' })
      if (await consent.isVisible()) await consent.click()
      await banner.click()
      await expect(note).toBeVisible()
      const handle = page.getByRole('separator', { name: 'Resize attachment preview' })
      const header = await bounds(page.locator('header[data-nav]'))
      const top = header.y + header.height
      const viewportHeight = await page.evaluate(() => window.innerHeight)
      await banner.evaluate(
        (el, top) => window.scrollBy(0, el.getBoundingClientRect().top - top),
        top
      )
      const edgeGap = 8
      const checkDock = async () => {
        await expect
          .poll(async () => Math.abs((await bounds(panel)).y - top - edgeGap))
          .toBeLessThanOrEqual(1)
        const box = await bounds(panel)
        expect(Math.abs(viewportHeight - box.y - box.height - edgeGap)).toBeLessThanOrEqual(1)
      }
      await checkDock()
      const heightHandle = page.getByRole('separator', { name: 'Resize attachment list height' })
      const list = page.getByRole('region', { name: 'Session package attachments' })
      const initial = await bounds(list)
      const preview = await bounds(panel)
      expect(initial.width / (initial.width + preview.width)).toBeCloseTo(0.6, 2)
      await capture(page, profile, '10-docked')
      const longRow = list.getByRole('button', { name: longName, exact: true })
      await expect(longRow).toHaveAttribute('title', longName)
      const ending = longRow.getByText('100%.png', { exact: true })
      await expect(ending).toBeVisible()
      expect(
        await ending.evaluate((element) => {
          const prefix = element.previousElementSibling
          const size = element.closest('button')?.querySelector('small')
          return (
            size &&
            prefix &&
            prefix.clientWidth > 0 &&
            prefix.scrollWidth > prefix.clientWidth &&
            element.scrollWidth <= element.clientWidth &&
            element.getBoundingClientRect().bottom <= size.getBoundingClientRect().top + 1
          )
        })
      ).toBe(true)
      const grip = await bounds(heightHandle)
      const gripX = grip.x + grip.width / 2
      const gripY = grip.y + grip.height / 2
      await page.mouse.move(gripX, gripY)
      await page.mouse.down()
      await page.mouse.move(gripX, gripY - 80, { steps: 8 })
      await page.mouse.up()
      await expect.poll(async () => (await bounds(list)).height).toBeCloseTo(initial.height - 80, 0)
      expect((await bounds(panel)).width).toBeCloseTo(preview.width, 0)
      await heightHandle.press('ArrowDown')
      await expect.poll(async () => (await bounds(list)).height).toBeCloseTo(initial.height - 56, 0)
      await checkDock()
      await capture(page, profile, '12-list-height')
      const leftBox = await bounds(banner)
      await page.mouse.move(leftBox.x + 12, top + 12)
      await page.mouse.wheel(0, 100)
      await expect.poll(async () => (await bounds(banner)).y).toBeLessThan(top - 30)
      await checkDock()
      const panelBox = await bounds(panel)
      const pageY = await page.evaluate(() => window.scrollY)
      const noteY = (await bounds(note)).y
      await page.mouse.move(panelBox.x + 30, top + 200)
      await page.mouse.wheel(0, 210)
      await expect.poll(async () => (await bounds(note)).y).toBeLessThan(noteY - 80)
      expect(await page.evaluate(() => window.scrollY)).toBe(pageY)
      await checkDock()
      const divider = await bounds(handle)
      const x = divider.x + divider.width / 2
      await page.mouse.move(x, top + 150)
      await page.mouse.down()
      await page.mouse.move(x + 90, top + 150, { steps: 12 })
      await page.mouse.up()
      await expect.poll(async () => (await bounds(panel)).width).toBeLessThan(panelBox.width - 65)
      await checkDock()
      await capture(page, profile, '11-resized')
      const resized = (await bounds(panel)).width
      await handle.evaluate((el: HTMLElement) => el.focus({ preventScroll: true }))
      await handle.press('ArrowLeft')
      await expect.poll(async () => (await bounds(panel)).width).toBeGreaterThan(resized + 1)
      await page.setViewportSize({ width: 393, height: 727 })
      await expect(handle).toHaveCount(0)
      await expect(note).toBeVisible()
      expect((await bounds(panel)).y).toBeGreaterThan((await bounds(banner)).y)
      await page.setViewportSize({ width: 1440, height: 650 })
      await expect(handle).toBeVisible()
      await expect(note).toBeVisible()
      await panel.getByRole('button', { name: 'Close attachment preview' }).click()
      await expect(handle).toHaveCount(0)
      await expect(heightHandle).toHaveCount(0)
      await expect(banner).toBeFocused()
    },
    ['desktop']
  )
}

export async function verifyNativeAttachmentJourney(
  web: string,
  api: string,
  surface: 'detail' | 'replay',
  source: 'extracted' | 'archive'
) {
  await withOfficialCases(web, api, async (context, profile) => {
    const page = await context.newPage()
    const detail = surface === 'detail'
    const archive = source === 'archive'
    const slug = 'native-4874'
    const archiveName = `${slug}.science`
    const base = `${api}/use-case-manifest/${slug}/`
    const url = `${web}${galleryPath}/${slug}${detail ? '' : '/replay'}`
    const csv = '测量 #1 50%.csv'
    const activate = (locator: Locator) => (profile === 'mobile' ? locator.tap() : locator.click())
    const requests: string[] = []
    context.on('request', (request) => {
      if (!request.serviceWorker() && request.url().startsWith(base))
        requests.push(request.url().slice(base.length))
    })
    const attachmentRequests = () => requests.filter((path) => path.startsWith('attachment/'))
    const packageCount = await packagesServed(api)
    if (archive) {
      // Exercise manual archive recovery after a verified index and a failed note read.
      const unavailable = detail ? 'attachment/introduction.md' : 'extracted/session.json'
      await context.route(base + unavailable, (route) =>
        route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': web } })
      )
    }
    const [discoveryResponse] = await Promise.all([
      detail ? page.waitForResponse(`${base}extracted/manifest.json`) : undefined,
      page.goto(url, { waitUntil: 'domcontentloaded' })
    ])
    if (discoveryResponse) expect(discoveryResponse.status()).toBe(200)
    const consent = page.getByRole('button', { name: 'Reject non-essential' })
    if (await consent.isVisible()) await activate(consent)

    const banner = page.getByRole('button', {
      name: detail ? 'Session package attachments' : 'Attachments',
      exact: true
    })
    await expect(banner).toBeVisible({ timeout: 15000 })
    expect(attachmentRequests()).toEqual(!detail && archive ? [] : ['attachment/attachment.json'])
    expect(await packagesServed(api)).toBe(packageCount + Number(!detail && archive))
    await activate(banner)
    if (detail && archive) {
      const fallback = page.getByRole('button', { name: 'Check the full package' })
      await expect(fallback).toBeVisible()
      expect(await packagesServed(api)).toBe(packageCount)
      await activate(fallback)
    }

    const note = page.getByRole('heading', { name: 'Native package introduction', exact: true })
    if (!detail)
      await activate(page.getByRole('button', { name: 'Preview introduction.md', exact: true }))
    await expect(note).toBeVisible()
    for (const name of ['Fieldwork / Measurements', 'Laboratory / Measurements']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    }
    for (const [kind, name] of [
      ['Skill', 'native-skill.zip'],
      ['Connector', 'native-connector.json'],
      ['Specialist', 'native-specialist.zip']
    ]) {
      const heading = detail ? `${kind}s` : kind
      const group = page.getByRole('heading', { name: heading, exact: true }).locator('..')
      await expect(group.getByRole('listitem').filter({ hasText: name })).toBeVisible()
    }
    const reference = page.getByRole('listitem').filter({ hasText: 'Native catalog reference' })
    await expect(reference).toContainText('Reference only')
    await expect(reference.locator('a, button')).toHaveCount(0)
    await expect(
      page.getByText('Catalog reference in note (Reference only)', { exact: true })
    ).toBeVisible()
    await expect(page.getByRole('button', { name: /Catalog reference in note/ })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /Catalog reference in note/ })).toHaveCount(0)
    expect(attachmentRequests()).toEqual(
      !detail && archive ? [] : ['attachment/attachment.json', 'attachment/introduction.md']
    )

    for (const name of ['Native connector data', 'Native measurements']) {
      const noteLink = page.getByRole('link', { name, exact: true })
      await expect(noteLink).toHaveAttribute('target', '_blank')
      await expect(noteLink).toHaveAttribute('href', /\/native-4874\/attachment\?file=/)
    }
    if (detail) {
      await activate(page.getByRole('button', { name: 'native-connector.json', exact: true }))
      await expect(
        page.getByText('This file cannot be previewed here. Download it to view it.')
      ).toBeVisible()
    }
    const [saved] = await Promise.all([
      page.waitForEvent('download'),
      activate(
        page.getByRole(!detail && archive ? 'button' : 'link', {
          name: 'Download native-connector.json',
          exact: true
        })
      )
    ])
    expect(saved.suggestedFilename()).toBe('native-connector.json')
    expect(await Bun.file(await saved.path()).json()).toEqual({
      id: 'native-connector',
      description: 'Reference station connector'
    })
    await saved.delete()

    if (detail) await activate(page.getByRole('button', { name: 'Back', exact: true }))
    await activate(page.getByRole('button', { name: detail ? csv : `Preview ${csv}`, exact: true }))
    if (detail) {
      await expect(page.getByRole('row', { name: 'Field-A 42' })).toBeVisible()
    } else {
      const panel = page.getByRole('region', { name: 'Research package attachments' })
      await expect(panel.locator('pre')).toContainText('Field-A,42')
    }

    expect([...new Set(attachmentRequests())]).toEqual(
      archive
        ? detail
          ? ['attachment/attachment.json', 'attachment/introduction.md']
          : []
        : [
            'attachment/attachment.json',
            'attachment/introduction.md',
            'attachment/native-connector.json',
            `attachment/${encodeURIComponent(csv)}`
          ]
    )
    expect(requests.filter((path) => path === archiveName)).toHaveLength(Number(archive))
    expect(await packagesServed(api)).toBe(packageCount + Number(archive))
    await expect(page).toHaveURL(url)
  })
}

export async function verifyEmptyLegacyHtmlAttachments(web: string, api: string) {
  await withOfficialCases(
    web,
    api,
    async (context, profile) => {
      const base = `${api}/use-case-manifest/legacy-html/`
      const path = `${web}${galleryPath}/legacy-html`
      const index = `${base}attachment/attachment.json`
      const archive = `${base}legacy-html.science`
      const archiveRequests: string[] = []
      const noteRequests: string[] = []
      context.on('request', (request) => {
        if (request.url() === archive && !request.serviceWorker()) archiveRequests.push(archive)
        if (request.url() === `${base}attachment/introduction.html`)
          noteRequests.push(request.url())
      })
      const page = await context.newPage()
      const detailEntry = page.getByRole('button', { name: 'Session package attachments' })
      const replayEntry = page.getByRole('button', { name: 'Attachments', exact: true })
      const detailTitle = page.getByRole('heading', { name: 'Legacy HTML attachment', exact: true })
      const replayBody = page.locator('.osp-session')
      for (const replay of [false, true]) {
        // A render may abort discovery after headers. Inspect the completed index read.
        const [request] = await Promise.all([
          page.waitForEvent('requestfinished', {
            predicate: (request) => request.url() === index,
            timeout: 30_000
          }),
          page.goto(replay ? `${path}/replay` : path, { waitUntil: 'domcontentloaded' })
        ])
        const response = await request.response()
        if (!response?.ok()) throw new Error('Legacy attachment index was unavailable.')
        expect((await response.json()).files).toHaveLength(1)
        if (replay) await expect(replayBody).toBeAttached()
        else await expect(detailTitle).toBeVisible()
        await expectUnavailable(page, replay ? replayEntry : detailEntry)
        await expect(page.getByText('This package lists reference-only resources.')).toHaveCount(0)
        await capture(page, profile, `20-legacy-html-cdn-${replay ? 'replay' : 'detail'}`)
      }
      expect(archiveRequests).toEqual([])

      await context.route(`${base}extracted/session.json`, (route) =>
        route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': web } })
      )
      const [fallback] = await Promise.all([
        page.waitForResponse(archive),
        page.goto(`${path}/replay`, { waitUntil: 'domcontentloaded' })
      ])
      expect(fallback.ok()).toBe(true)
      await expect(replayBody).toBeAttached()
      await expect(replayEntry).toHaveCount(0)
      await capture(page, profile, '22-legacy-html-archive-replay')
      expect(archiveRequests).toHaveLength(1)
      expect(noteRequests).toEqual([])
    },
    ['desktop']
  )
}

export async function verifyHtmlAttachmentNote(web: string, api: string) {
  await withOfficialCases(
    web,
    api,
    async (context, profile) => {
      const caseBase = `${api}/use-case-manifest/rainfall/`
      const base = `${caseBase}attachment/`
      const prefixes = ['./', '', 'attachment/', './attachment/']
      const budgetImages = Array.from({ length: 4 }, (_, i) => ({
        id: `att_budget${i}`,
        name: `budget-${i}.png`,
        size: 16 * 1024 ** 2
      }))
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>HTML field notes</title>
      <link rel="stylesheet" href="./styles/main.css">
      <style>
        body { font: 16px system-ui; margin: 24px; background: #f5fafb; color: #16343b }
        h2 { color: #135770 } svg { width: 220px; display: block }
        img { max-width: min(100%, 240px) }
      </style></head><body><main>
      <h2>HTML field notes</h2>
      <button id="units">Millimeters</button>
      <p id="reading">On day 6, the difference in mean height was 1.8 cm.</p>
      <svg viewBox="0 0 220 40" role="img" aria-label="Seedling height chart">
        <polyline points="0,35 50,28 100,20 165,22 220,5" fill="none" stroke="seagreen" />
      </svg>
      <canvas width="220" height="25" aria-label="Canvas rainfall chart"></canvas>
      <details><summary>More data</summary><p>Rain gauge readings</p></details>
      <a href="#measurements">Jump to measurements</a>
      <a id="linked" href="./attachment/station-observations.txt"><img src="./figure.png" srcset="https://example.invalid/alternate-plot.png 2x" alt="Author-linked plot"></a>
      <a href="not-in-package.txt">Missing attachment</a>
      ${Array.from(
        { length: 32 },
        (_, i) =>
          `<img src="${prefixes[i % prefixes.length]}figure.png" alt="Repeated plot ${i + 1}">`
      ).join('')}
      ${prefixes.map((prefix, i) => `<a href="${prefix}.resources/skill/test">Skill ${i + 1}</a>`).join('')}
      <img src="vector.svg" alt="SVG file">
      <img src="./broken-plot.png" alt="Unavailable plot">
      ${budgetImages.map(({ name }, i) => `<img src="${name}" alt="Budget plot ${i}">`).join('')}
      <img src="https://example.invalid/remote.png" alt="Remote plot">
      <iframe src="https://example.invalid/embed"></iframe>
      <h3 id="measurements">Measurements</h3>
      <table><tr><th>Flow</th><td>42</td></tr></table>
      <script>
        const chart = document.querySelector('canvas').getContext('2d');
        chart.fillStyle = '#135770';
        chart.fillRect(0, 0, 180, 20);
        document.querySelector('#units').onclick = () =>
          document.querySelector('#reading').textContent = 'On day 6, the difference in mean height was 18 mm.';
        const isolated = operation => { try { operation(); return false; } catch { return true; } };
        document.body.dataset.isolated = String(isolated(() => parent.document) &&
          isolated(() => localStorage.length) && isolated(() => document.cookie));
        document.body.dataset.popup = String(window.open('https://example.invalid/popup') === null);
        window.top.postMessage({href: './attachment/station-observations.txt'}, '*');
        document.querySelector('#linked').click();
        fetch('https://example.invalid/data').catch(() => {});
      </script></main></body></html>`
      const remoteRequests: string[] = []
      let plotRequests = 0
      let textRequests = 0
      await context.route(`${base}introduction/data/reading.txt`, (route) =>
        route.fulfill({
          body: String(++textRequests),
          headers: { 'Access-Control-Allow-Origin': '*' }
        })
      )
      let svgRequests = 0
      await context.route(`${base}figure.png`, async (route) => {
        plotRequests++
        await route.fulfill({ response: await route.fetch({ url: base + fileName.image }) })
      })
      await context.route(`${base}vector.svg`, (route) => {
        svgRequests++
        return route.abort()
      })
      await context.route(`${caseBase}extracted/manifest.json`, async (route) => {
        const response = await route.fetch()
        const manifest = await response.json()
        manifest.requiredFeatures.push(
          'attachment-resources-v1',
          'attachment-introduction-html-v1',
          'attachment-introduction-directory-v1'
        )
        await route.fulfill({ response, json: manifest })
      })
      const budgetRequests: string[] = []
      await context.route(`${base}budget-*.png`, (route) => {
        budgetRequests.push(new URL(route.request().url()).pathname)
        return route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': web } })
      })
      await context.route('https://example.invalid/**', (route) => {
        remoteRequests.push(route.request().url())
        return route.abort()
      })
      await context.route(`${base}attachment.json`, async (route) => {
        const response = await route.fetch()
        const index = await response.json()
        const note = index.files.find(({ name }: { name: string }) => name === 'introduction.md')
        const plot = index.files.find(({ name }: { name: string }) => name === fileName.image)
        index.introductionFormat = 'html'
        Object.assign(note, {
          name: 'introduction.html',
          originalName: 'introduction.html',
          size: Buffer.byteLength(html),
          sha256: Bun.CryptoHasher.hash('sha256', html, 'hex'),
          mimeType: 'text/html'
        })
        plot.name = 'figure.png'
        index.files.push(
          {
            ...plot,
            id: 'att_vector',
            name: 'vector.svg',
            originalName: 'vector.svg',
            mimeType: 'image/svg+xml'
          },
          {
            ...note,
            id: 'att_skill',
            name: 'test.zip',
            originalName: 'test.zip',
            mimeType: 'application/zip',
            resource: { kind: 'skill', id: 'test', name: 'Packaged test skill' }
          },
          {
            ...plot,
            id: 'att_brokenPlot',
            name: 'broken-plot.png',
            originalName: 'broken-plot.png'
          },
          ...budgetImages.map((file) => ({ ...plot, ...file, originalName: file.name }))
        )
        await route.fulfill({ response, json: index })
      })
      const entryRequests: string[] = []
      context.on('request', (request) => {
        if (request.url().endsWith('/introduction.html')) entryRequests.push(request.url())
      })
      await context.route(`${base}introduction/introduction.html`, (route) =>
        route.fulfill({
          body: html,
          contentType: 'text/html',
          headers: { 'Access-Control-Allow-Origin': web }
        })
      )
      await context.route(`${base}broken-plot.png`, (route) =>
        route.fulfill({
          body: 'Invalid image bytes',
          headers: { 'Access-Control-Allow-Origin': web }
        })
      )
      for (const detail of [true, false]) {
        const page = await context.newPage()
        const url = `${web}${detailPath}${detail ? '' : '/replay'}`
        await page.goto(url, {
          waitUntil: 'domcontentloaded'
        })
        await page
          .getByRole('button', {
            name: detail ? 'Session package attachments' : 'Attachments',
            exact: true
          })
          .click()
        if (!detail) {
          await expect(page.locator('[title="Preview of introduction.html"]')).toHaveCount(0)
          await page.getByRole('button', { name: 'Preview introduction.html' }).click()
        }
        const preview = page.frameLocator('[title="Preview of introduction.html"]')
        const frame = preview.frameLocator('[title="HTML introduction document"]')
        const heading = frame.getByRole('heading', { name: 'HTML field notes' })
        await expect(heading).toBeVisible()
        expect([...new Set(entryRequests)]).toEqual([`${base}introduction/introduction.html`])
        let documentFrame = page.mainFrame()
        for (const candidate of page.frames()) {
          if ((await candidate.getByRole('heading', { name: 'HTML field notes' }).count()) > 0) {
            documentFrame = candidate
            break
          }
        }
        expect(await documentFrame.getByRole('heading', { name: 'HTML field notes' }).count()).toBe(
          1
        )
        const expected = textRequests + 1
        const values = await documentFrame.evaluate(() => {
          const { introduction } = window as unknown as {
            introduction: { getAssetText: (path: string) => Promise<string> }
          }
          return Promise.all(
            Array.from({ length: 17 }, (_, i) =>
              introduction.getAssetText(i % 2 ? './data/reading.txt' : 'data/reading.txt')
            )
          )
        })
        expect(values).toEqual(Array(17).fill(String(expected)))
        expect(textRequests).toBe(expected)
        const cssRules = await documentFrame.evaluate(() =>
          Array.from(document.styleSheets).flatMap((sheet) => {
            try {
              return Array.from(sheet.cssRules, (rule) => rule.cssText)
            } catch {
              return []
            }
          })
        )
        expect(cssRules.join('\n')).toContain('blob:null/')
        expect(cssRules.join('\n')).not.toContain('undefined')
        await expect(heading).toHaveCSS('color', 'rgb(19, 87, 112)')
        await expect(frame.getByRole('img', { name: 'Seedling height chart' })).toBeVisible()
        const pixel = await frame.locator('canvas').evaluate((element) => {
          const context = (element as HTMLCanvasElement).getContext('2d')
          return context && Array.from(context.getImageData(1, 1, 1, 1).data)
        })
        expect(pixel).toEqual([19, 87, 112, 255])
        await frame.getByRole('button', { name: 'Millimeters' }).click()
        await expect(frame.getByText(/18 mm/)).toBeVisible()
        await frame.getByText('More data').click()
        await expect(frame.getByText('Rain gauge readings')).toBeVisible()
        await expect(frame.locator('body')).toHaveAttribute('data-isolated', 'true')
        await expect(frame.locator('body')).toHaveAttribute('data-popup', 'true')
        expect(context.pages()).toHaveLength(1)

        const images = frame.getByAltText(/^Repeated plot/)
        await expect(images).toHaveCount(32)
        await expect
          .poll(() =>
            images.evaluateAll(
              (nodes) =>
                new Set(nodes.map((node) => (node as HTMLImageElement).currentSrc)).size === 1 &&
                nodes.every((node) => (node as HTMLImageElement).naturalWidth > 0)
            )
          )
          .toBe(true)
        await expect(frame.getByAltText('Author-linked plot')).toHaveAttribute(
          'src',
          /^blob:null\//
        )
        expect(await page.evaluate(() => devicePixelRatio)).toBe(2)
        expect(await frame.getByAltText('Author-linked plot').getAttribute('srcset')).toBeNull()
        await expect
          .poll(() =>
            frame
              .getByAltText('Author-linked plot')
              .evaluate((node) => (node as HTMLImageElement).naturalWidth)
          )
          .toBeGreaterThan(0)
        await dismissConsent(page)
        await capture(
          page,
          profile,
          `23-html-interactive-${detail ? 'detail' : 'replay'}`,
          page.locator('[title="Preview of introduction.html"]')
        )
        const openTab = async (locator: Locator, filename: string) => {
          await page.bringToFront()
          const [tab] = await Promise.all([context.waitForEvent('page'), locator.click()])
          await expect(tab.getByRole('heading', { name: filename, exact: true })).toBeVisible({
            timeout: 15_000
          })
          expect(await tab.evaluate(() => window.opener)).toBe(null)
          return tab
        }
        const tab = await openTab(
          frame.getByRole('link', { name: 'Author-linked plot' }),
          'station-observations.txt'
        )
        await tab.reload({ waitUntil: 'domcontentloaded' })
        await expect(tab.getByText(observations)).toBeVisible({ timeout: 15_000 })
        await tab.close()
        const imageTab = await openTab(
          frame.getByAltText('Repeated plot 1', { exact: true }),
          'figure.png'
        )
        await imageTab.close()
        const skill = await openTab(
          frame.getByRole('link', { name: 'Skill 4', exact: true }),
          'test.zip'
        )
        await skill.close()
        await frame.getByRole('link', { name: 'Missing attachment' }).click()
        await expect(
          page.getByRole('alert').filter({ hasText: 'available package attachment' })
        ).toBeVisible()
        await page.getByRole('button', { name: 'Dismiss', exact: true }).click()
        await frame.getByRole('link', { name: 'Jump to measurements' }).click()
        await expect(frame.locator(':target')).toHaveText('Measurements')
        await expect(page).toHaveURL(url)
        await expect(
          page.getByRole('button', { name: /^(Preview )?introduction\.md$/ })
        ).toHaveCount(0)

        await page.close()
      }
      expect(plotRequests).toBe(4)
      expect(svgRequests).toBe(0)
      expect(remoteRequests).toEqual([])
      expect(budgetRequests).toHaveLength(6)
      expect(budgetRequests.some((path) => path.endsWith('budget-3.png'))).toBe(false)
    },
    ['desktop'],
    { deviceScaleFactor: 2 }
  )
}

export async function verifyHtmlConnectorDownloads(
  web: string,
  api: string,
  transport: 'archive' | 'CDN'
) {
  await withOfficialCases(
    web,
    api,
    async (context, profile) => {
      const archive = transport === 'archive'
      const zip = await Bun.file('mocks/fixtures/science-detail-attachments/demo.zip').bytes()
      for (const detail of [true, false]) {
        const slug =
          archive && !detail ? 'interactive-introduction-archive' : 'interactive-introduction'
        const url = `${web}${galleryPath}/${slug}`
        const page = await context.newPage()
        const packageCount = await packagesServed(api)
        if (detail && archive) {
          // A verified index allows the user to recover a failed preview from the full package.
          await context.route(
            `${api}/use-case-manifest/${slug}/attachment/introduction.html`,
            (route) =>
              route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': web } })
          )
        }
        await page.goto(detail ? url : `${url}/replay`, { waitUntil: 'domcontentloaded' })
        await dismissConsent(page)
        await revealHtmlIntroduction(page, detail)
        if (detail && archive) {
          const fallback = page.getByRole('button', { name: 'Check the full package' })
          await expect(fallback).toBeVisible()
          expect(await packagesServed(api)).toBe(packageCount)
          await fallback.click()
        }
        const frame = htmlIntroductionFrame(page)
        await expect(
          frame.getByRole('heading', { name: 'Seedling growth over six days' })
        ).toBeVisible({ timeout: 15_000 })
        expect(await packagesServed(api)).toBe(packageCount + Number(archive))
        await frame.getByRole('button', { name: 'Millimeters' }).click()
        await expect(frame.getByText(/18 mm/)).toBeVisible()
        await expect(frame.getByAltText('Seedling height trend')).toHaveAttribute(
          'src',
          /^blob:null\//
        )
        await capture(
          page,
          profile,
          `24-html-${transport}-${detail ? 'detail' : 'replay'}`,
          page.locator('[title="Preview of introduction.html"]')
        )
        const [tab] = await Promise.all([
          context.waitForEvent('page'),
          frame.getByRole('link', { name: 'Open example_data.csv' }).click()
        ])
        await expect(tab.getByRole('heading', { name: 'example_data.csv' })).toBeVisible({
          timeout: 15_000
        })
        await tab.reload({ waitUntil: 'domcontentloaded' })
        await expect(tab.getByRole('row', { name: '6 5.6' })).toBeVisible({ timeout: 15_000 })
        await tab.close()

        const [connector] = await Promise.all([
          context.waitForEvent('page'),
          frame.getByRole('link', { name: 'Download Connector ZIP' }).click()
        ])
        const heading = connector.getByRole('heading', { name: 'demo.zip' })
        await expect(heading).toBeVisible({ timeout: 15_000 })
        await connector.reload({ waitUntil: 'domcontentloaded' })
        await expect(heading).toBeVisible({ timeout: 15_000 })
        await expect(connector.getByText('This file is available to download.')).toBeVisible()
        const button = connector.getByRole('button', { name: 'Download file' })
        if (!archive) {
          const zipUrl = `${api}/use-case-manifest/${slug}/attachment/demo.zip`
          await context.route(
            zipUrl,
            (route) =>
              route.fulfill({
                body: Buffer.alloc(zip.length),
                headers: { 'Access-Control-Allow-Origin': web }
              }),
            { times: 1 }
          )
          await button.click()
          await expect(
            connector.getByRole('alert').filter({ hasText: 'Could not verify or download' })
          ).toBeVisible()
        }
        const [download] = await Promise.all([connector.waitForEvent('download'), button.click()])
        expect(download.suggestedFilename()).toBe('demo.zip')
        expect(await Bun.file(await download.path()).bytes()).toEqual(zip)
        await download.delete()
        await connector.close()
        await page.close()
      }
    },
    ['desktop']
  )
}

const htmlIntroductionFrame = (page: Page) =>
  page
    .frameLocator('[title="Preview of introduction.html"]')
    .frameLocator('[title="HTML introduction document"]')

async function dismissConsent(page: Page) {
  const consent = page.getByRole('button', { name: 'Reject non-essential' })
  if (await consent.isVisible()) await consent.click()
}

async function revealHtmlIntroduction(page: Page, detail: boolean) {
  await page
    .getByRole('button', {
      name: detail ? 'Session package attachments' : 'Attachments',
      exact: true
    })
    .click({ timeout: 30_000 })
  if (!detail) await page.getByRole('button', { name: 'Preview introduction.html' }).click()
}

export async function verifyHtmlIntroductionLimits(web: string, api: string) {
  await withOfficialCases(
    web,
    api,
    async (context, profile) => {
      const base = `${api}/use-case-manifest/interactive-introduction/attachment/`
      const url = `${web}${galleryPath}/interactive-introduction`
      const MiB = 1024 ** 2
      const max = 8 * MiB
      const sizes = process.env.CASE_ATTACHMENT_HTML_BENCHMARK
        ? [100 * 1024, MiB, 2 * MiB, 5 * MiB, max, max + 1]
        : [max, max + 1]
      const configure = async (size: number, corrupt = false) => {
        const response = await fetch(`${api}/__mock/use-case-manifest`, {
          method: 'PUT',
          body: JSON.stringify({
            mode: 'detail-attachments',
            htmlIntroductionBytes: size,
            corruptHtmlIntroduction: corrupt
          })
        })
        expect(response.ok).toBe(true)
      }
      const measurements = []
      for (const detail of [true, false]) {
        const page = await context.newPage()
        let htmlRequests = 0
        page.on('request', (request) => {
          if (request.url() === `${base}introduction.html` && !request.serviceWorker())
            htmlRequests++
        })
        const cdp = await context.newCDPSession(page)
        const heap = async () => {
          await cdp.send('HeapProfiler.collectGarbage')
          return cdp.send('Runtime.getHeapUsage')
        }
        for (const size of sizes) {
          await configure(size)
          await page.goto(detail ? url : `${url}/replay`, { waitUntil: 'domcontentloaded' })
          await dismissConsent(page)
          const trigger = page.getByRole('button', {
            name: detail ? 'Session package attachments' : 'Attachments',
            exact: true
          })
          await expect(trigger).toBeVisible({ timeout: 30_000 })
          const initial = await heap()
          const count = htmlRequests
          const started = performance.now()
          const close = page.getByRole('button', {
            name: detail ? 'Close attachment preview' : 'Close preview'
          })
          if (size <= max) {
            await revealHtmlIntroduction(page, detail)
            const frame = htmlIntroductionFrame(page)
            await expect(
              frame.getByRole('heading', { name: 'Seedling growth over six days' })
            ).toBeVisible()
            const firstScreenMs = Math.round(performance.now() - started)
            await frame.getByRole('button', { name: 'Millimeters' }).click()
            await expect(frame.getByText(/18 mm/)).toBeVisible()
            expect(htmlRequests - count).toBe(1)
            const open = await heap()
            await close.click()
            await expect(page.locator('[title="Preview of introduction.html"]')).toHaveCount(0)
            expect(page.frames()).toHaveLength(1)
            const closed = await heap()
            measurements.push({
              surface: detail ? 'detail' : 'replay',
              size,
              firstScreenMs,
              baselineKiB: Math.round(initial.usedSize / 1024),
              openedKiB: Math.round(open.usedSize / 1024),
              closedKiB: Math.round(closed.usedSize / 1024),
              framesAfterClose: page.frames().length
            })
          } else {
            await trigger.click()
            const limit = page.getByText(
              'This HTML introduction exceeds the 8 MiB preview limit. Download it to view it.'
            )
            await expect(limit).toBeVisible()
            const fallbackMs = Math.round(performance.now() - started)
            await expect(page.locator('[title="Preview of introduction.html"]')).toHaveCount(0)
            expect(htmlRequests - count).toBe(0)
            const button = page.getByRole('button', { name: 'Download introduction.html' })
            await configure(size, true)
            await button.click()
            await expect(
              page.getByRole('alert').filter({ hasText: 'Could not verify or download' })
            ).toBeVisible()
            await configure(size)
            const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
            const bytes = new Uint8Array(await Bun.file(await download.path()).arrayBuffer())
            const { files } = await (await fetch(`${base}attachment.json`)).json()
            const file = files.find(({ name }: { name: string }) => name === 'introduction.html')
            expect(bytes.length).toBe(size)
            expect(Bun.CryptoHasher.hash('sha256', bytes, 'hex')).toBe(file.sha256)
            await download.delete()
            measurements.push({
              surface: detail ? 'detail' : 'replay',
              size,
              fallbackMs,
              previewRequests: htmlRequests - count - 2,
              verifiedDownloadBytes: bytes.length
            })
            await capture(
              page,
              profile,
              `25-html-over-limit-${detail ? 'detail' : 'replay'}`,
              limit
            )
          }
        }
        await page.close()
      }
      if (process.env.CASE_ATTACHMENT_HTML_BENCHMARK)
        process.stdout.write(`HTML_INTRODUCTION_BENCHMARK ${JSON.stringify(measurements)}\n`)
    },
    ['desktop']
  )
}

export async function verifyCaseDetailAttachmentIdentity(web: string, api: string) {
  await withOfficialCases(
    web,
    api,
    async (context) => {
      const page = await context.newPage()
      const base = `${api}/use-case-manifest/rainfall/`
      const discovery = `${base}extracted/manifest.json`
      const index = `${base}attachment/attachment.json`
      await page.goto(`${web}${detailPath}`)
      const banner = page.getByRole('button', { name: 'Session package attachments', exact: true })
      await banner.click()
      await expect(page.getByRole('heading', { name: 'Monitoring stations' })).toBeVisible()
      await banner.click()
      await context.route(index, (route) =>
        route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': web } })
      )
      await banner.click()
      const panel = page.getByRole('region', { name: 'Attachment preview' })
      const alert = panel.getByRole('alert')
      const retry = panel.getByRole('button', { name: 'Retry', exact: true })
      await expect(alert).toContainText('Could not load the attachment list')
      await context.unroute(index)

      let fetchedReplacement = false
      await context.route(index, async (route) => {
        fetchedReplacement = true
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...(await response.json()), sessionId: 'other' } })
      })
      await context.route(discovery, async (route) => {
        const response = await route.fetch()
        const manifest = await response.json()
        manifest.source.sessionId = 'other'
        await route.fulfill({ response, json: manifest })
      })
      await Promise.all([page.waitForResponse(discovery), retry.click()])
      await expect(alert).toContainText('Could not load the attachment list')
      expect(fetchedReplacement).toBe(false)

      await context.unroute(discovery)
      await context.unroute(index)
      await retry.click()
      await expect(panel.getByRole('heading', { name: 'Monitoring stations' })).toBeVisible()
    },
    ['desktop']
  )
}
