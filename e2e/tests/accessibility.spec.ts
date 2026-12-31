import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, type Page, test } from '@playwright/test';

const WEB = 'http://localhost:3100';
const ADMIN = 'http://localhost:3200';
const AXE = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

interface Violation {
  id: string;
  impact: string;
  nodes: Array<{ html: string; failureSummary: string }>;
}

/** WCAG 2.1 A and AA problems on the page as it stands (NFR-006). */
const problems = async (page: Page, where: string): Promise<string[]> => {
  await page.evaluate(AXE);
  const violations = await page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: {
        run: (
          root: Document,
          options: object,
        ) => Promise<{ violations: Violation[] }>;
      };
    };
    const result = await axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    });
    return result.violations;
  });
  // One line per distinct fault: the page, the rule, what is wrong, where.
  return violations.flatMap(({ id, impact, nodes }) => {
    const faults = new Map(
      nodes.map(({ html, failureSummary }) => [
        failureSummary.split('\n').slice(1).join(' ').trim(),
        html.replace(/ (class|style|id)="[^"]*"/g, '').slice(0, 160),
      ]),
    );
    return [...faults].map(
      ([fault, html]) => `${where} | ${id} (${impact}) | ${fault} | ${html}`,
    );
  });
};

const PAGES = [
  '/',
  '/plant',
  '/plant/new',
  '/checks?view=all',
  '/defects',
  '/documents',
  '/reports',
  '/reports/plant-register',
  '/admin/users',
  '/admin/users/import',
  '/admin/roles',
  '/admin/sites',
  '/admin/plant-types',
  '/admin/templates',
  '/admin/schedules',
  '/admin/notifications',
  '/admin/audit',
  '/admin/notification-history',
  '/admin/organisation',
  '/admin/retention',
  '/admin/cold-storage',
  '/profile',
];

/** Needs the demo data (`npm run seed:demo -w @corecheck/api`). */
test('Accessibility: no WCAG A or AA problems the scanner can find (NFR-006)', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const found: string[] = [];
  for (const url of [`${WEB}/login`, `${ADMIN}/login`]) {
    await page.goto(url);
    await expect(page.getByRole('button').first()).toBeVisible();
    found.push(...(await problems(page, url)));
  }
  await page.goto(`${WEB}/login`);
  await page
    .getByLabel('Username')
    .fill(process.env.E2E_USERNAME ?? 'alexadmin43');
  await page.getByLabel('PIN digit 1 of 6', { exact: true }).click();
  await page.keyboard.type(process.env.E2E_PIN ?? '135792');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  const scan = async (path: string) => {
    await expect(page.locator('main h1, main h2').first()).toBeVisible();
    await expect(page.locator('.mantine-Loader-root')).toHaveCount(0);
    // Lists fade in; a half-faded word fails the contrast rule.
    await page.waitForTimeout(500);
    found.push(...(await problems(page, path)));
  };
  for (const path of PAGES) {
    await page.goto(WEB + path);
    await scan(path);
  }
  // One record of each kind.
  for (const list of ['/plant', '/checks?view=all', '/defects']) {
    await page.goto(WEB + list);
    await page.locator('main tbody tr td').first().click();
    await page.waitForURL(/\/[0-9a-f-]{36}/);
    await scan(`one of ${list}`);
  }
  expect([...new Set(found)]).toEqual([]);
});
