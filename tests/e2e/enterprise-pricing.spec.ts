import { expect, type Page, test } from '@playwright/test'

async function visit(page: Page, path: string) {
  await page.goto(path)
  await page.getByRole('button', { name: 'Reject non-essential', exact: true }).click()
}

async function navigation(page: Page, mobile: boolean) {
  const header = page.locator('header[data-nav]')
  if (mobile) {
    await header.getByRole('button', { name: 'Open menu' }).click()
    return header.getByRole('dialog', { name: 'Mobile navigation' })
  }
  return header.locator('nav')
}

test('the common navigation links to both canonical pages and marks the active one', async ({
  page,
  isMobile
}) => {
  if (!isMobile) await page.setViewportSize({ width: 1024, height: 768 })
  await visit(page, '/guides/what-is-a-skill')
  let menu = await navigation(page, isMobile)
  for (const route of ['enterprise', 'pricing']) {
    await menu.locator(`a[href="/${route}"]`).click()
    await expect(page).toHaveURL(new RegExp(`/${route}$`))
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `https://aipoch.com/${route}`
    )
    await expect(page.locator('header[data-nav]')).toHaveAttribute('data-nav-menu', 'closed')
    await expect(page.locator('main h1')).toContainText(
      route === 'enterprise' ? 'Open-Science Team' : 'Plans and pricing'
    )
    menu = await navigation(page, isMobile)
    await expect(menu.locator('a[aria-current="page"]')).toHaveAttribute('href', `/${route}`)
  }
})

test('anchors, feature filtering and exclusive FAQs work after client navigation', async ({
  page
}) => {
  await visit(page, '/enterprise')
  await page.getByRole('link', { name: 'Explore Team' }).click()
  await expect(page.locator('#workspace h2')).toBeInViewport()
  await page.getByRole('link', { name: 'Compare plans' }).click()
  await expect(page).toHaveURL(/\/pricing#compare$/)
  await expect(page.locator('#compare-title')).toBeInViewport()
  const filter = page.getByRole('button', { name: 'Show differences only' })
  const rows = page.locator('#compare tbody tr')
  await expect(rows).toHaveCount(10)
  await filter.click()
  await expect(filter).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toHaveCount(6)
  await expect(page.getByRole('table', { name: 'Your research workspace' })).toHaveCount(0)
  await filter.click()
  await expect(rows).toHaveCount(10)
  const faq = page.locator('main details')
  await expect(faq).toHaveCount(6)
  await faq.first().locator('summary').click()
  await expect(faq.first().locator('p')).toBeVisible()
  await faq.nth(1).locator('summary').click()
  await expect(faq.first().locator('p')).toBeHidden()
  await expect(faq.nth(1).locator('p')).toBeVisible()
  await page.getByRole('link', { name: 'Explore the current Team capabilities' }).click()
  await expect(page).toHaveURL(/\/enterprise#workspace$/)
  await expect(page.locator('#workspace h2')).toBeInViewport()
})

for (const route of ['enterprise', 'pricing']) {
  test(`${route} validates, previews and submits only after confirmation`, async ({ page }) => {
    await visit(page, `/${route}`)
    const opener = page.getByRole('button', { name: 'Book a demo' }).first()
    await opener.click()
    const dialog = page.getByRole('dialog', { name: 'Let’s meet your team.' })
    const submit = dialog.getByRole('button', { name: 'Preview demo request' })
    await submit.click()
    await expect(dialog.getByLabel('First name')).toBeFocused()
    const sent: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' || request.url().includes('preview-user'))
        sent.push(request.url())
    })
    await dialog.getByLabel('First name').fill('Ada')
    await dialog.getByLabel('Last name').fill('Test')
    await dialog.getByLabel('Work email').fill('preview-user@example.test')
    await dialog.getByLabel('Organization').fill('Example lab')
    await dialog.getByLabel('Team size').selectOption({ label: '2–10 researchers' })
    await submit.click()
    const preview = page.getByRole('dialog', { name: 'Your demo request preview.' })
    await expect(preview).toContainText('Nothing has been sent')
    await expect(preview).toContainText('preview-user@example.test')
    await preview.getByRole('button', { name: 'Edit request' }).click()
    await expect(dialog.getByLabel('First name')).toHaveValue('Ada')
    await dialog.getByLabel('Your role').fill(' Research lead ')
    await submit.click()
    expect(sent).toEqual([])

    const requests: unknown[] = []
    await page.route('**/api/v1/team-bookings', async (intercept) => {
      requests.push(intercept.request().postDataJSON())
      if (requests.length === 1) {
        if (route === 'enterprise') return intercept.abort()
        return intercept.fulfill({
          status: 422,
          json: { code: 422, data: { errors: [{ loc: ['body', 'work_email'] }] } }
        })
      }
      await intercept.fulfill({
        status: 201,
        json: { code: 20000, msg: 'Success', data: { message: 'Demo request received.' } }
      })
    })
    const confirm = preview.getByRole('button', { name: 'Submit demo request' })
    await confirm.click()
    await expect(preview.getByRole('alert')).toContainText(
      route === 'enterprise' ? 'couldn’t confirm' : 'check your work email'
    )
    await preview.getByRole('button', { name: 'Edit request' }).click()
    await expect(dialog.getByLabel('Your role')).toHaveValue(' Research lead ')
    await dialog.getByLabel('Work email').fill('ada@example.org')
    await submit.click()
    await confirm.click()
    const success = page.getByRole('dialog', { name: 'Demo request received.' })
    await expect(success).toBeVisible()
    expect(requests).toHaveLength(2)
    expect(requests[1]).toEqual({
      first_name: 'Ada',
      last_name: 'Test',
      work_email: 'ada@example.org',
      organization: 'Example lab',
      role: 'Research lead',
      team_size: '2–10',
      explore: null
    })
    await page.keyboard.press('Escape')
    await expect(success).toBeHidden()
    await expect(opener).toBeFocused()
    await opener.click()
    await expect(dialog.getByLabel('First name')).toHaveValue('')
  })
}

test('the narrow layout keeps the artwork, plan lists and links inside the viewport', async ({
  page
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 320, height: 780 })
  await visit(page, '/enterprise')
  await expect(page.getByRole('img', { name: /assigning a member seat/ })).toContainText(
    '4 of 12 seats assigned'
  )
  await expect(page.locator('main')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.goto('/pricing')
  await expect(page.locator('main a[href="/open-science/download"]')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 780 })
    for (const plan of await page.locator('main article').all()) {
      const heading = await plan.locator('h3').boundingBox()
      const features = await plan.locator('ul').boundingBox()
      expect(features?.y).toBeGreaterThan((heading?.y ?? 0) + (heading?.height ?? 0))
    }
  }
})

test('model logos can be paused and only one copy is announced', async ({ page }) => {
  await visit(page, '/pricing')
  const labels = page.getByRole('list', { name: 'Model providers' })
  await expect(labels.getByRole('img')).toHaveCount(9)
  const pause = page.getByRole('button', { name: 'Pause model logos' })
  await pause.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Resume model logos' })).toBeVisible()
  await expect
    .poll(() => labels.evaluate((list) => list.parentElement?.getAnimations()[0]?.playState))
    .toBe('paused')
  await page.keyboard.press('Enter')
  await expect
    .poll(() => labels.evaluate((list) => list.parentElement?.getAnimations()[0]?.playState))
    .toBe('running')
})
