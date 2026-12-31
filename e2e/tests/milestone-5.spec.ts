import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';

const WEB = 'http://localhost:3100';

const signIn = async (
  page: Page,
  username = process.env.E2E_USERNAME ?? 'alexadmin43',
  pin = process.env.E2E_PIN ?? '135792',
) => {
  await page.goto(`${WEB}/login`);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('PIN digit 1 of 6', { exact: true }).click();
  await page.keyboard.type(pin);
  await page.getByRole('button', { name: 'Sign in' }).click();
};

const shown = async (page: Page): Promise<number> => {
  const summary = page.getByText(/^Showing [\d,]+ to [\d,]+ of [\d,]+/);
  // An empty list says so in a heading of its own.
  const empty = page.getByRole('heading', { level: 4, name: /^(No|Nothing)/ });
  await expect(summary.or(empty).first()).toBeVisible();
  if (!(await summary.count())) return 0;
  return Number(
    /of ([\d,]+)/.exec(await summary.innerText())![1]!.replaceAll(',', ''),
  );
};

/** Needs the demo data (`npm run seed:demo -w @corecheck/api`). */
test('Milestone 5: every dashboard figure opens a list of that many records, with its filter shown and removable (DSH-011, DSH-012)', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page);
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.getByText('Due checks')).toBeVisible();
  const figures = await page.locator('main a[href*="?"]').evaluateAll((links) =>
    links.map((link) => ({
      href: link.getAttribute('href')!,
      text: (link as HTMLElement).innerText,
    })),
  );
  const cards = figures
    .map(({ href, text }) => ({
      href,
      text,
      value: /^\d[\d,]*$/.exec(text.trim().split('\n').at(-1)!)?.[0],
    }))
    .filter(
      ({ href, value }) =>
        value && /^\/(plant|checks|defects|documents)\?/.test(href),
    );
  expect(cards.length).toBeGreaterThan(12);
  for (const card of cards) {
    await page.goto(WEB + card.href);
    await expect
      .poll(() => shown(page), { message: `${card.text} ${card.href}` })
      .toBe(Number(card.value!.replaceAll(',', '')));
    // Something on the page says which filter is on.
    const filters = page.locator(
      'main button[aria-label^="Clear"], main [role=tab][aria-selected=true], main [aria-pressed=true], main input[role=combobox]:not([value=""]), main input[type=radio]:checked',
    );
    expect(await filters.count(), `${card.text} filter`).toBeGreaterThan(0);
  }
});

test('Milestone 5: filter a report, open a record from it, and export it (RPT-003 to RPT-006)', async ({
  page,
}) => {
  await signIn(page);
  await page.waitForURL((url) => url.pathname === '/');
  await page.goto(`${WEB}/reports`);
  await page
    .getByRole('link', { name: /Plant Register/ })
    .first()
    .click();
  await page.waitForURL(/\/reports\/plant-register/);
  const total = await shown(page);
  expect(total).toBeGreaterThan(0);
  await page.getByRole('button', { name: /Export/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'CSV' }).click(),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain('Plant Register');
  expect(csv.match(/PLT-\d{6}/g)!.length).toBe(total);
  await page.locator('main tbody').getByRole('button').first().click();
  await page.waitForURL(/\/plant\/[0-9a-f-]{36}/);
});

test('Milestone 5: import users, see their PINs once, and sign one in (IUS-001, IUS-002)', async ({
  page,
  browser,
}) => {
  const last = `Import${Date.now()}`;
  await signIn(page);
  await page.waitForURL((url) => url.pathname === '/');
  await page.goto(`${WEB}/admin/users/import`);
  await page.locator('input[type=file]').setInputFiles({
    name: 'users.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      `First Name,Last Name,Role,Assigned Sites\nEve,${last},Operative,\nBad,${last},Pilot,\n`,
    ),
  });
  await page.getByRole('button', { name: 'Upload and check' }).click();
  await page.waitForURL(/\/admin\/users\/import\/[0-9a-f-]{36}$/);
  await page.getByRole('button', { name: 'Import 1 ready user' }).click();
  await expect(page.getByText(/only once/i).first()).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('button', { name: /Download/ })
      .first()
      .click(),
  ]);
  const text = await readFile(await download.path(), 'utf8');
  const username = /eveimport\d+/.exec(text)![0];
  const pin = /(?<!\d)\d{6}(?!\d)/.exec(
    text.slice(text.indexOf(username) + username.length),
  )![0];
  const theirs = await browser.newPage();
  await signIn(theirs, username, pin);
  await expect(
    theirs.getByRole('heading', { name: 'Choose your PIN' }),
  ).toBeVisible();
});

test('Milestone 5: change the retention period and see it in the audit history (AUD-005)', async ({
  page,
}) => {
  await signIn(page);
  await page.waitForURL((url) => url.pathname === '/');
  await page.goto(`${WEB}/admin/retention`);
  const years = page.getByLabel(/Keep finished records/);
  const before = Number(await years.inputValue());
  const next = before === 10 ? 9 : before + 1;
  await years.fill(String(next));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Data retention saved')).toBeVisible();
  await page.goto(`${WEB}/admin/audit`);
  await expect(
    page
      .getByText(`Changed data retention from ${before} to ${next} years`)
      .first(),
  ).toBeVisible();
  await page.goto(`${WEB}/admin/retention`);
  await years.fill(String(before));
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Shorten' }).click();
  await expect(page.getByText('Data retention saved')).toBeVisible();
  await page.goto(`${WEB}/admin/cold-storage`);
  await expect(
    page.getByRole('heading', { name: 'Cold storage' }),
  ).toBeVisible();
});
