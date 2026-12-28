import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockConcepts } from './studio-mock';

async function open(page: Page, content: string): Promise<Locator> {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => {
      const { pathname } = new URL(route.request().url());
      let json: unknown = [];
      if (pathname === '/api/auth/me') json = { login: 'teacher', name: 'Docent', csrf_token: 'test' };
      if (pathname === '/api/sites')
        json = [{ slug: 'python', display_name: 'Python', domain: 'python.coderius.nl' }];
      if (pathname.endsWith('/page')) json = { path: 'les.mdx', ref: 'lesson', content, sha: 'sha-1' };
      return route.fulfill({ json });
    },
  );
  await mockConcepts(page, [{ number: 7, title: 'Les verbeteren', branch: 'lesson', site: 'python' }]);
  await page.goto('/sites/python/edit?path=les.mdx&ref=lesson');
  const text = page.locator('.milkdown .ProseMirror').first();
  await expect(text).toBeVisible({ timeout: 20_000 });
  return text;
}

async function source(page: Page) {
  await page.getByText('Broncode', { exact: true }).click();
  const lines = page.locator('.cm-content').first();
  await expect(lines).toBeVisible();
  return (await lines.locator('.cm-line').allTextContents()).join('\n').trim();
}

const hasFocus = (text: Locator) => text.evaluate((el) => el.contains(document.activeElement));

test.describe('Enter and typing make paragraphs', () => {
  test('after a paragraph', async ({ page }) => {
    const text = await open(page, 'Een.\n');
    await text.getByText('Een.').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Twee');
    await expect(text.locator('p', { hasText: 'Twee' })).toBeVisible();
    await expect(text.locator('h1')).toHaveCount(0);
    expect(await source(page)).toBe('Een.\n\nTwee');
  });

  test('after a heading', async ({ page }) => {
    const text = await open(page, '## Kop\n');
    await text.getByText('Kop').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Tekst');
    expect(await source(page)).toBe('## Kop\n\nTekst');
  });

  test('in and after a list', async ({ page }) => {
    const text = await open(page, '- een\n');
    await text.getByText('een').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('twee');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Na de lijst');
    expect(await source(page)).toMatch(/^[-*] een\n+[-*] twee\n\nNa de lijst$/);
  });

  test('on an empty page', async ({ page }) => {
    const text = await open(page, '');
    await text.click();
    await page.keyboard.type('Eerste zin');
    expect(await source(page)).toBe('Eerste zin');
  });

  test('after deleting everything', async ({ page }) => {
    const text = await open(page, '# Oud\n\nWeg ermee.\n');
    await text.getByText('Weg ermee.').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('Nieuwe zin');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Nog een');
    expect(await source(page)).toBe('Nieuwe zin\n\nNog een');
  });

  test('empty paragraphs are not saved as HTML', async ({ page }) => {
    const text = await open(page, 'Een.\n');
    await text.getByText('Een.').click();
    await page.keyboard.press('End');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
    await page.keyboard.type('Twee');
    const saved = await source(page);
    expect(saved).not.toContain('<br');
    expect(saved).toMatch(/^Een\.\n+Twee$/);
  });
});

test.describe('Tab', () => {
  for (const key of ['Tab', 'Shift+Tab'])
    test(`${key} leaves normal text without changing it`, async ({ page }) => {
      const text = await open(page, 'Een.\n');
      await text.getByText('Een.').click();
      await page.keyboard.press(key);
      expect(await hasFocus(text)).toBe(false);
      expect(await source(page)).toBe('Een.');
    });

  test('indents in a list, and Escape then Tab leaves', async ({ page }) => {
    const text = await open(page, '- een\n- twee\n');
    await text.getByText('twee').click();
    await page.keyboard.press('Tab');
    await expect(text.locator('li li')).toHaveText('twee');
    await page.keyboard.press('Shift+Tab');
    await expect(text.locator('li li')).toHaveCount(0);
    expect(await hasFocus(text)).toBe(true);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    expect(await hasFocus(text)).toBe(false);
    expect(await source(page)).toMatch(/^[-*] een\n+[-*] twee$/);
  });

  test('walks through table cells, and Escape then Tab or Shift+Tab leaves', async ({ page }) => {
    const text = await open(page, '| a | b |\n| --- | --- |\n| c | d |\n');
    await text.getByText('c', { exact: true }).click();
    await page.keyboard.press('Tab');
    await page.keyboard.type('nieuw');
    await expect(text.locator('td').nth(1)).toHaveText('nieuw');
    for (const key of ['Tab', 'Shift+Tab']) {
      await text.getByText('c', { exact: true }).click();
      await page.keyboard.press('Escape');
      await page.keyboard.press(key);
      expect(await hasFocus(text)).toBe(false);
    }
    // Typing after Escape takes Tab back into use.
    await text.getByText('c', { exact: true }).click();
    await page.keyboard.press('Escape');
    await page.keyboard.type('c');
    await page.keyboard.press('Tab');
    expect(await hasFocus(text)).toBe(true);
  });

  test('indents in code, and Escape then Tab leaves the code', async ({ page }) => {
    const text = await open(page, '- een\n\n  ```text\n  regel\n  ```\n');
    const code = text.locator('.cm-content');
    await code.getByText('regel').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Tab');
    await expect(code.locator('.cm-line').first()).toHaveText(/^\s+regel$/);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    expect(await hasFocus(code)).toBe(false);
  });

  test('Escape in the text keeps full screen, outside it closes full screen', async ({ page }) => {
    const text = await open(page, '- een\n- twee\n');
    await page.getByRole('button', { name: 'Meer acties' }).click();
    await page.getByRole('menuitem', { name: 'Volledig scherm' }).click();
    const leave = page.getByRole('button', { name: /sluiten|verlaten/i }).first();
    await expect(leave).toBeVisible();
    await text.getByText('twee').click();
    await page.keyboard.press('Escape');
    await expect(leave).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    expect(await hasFocus(text)).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Volledig scherm sluiten' })).toHaveCount(0);
  });
});
