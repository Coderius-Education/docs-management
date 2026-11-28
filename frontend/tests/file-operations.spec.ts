import { expect, test, type Page } from '@playwright/test';
import { mockConcepts } from './studio-mock';

async function mockSite(page: Page) {
  const calls: { path: string; body: Record<string, any> }[] = [];
  const tree = [
    { path: '01-basis', type: 'tree', sha: 't' },
    { path: '01-basis/01-lijsten.mdx', type: 'blob', sha: 'a' },
    { path: '01-basis/02-lussen.md', type: 'blob', sha: 'b' },
    { path: '01-extra', type: 'tree', sha: 't3' },
    { path: '02-verder', type: 'tree', sha: 't2' },
    { path: '02-verder/klaar.md', type: 'blob', sha: 'c' },
  ];
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      let data: unknown = [];
      if (url.pathname === '/api/auth/me') data = { login: 'teacher', csrf_token: 'test' };
      if (url.pathname === '/api/sites') data = [{ slug: 'python', display_name: 'Python' }];
      if (url.pathname.endsWith('/tree'))
        data = url.searchParams.get('scope') === 'metadata' ? [] : tree;
      if (url.pathname.endsWith('/inbound-links'))
        data =
          url.searchParams.get('path') === '01-basis/02-lussen.md'
            ? {
                checked: true,
                stale: false,
                links: [
                  { site: 'python', label: 'Python', path: '/docs/basis/lijsten', title: 'Lijsten', inside: false },
                  { site: 'web', label: 'Web', path: '/docs/js', title: 'JavaScript', inside: false },
                ],
              }
            : url.searchParams.get('kind') === 'folder'
              ? {
                  checked: true,
                  stale: false,
                  links: [{ site: 'python', label: 'Python', path: '/docs/basis/lijsten', title: 'Lijsten', inside: true }],
                }
              : { checked: false, reason: 'niet_gepubliceerd', links: [] };
      if (url.pathname.endsWith('/page'))
        data = { path: url.searchParams.get('path'), ref: 'x', sha: 's', content: '# Les\n', frontmatter: '' };
      if (route.request().method() === 'POST' && url.pathname.startsWith('/api/sites/python/')) {
        calls.push({ path: url.pathname, body: route.request().postDataJSON() });
        data = { commit_sha: 'commit' };
      }
      await route.fulfill({ json: data });
    },
  );
  const concepts = await mockConcepts(page, [
    { number: 7, title: 'Opruimen', branch: 'concept/python-opruimen', site: 'python' },
  ]);
  return { calls, created: concepts.created };
}

test('a lesson is deleted in a concept after confirming', async ({ page }) => {
  const { calls, created } = await mockSite(page);
  await page.goto('/sites/python?ref=main&path=01-basis/02-lussen.md');
  await page.getByRole('button', { name: 'Acties Lussen' }).click();
  await page.getByRole('menuitem', { name: 'Verwijderen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Les verwijderen' });
  await expect(dialog).toContainText('De les ‘Lussen’ wordt verwijderd.');
  await expect(dialog).toContainText("2 pagina's linken hiernaartoe");
  await expect(dialog).toContainText('JavaScript (Web)');
  expect(calls).toEqual([]);
  await dialog.getByLabel('Waar gaat dit over?').fill('Lussen eruit');
  await dialog.getByRole('button', { name: 'Verwijderen in concept' }).click();
  await expect(page.getByText('het voorbeeld wordt gebouwd')).toBeVisible();
  expect(created).toEqual([{ site: 'python', title: 'Lussen eruit' }]);
  expect(calls).toEqual([
    {
      path: '/api/sites/python/page/delete',
      body: {
        path: '01-basis/02-lussen.md',
        scope: 'docs',
        branch: 'concept/python-1',
        message: 'Les verwijderen: 01-basis/02-lussen.md',
      },
    },
  ]);
  await page.getByRole('button', { name: 'Sluiten' }).click();
  await expect(page).toHaveURL(/ref=concept%2Fpython-1/);
  await expect(page).not.toHaveURL(/path=/);
});

test('a lesson is renamed and moved, keeping its number', async ({ page }) => {
  const { calls } = await mockSite(page);
  await page.goto('/sites/python?ref=concept/python-opruimen');
  await page.getByRole('button', { name: 'Acties Lijsten' }).click();
  await page.getByRole('menuitem', { name: 'Hernoemen of verplaatsen' }).click();
  const form = page.getByRole('dialog', { name: 'Les hernoemen of verplaatsen' });
  await form.getByLabel('Naam').fill('Klaar');
  await form.getByRole('textbox', { name: 'Map' }).click();
  await page.getByRole('option', { name: 'Verder' }).click();
  await expect(form).toContainText('Nieuwe plek: 02-verder/01-klaar.mdx');
  await expect(form).toContainText('niet gevonden op de gepubliceerde site');
  await form.getByRole('button', { name: 'Verder' }).click();
  await page.getByRole('button', { name: 'Verplaatsen in concept' }).click();
  await expect(page.getByText('het voorbeeld wordt gebouwd')).toBeVisible();
  expect(calls[0]).toMatchObject({
    path: '/api/sites/python/page/rename',
    body: {
      old_path: '01-basis/01-lijsten.mdx',
      new_path: '02-verder/01-klaar.mdx',
      branch: 'concept/python-opruimen',
    },
  });
  await page.getByRole('button', { name: 'Sluiten' }).click();
  await expect(page).toHaveURL(/path=02-verder%2F01-klaar.mdx/);
});

test('a folder is renamed under a new menu label, never into itself', async ({ page }) => {
  const { calls } = await mockSite(page);
  await page.goto('/sites/python?ref=concept/python-opruimen');
  await page.getByRole('button', { name: 'Acties Basis' }).click();
  await page.getByRole('menuitem', { name: 'Hernoemen of verplaatsen' }).click();
  const form = page.getByRole('dialog', { name: 'Map hernoemen of verplaatsen' });
  await form.getByLabel('Naam').fill('Lijsten');
  await form.getByRole('textbox', { name: 'Bovenliggende map' }).click();
  await expect(page.getByRole('option', { name: 'Basis', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(form).toContainText('Nieuwe plek: 01-lijsten');
  await form.getByRole('button', { name: 'Verder' }).click();
  await page.getByRole('button', { name: 'Verplaatsen in concept' }).click();
  await expect(page.getByText('het voorbeeld wordt gebouwd')).toBeVisible();
  expect(calls[0]).toMatchObject({
    path: '/api/sites/python/folder/rename',
    body: { old_path: '01-basis', new_path: '01-lijsten', label: 'Lijsten' },
  });
});

test('a folder name that is already taken cannot be chosen', async ({ page }) => {
  const { calls } = await mockSite(page);
  await page.goto('/sites/python?ref=concept/python-opruimen');
  await page.getByRole('button', { name: 'Acties Basis' }).click();
  await page.getByRole('menuitem', { name: 'Hernoemen of verplaatsen' }).click();
  const form = page.getByRole('dialog', { name: 'Map hernoemen of verplaatsen' });
  await form.getByLabel('Naam').fill('Extra');
  await expect(form).toContainText('bestaat al');
  await expect(form.getByRole('button', { name: 'Verder' })).toBeDisabled();
  expect(calls).toEqual([]);
});

test('deleting a folder says how many lessons go with it', async ({ page }) => {
  const { calls } = await mockSite(page);
  await page.goto('/sites/python?ref=concept/python-opruimen&folder=01-basis');
  await page.getByRole('button', { name: 'Acties Basis' }).click();
  await page.getByRole('menuitem', { name: 'Verwijderen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Map verwijderen' });
  await expect(dialog).toContainText('met alles erin (2 lessen)');
  // Een link binnen de map die verdwijnt, gaat mee en telt niet.
  await expect(dialog).toContainText('Geen gepubliceerde pagina linkt hiernaartoe.');
  await dialog.getByRole('button', { name: 'Verwijderen in concept' }).click();
  await expect(page.getByText('het voorbeeld wordt gebouwd')).toBeVisible();
  expect(calls[0]).toMatchObject({
    path: '/api/sites/python/folder/delete',
    body: { path: '01-basis', branch: 'concept/python-opruimen' },
  });
});
