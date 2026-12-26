import { expect, test, type Page } from '@playwright/test';

const SITES = [
  { slug: 'python', display_name: 'Python', subject: 'informatica' },
  { slug: 'webdev', display_name: 'Webdevelopment', subject: 'informatica' },
  { slug: 'onderzoek', display_name: 'Onderzoek', subject: 'wo' },
  { slug: 'home', display_name: 'Coderius College', subject: null },
].map((site) => {
  const domain = site.subject ? `${site.subject}.coderius.nl` : 'coderius.nl';
  return { ...site, domain, path: site.slug, url: `https://${domain}/${site.slug}/` };
});

const SUBJECTS = [
  { slug: 'informatica', display_name: 'Informatica', domain: 'informatica.coderius.nl' },
  { slug: 'wo', display_name: 'Wetenschapsoriëntatie', domain: 'wo.coderius.nl' },
];

async function mockApi(page: Page) {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      let json: unknown = [];
      if (path === '/api/auth/me') json = { login: 'teacher', csrf_token: 'token' };
      if (path === '/api/sites') json = SITES;
      if (path === '/api/subjects') json = SUBJECTS;
      await route.fulfill({ json });
    },
  );
}

const main = (page: Page) => page.getByRole('main');
const navbar = (page: Page) => page.getByRole('navigation', { name: 'Hoofdmenu' });
const vakToggle = (page: Page, name: string) =>
  main(page).getByRole('button', { name: new RegExp(`^${name}`) });

test('a closed Vak on the dashboard stays closed after reloading', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  const card = main(page).getByRole('link', { name: 'Python', exact: true });
  await expect(card).toBeVisible();

  await vakToggle(page, 'Informatica').click();
  await expect(vakToggle(page, 'Informatica')).toHaveAttribute('aria-expanded', 'false');
  await expect(card).toBeHidden();

  await page.reload();
  await expect(vakToggle(page, 'Informatica')).toHaveAttribute('aria-expanded', 'false');
  await expect(card).toBeHidden();
  await expect(main(page).getByRole('link', { name: 'Onderzoek', exact: true })).toBeVisible();
});

test('searching opens matching Vakken and clearing restores the saved state', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await main(page).getByRole('button', { name: 'Alles sluiten' }).click();
  await expect(main(page).getByRole('link', { name: 'Python', exact: true })).toBeHidden();

  const search = main(page).getByRole('textbox', { name: 'Zoek een site' });
  await search.fill('pyth');
  await expect(main(page).getByRole('link', { name: 'Python', exact: true })).toBeVisible();
  await expect(main(page).getByRole('link', { name: 'Webdevelopment', exact: true })).toHaveCount(0);
  await expect(main(page).getByRole('region', { name: 'Wetenschapsoriëntatie' })).toHaveCount(0);

  await search.fill('java');
  await expect(main(page).getByText('Geen sites gevonden voor “java”.')).toBeVisible();

  await main(page).getByRole('button', { name: 'Zoekopdracht wissen' }).click();
  await expect(vakToggle(page, 'Informatica')).toHaveAttribute('aria-expanded', 'false');
  await expect(vakToggle(page, 'Wetenschapsoriëntatie')).toHaveAttribute('aria-expanded', 'false');
});

test('sidebar folders remember their own state, separate from the dashboard', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  const wo = navbar(page).getByRole('button', { name: 'Wetenschapsoriëntatie' });
  const informatica = navbar(page).getByRole('button', { name: 'Informatica' });
  // Without a current course every Vak is closed, so the menu stays short.
  await expect(wo).toHaveAttribute('aria-expanded', 'false');
  await expect(informatica).toHaveAttribute('aria-expanded', 'false');

  await wo.click();
  await expect(wo).toHaveAttribute('aria-expanded', 'true');

  await page.reload();
  await expect(wo).toHaveAttribute('aria-expanded', 'true');
  await expect(informatica).toHaveAttribute('aria-expanded', 'false');

  await wo.click();
  await page.reload();
  await expect(wo).toHaveAttribute('aria-expanded', 'false');
  // The dashboard keeps its own state: the Vak is still open there.
  await expect(vakToggle(page, 'Wetenschapsoriëntatie')).toHaveAttribute('aria-expanded', 'true');
});

test('the sidebar opens the current Vak and leaves a folder closed that was closed before', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/sites/python');
  const python = navbar(page).getByRole('link', { name: 'Python', exact: true });
  await expect(python).toHaveAttribute('aria-current', 'page');
  await expect(navbar(page).getByRole('link', { name: 'Onderzoek' })).toBeHidden();

  await navbar(page).getByRole('button', { name: 'Wetenschapsoriëntatie' }).click();
  await navbar(page).getByRole('link', { name: 'Onderzoek' }).press('Enter');
  await expect(page).toHaveURL(/\/sites\/onderzoek$/);
  await expect(python).toBeHidden();

  // Remembered by an earlier version of the app.
  await page.evaluate(() =>
    localStorage.setItem('beheer:sidebar:gesloten-vakken', '["informatica"]'),
  );
  await page.goto('/sites/python');
  await expect(navbar(page).getByRole('button', { name: 'Informatica' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('the menu can be closed while editing and stays closed for the next page', async ({ page }) => {
  await mockApi(page);
  await page.goto('/sites/python/edit?path=les.mdx');
  await expect(navbar(page)).toBeInViewport();
  await page.getByRole('button', { name: 'Navigatie sluiten' }).click();
  await expect(navbar(page)).not.toBeInViewport();

  await page.goto('/sites/python/edit?path=andere.mdx');
  await expect(page.getByRole('button', { name: 'Navigatie openen' })).toBeVisible();
  await expect(navbar(page)).not.toBeInViewport();

  // Outside the editors the menu is always there.
  await page.goto('/sites/python');
  await expect(navbar(page)).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Navigatie openen' })).toHaveCount(0);
});
