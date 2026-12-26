import { expect, test, type Page } from '@playwright/test';
import { mockConcepts } from './studio-mock';
import { openSettings, saveButton, saveInConcept } from './editor-helpers';

const LESSON = '/sites/python/edit?path=les.mdx&ref=lesson';

async function mockLesson(
  page: Page,
  initial: string,
  onSave?: (body: Record<string, any>, count: number) => Promise<{ status?: number; json: unknown } | void> | void,
) {
  let content = initial;
  const saves: Record<string, any>[] = [];
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      let json: unknown = [];
      if (url.pathname === '/api/auth/me')
        json = { login: 'teacher', name: 'Docent', csrf_token: 'test' };
      if (url.pathname === '/api/sites')
        json = [{ slug: 'python', display_name: 'Python', domain: 'python.coderius.nl' }];
      if (url.pathname.endsWith('/page')) {
        if (route.request().method() === 'PUT') {
          const body = route.request().postDataJSON();
          saves.push(body);
          const answer = await onSave?.(body, saves.length);
          if (answer) return route.fulfill(answer);
          content = body.content;
          json = { content_sha: `sha-${saves.length + 1}`, commit_sha: 'c' };
        } else json = { path: 'les.mdx', ref: 'lesson', content, sha: 'sha-1' };
      }
      await route.fulfill({ json });
    },
  );
  await mockConcepts(page, [
    { number: 7, title: 'Les verbeteren', branch: 'lesson', site: 'python' },
  ]);
  return saves;
}
const block = (page: Page, name: string) =>
  page.getByRole('menuitem', { name, exact: true });
async function addBlock(page: Page, name: string) {
  await page
    .locator('.editor-session-toolbar')
    .getByRole('button', { name: 'Blok toevoegen', exact: true })
    .click();
  await block(page, name).click();
}
async function source(page: Page) {
  await page.getByText('Broncode', { exact: true }).click();
  return page.locator('.cm-content').first();
}

test('the toolbar names the lesson and Ctrl+S saves without a dialog', async ({ page }) => {
  const saves = await mockLesson(page, '---\ntitle: Lussen\n---\n\n```python\nprint(1)\nprint(2)\n```\n');
  await page.goto(LESSON);
  await expect(page.getByRole('heading', { name: 'Lussen', level: 2 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Concept: Les verbeteren' })).toHaveAttribute('href', '/concepten/7');
  await page.getByRole('button', { name: /^Code-instellingen/ }).click();
  // This field hands over its value on blur; the shortcut must not skip it.
  await page.getByLabel('Gemarkeerde regels').fill('2');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText(/^Opgeslagen om/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({
    branch: 'lesson',
    message: 'Lesmateriaal bijwerken: les.mdx',
    sha: 'sha-1',
  });
  expect(saves[0].content).toContain('```python {2}');
  await page.keyboard.press('ControlOrMeta+s');
  await page.waitForTimeout(200);
  expect(saves).toHaveLength(1);
});

test('text typed during a save survives, also when the server merged', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const saves = await mockLesson(page, 'Begin.', async (body, count) => {
    if (count > 1) return;
    await held;
    return {
      json: { content_sha: 'merged', commit_sha: 'c', merged: true, content: `${body.content}\n\nVan een collega.` },
    };
  });
  await page.goto(LESSON);
  const editor = page.locator('.milkdown .ProseMirror');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' Eerst.');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Bezig met opslaan')).toBeVisible();
  await page.keyboard.type(' Daarna.');
  release();
  await expect(page.getByText('Niet opgeslagen')).toBeVisible();
  await expect(editor).toContainText('Begin. Eerst. Daarna.');
  await saveInConcept(page);
  // The old version as base makes the server merge the later text with the colleague's.
  expect(saves[1]).toMatchObject({
    content: 'Begin. Eerst. Daarna.',
    sha: 'sha-1',
    base_text: 'Begin. Eerst.',
  });
});

test('the editor stays open when reloading the page after a save fails', async ({ page }) => {
  await mockLesson(page, 'Begin.');
  await page.goto(LESSON);
  const editor = page.locator('.milkdown .ProseMirror');
  await editor.click();
  await page.keyboard.type('Nieuw. ');
  let failed = 0;
  await page.route(
    (url) => url.pathname.endsWith('/page'),
    (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      failed++;
      return route.fulfill({ status: 500, json: { detail: 'Storing' } });
    },
  );
  await saveInConcept(page);
  // The query is retried once before it counts as failed.
  await expect.poll(() => failed).toBe(2);
  await page.waitForTimeout(300);
  await expect(editor).toContainText('Nieuw.');
  await expect(page.getByText('Pagina niet geladen')).toHaveCount(0);
});

test('a failed save opens the dialog with the reason and keeps the text', async ({ page }) => {
  await mockLesson(page, 'Begin.', () =>
    Promise.resolve({ status: 502, json: { detail: 'GitHub is niet bereikbaar' } }),
  );
  await page.goto(LESSON);
  await page.locator('.milkdown .ProseMirror').click();
  await page.keyboard.type('Nieuw. ');
  await saveButton(page).click();
  await expect(page.getByRole('dialog')).toContainText('GitHub is niet bereikbaar');
  await page.getByRole('button', { name: 'Annuleren', exact: true }).click();
  await expect(page.locator('.milkdown .ProseMirror')).toContainText('Nieuw.');
  await expect(page.getByText('Niet opgeslagen')).toBeVisible();
});

test('the side panel is closed at first, remembers its state and is a drawer on a phone', async ({ page }) => {
  await mockLesson(page, 'Tekst.');
  await page.goto(LESSON);
  await expect(page.locator('.ProseMirror')).toBeVisible();
  const panel = page.locator('#editor-zijpaneel');
  await expect(panel).toHaveCount(0);
  await openSettings(page);
  await expect(page.getByRole('tab')).toHaveText(['Instellingen', 'Suggesties', 'Voorbeeld']);
  await page.getByRole('button', { name: /suggesties$/i }).click();
  await expect(page.getByRole('tab', { name: 'Suggesties' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Voorbeeld' }).click();
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Voorbeeld' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.locator('.mdx-preview')).toContainText('Tekst.');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('.ProseMirror')).toBeVisible();
  await expect(panel).toHaveCount(0);
  expect((await page.locator('.editor-session-toolbar').boundingBox())!.height).toBeLessThan(110);
  await openSettings(page);
  expect((await panel.boundingBox())!.width).toBe(390);
  await page.getByRole('button', { name: 'Zijpaneel sluiten' }).click();
  await expect(panel).toHaveCount(0);
});

test('settings are found by their name and their help text', async ({ page }) => {
  await mockLesson(page, 'Tekst.');
  await page.goto(LESSON);
  await openSettings(page);
  const search = page.getByLabel('Zoek een instelling');
  await search.fill('gedeelde links');
  await expect(page.getByText('1 instelling gevonden')).toBeVisible();
  await page.getByLabel('Korte beschrijving', { exact: true }).fill('Over lussen');
  await search.fill('bestaat niet');
  await expect(page.getByText('Geen instelling gevonden.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Zoekveld leegmaken' }).click();
  await expect(page.getByLabel('Korte beschrijving', { exact: true })).toHaveValue('Over lussen');
  await expect(await source(page)).toContainText('description: Over lussen');
});

test('a wrong setting is marked and the reason beside Opslaan leads to the field', async ({ page }) => {
  await mockLesson(page, '---\ntitle: Les\npagination_prev: ""\n---\n\nTekst.');
  await page.goto(LESSON);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(saveButton(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Controleer ‘Vorige les’' }).click();
  const field = page.getByLabel('Vorige les: waarde');
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport();
  await expect(page.getByText('Vul een tekstwaarde in.')).toBeVisible();
  await expect(
    page.getByRole('tab', { name: /Instellingen/ }).getByRole('img', { name: '1 instelling klopt niet' }),
  ).toBeVisible();
  await field.fill('intro');
  await expect(page.getByRole('img', { name: /klopt niet/ })).toHaveCount(0);
  await expect(saveButton(page)).toBeEnabled();
});

test('the reason beside Opslaan also reaches a field in the drawer on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockLesson(page, '---\ntoc_min_heading_level: 9\n---\n\nTekst.');
  await page.goto(LESSON);
  await page.getByRole('button', { name: 'Controleer ‘Laagste kopniveau’' }).click();
  const field = page.getByLabel('Laagste kopniveau', { exact: true });
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport();
});

test('an unreadable YAML draft survives closing the panel and can be undone', async ({ page }) => {
  await mockLesson(page, '---\ntitle: Les\n---\n\nTekst.');
  await page.goto(LESSON);
  await openSettings(page);
  await page.getByRole('button', { name: 'Geavanceerd', exact: true }).click();
  const yaml = page.getByLabel('Alle eigenschappen als YAML', { exact: true });
  await yaml.fill('title: [');
  await page.getByRole('button', { name: 'Zijpaneel sluiten' }).click();
  await expect(saveButton(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Controleer ‘Alle eigenschappen als YAML’' }).click();
  await expect(yaml).toHaveValue('title: [');
  await expect(yaml).toBeFocused();
  await page.getByRole('button', { name: 'Terug naar de laatste leesbare versie' }).click();
  await expect(yaml).toHaveValue('title: Les\n');
  await expect(page.getByText('Opgeslagen', { exact: true })).toBeVisible();
});

test('import lines stay out of sight and inserts keep their order', async ({ page }) => {
  await mockLesson(page, 'Boven.\n\nOnder.');
  await page.goto(LESSON);
  await page.locator('.ProseMirror p').filter({ hasText: 'Boven.' }).click();
  await page.keyboard.press('End');
  await addBlock(page, 'Python-oefening');
  await expect(page.getByLabel('Python-code')).toBeVisible();
  await expect(page.getByText(/import CodeExercise|Componentkoppelingen/)).toHaveCount(0);
  await addBlock(page, 'Tip');
  await addBlock(page, 'Informatie');
  await expect(page.getByLabel('Titel (optioneel)')).toHaveCount(2);
  const text = await (await source(page)).innerText();
  const order = ['import CodeExercise', 'Boven.', '<CodeExercise', ':::tip', ':::info', 'Onder.'];
  expect([...order].sort((a, b) => text.indexOf(a) - text.indexOf(b))).toEqual(order);
});

test('a page with only imports still has a place to type', async ({ page }) => {
  await mockLesson(page, "import A from './a';\n");
  await page.goto(LESSON);
  await page.locator('.ProseMirror').click();
  await page.keyboard.type('Hallo daar');
  await expect(page.locator('.ProseMirror')).toHaveText('Hallo daar');
  await saveInConcept(page);
  await expect(await source(page)).toHaveText(/^import A from '.\/a';Hallo daar$/);
});

test('blocks are offered in named groups', async ({ page }) => {
  await mockLesson(page, 'Tekst.');
  await page.goto(LESSON);
  await page.getByRole('button', { name: 'Blok toevoegen', exact: true }).click();
  await expect(page.getByRole('menu').getByRole('group')).toHaveCount(5);
  await expect(page.getByRole('menuitem')).toHaveCount(12);
  await expect(page.getByRole('group', { name: 'Oefeningen' }).getByRole('menuitem')).toHaveText(['Python-oefening']);
  await expect(page.getByRole('menu')).not.toContainText(/callout|ID/);
  await page.keyboard.press('ArrowDown');
  await expect(block(page, 'Tekst')).toBeFocused();
});

test('block controls appear on hover and on keyboard focus', async ({ page }) => {
  await mockLesson(page, 'Tekst.\n\n<Unknown {...props} />\n');
  await page.goto(LESSON);
  const unknown = page.getByRole('group', { name: 'Unknown' });
  await expect(unknown).toContainText('Unknown kun je alleen in de broncode aanpassen');
  const bar = unknown.locator('.lesson-block-bar');
  await expect(bar).toHaveCSS('opacity', '0');
  await unknown.hover();
  await expect(bar).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await expect(bar).toHaveCSS('opacity', '0');
  await unknown.getByRole('button', { name: 'Bron bewerken: Unknown' }).focus();
  await expect(bar).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Bron van dit blok' })).toBeVisible();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('block controls are always there', async ({ page }) => {
    await mockLesson(page, 'Tekst.\n\n:::tip\nHulp.\n:::\n');
    await page.goto(LESSON);
    await expect(page.locator('.lesson-block-bar')).toHaveCSS('opacity', '1');
    await expect(page.locator('.lesson-add')).toHaveCSS('opacity', '1');
  });
});

test('an image that cannot be kept is fixed in its own place', async ({ page }) => {
  const saves = await mockLesson(
    page,
    'Boven.\n\n![Schema](blob:weg)\n\n:::tip\n![Foto](data:image/png;base64,a)\n:::\n',
  );
  await page.goto(LESSON);
  const notices = page.locator('.image-problem');
  await expect(notices).toHaveCount(2);
  await expect(saveButton(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Vervang 2 afbeeldingen' }).click();
  const replace = notices.first().getByRole('button', { name: 'Afbeelding vervangen' });
  await expect(replace).toBeFocused();
  await replace.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Afbeelding vervangen' });
  await expect(dialog.getByLabel('Alternatieve tekst')).toHaveValue('Schema');
  await dialog.getByLabel('Afbeeldings-URL').fill('/img/schema.png');
  await dialog.getByRole('button', { name: 'Vervangen', exact: true }).click();
  await expect(notices).toHaveCount(1);
  await notices.getByRole('button', { name: 'Afbeelding verwijderen' }).click();
  await expect(notices).toHaveCount(0);
  await saveInConcept(page);
  expect(saves[0].content).toContain('![Schema](</img/schema.png>)');
  expect(saves[0].content).not.toContain('data:');
  expect(saves[0].content).toContain('Boven.');
});

test('an unreadable page says where and opens the source on that line', async ({ page }) => {
  await mockLesson(page, '---\ntitle: Les\n---\n\nGoed.\n\nEen los <teken\n');
  await page.goto(LESSON);
  await expect(page.getByRole('alert')).toHaveCount(0);
  const notice = page.locator('.editor-notice');
  await expect(notice).toContainText('Regel 7:');
  await notice.getByRole('button', { name: 'Broncode openen' }).click();
  await expect(page.locator('.cm-content')).toBeFocused();
  await expect(page.locator('.cm-activeLine')).toHaveText('Een los <teken');
  await expect(page.locator('.suggestie-kaart')).toContainText('Na < verwacht de site een onderdeel');
  await page.keyboard.press('End');
  for (let i = 0; i < 'los <teken'.length; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type('gewoon teken');
  await expect(notice).toHaveCount(0);
  await page.getByText('Bewerken', { exact: true }).click();
  await expect(page.locator('.ProseMirror')).toContainText('Een gewoon teken');
});
