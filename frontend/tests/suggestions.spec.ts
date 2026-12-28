import { expect as standard, test, type Page } from '@playwright/test';
import { saveButton, saveInConcept } from './editor-helpers';
import { mockConcepts } from './studio-mock';

// The first page load also starts the worker and reads the dictionaries.
const expect = standard.configure({ timeout: 20_000 });

interface Finding {
  check: string;
  level: 'error' | 'warning';
  title: string;
  message: string;
  line: number | null;
  column?: number;
}

/** One lesson in one concept; `saved` is what the check read, when that differs. */
async function mockLesson(
  page: Page,
  initial: string,
  { findings = [], saved = initial }: { findings?: Finding[]; saved?: string } = {},
) {
  let content = initial;
  const saves: { content: string }[] = [];
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      let data: unknown = [];
      if (url.pathname === '/api/auth/me') data = { login: 'teacher', name: 'Docent', csrf_token: 'test' };
      if (url.pathname === '/api/sites')
        data = [{ slug: 'python', display_name: 'Python', domain: 'python.coderius.nl' }];
      if (url.pathname === '/api/links/index')
        data = {
          missing: [],
          sites: [
            {
              site: 'python', label: 'Python', subject: null, build_id: 1, built_at: null, stale: false,
              pages: [{ path: '/docs/lussen', title: 'Lussen', kind: 'docs', headings: [] }],
            },
          ],
        };
      if (url.pathname.endsWith('/page')) {
        if (route.request().method() === 'PUT') {
          const payload = route.request().postDataJSON();
          saves.push(payload);
          content = payload.content;
          data = { content_sha: `sha-${saves.length + 1}`, commit_sha: 'commit' };
        } else
          data = {
            path: url.searchParams.get('path'),
            ref: url.searchParams.get('ref'),
            content: url.searchParams.get('ref') === 'head-7' ? saved : content,
            sha: 'sha-1',
          };
      }
      await route.fulfill({ json: data });
    },
  );
  await mockConcepts(page, [{ number: 7, title: 'Les verbeteren', branch: 'lesson', site: 'python' }]);
  await page.route('**/api/concepts?*', (route) =>
    route.fulfill({
      json: [
        {
          number: 7, title: 'Les verbeteren', branch: 'lesson', site: 'python', state: 'open',
          status: 'concept', author_login: 'teacher', head_sha: 'head-7', html_url: '', updated_at: '',
        },
      ],
    }),
  );
  await page.route('**/api/concepts/7/meldingen', (route) =>
    route.fulfill({
      json: {
        head_sha: 'head-7',
        meldingen: findings.map((finding) => ({
          page: null, column: null, file: { site: 'python', scope: 'docs', path: 'les.mdx' }, ...finding,
        })),
      },
    }),
  );
  return saves;
}
const address = '/sites/python/edit?path=les.mdx&ref=lesson';
const mark = (page: Page, text: string | RegExp) => page.locator('.suggestie', { hasText: text });
const card = (page: Page) => page.locator('.suggestie-kaart');

async function source(page: Page) {
  await page.getByText('Broncode', { exact: true }).click();
  return page.locator('.cm-content').first();
}

test('a typing error is underlined, fixed and saved without other changes', async ({ page }) => {
  const lesson = '---\ntitle: Les\n---\n\n# Les\n\n* Een punt\n* Nog een punt\n\nEen gewone zin.\n';
  const saves = await mockLesson(page, lesson);
  await page.goto(address);
  const editor = page.locator('.milkdown .ProseMirror').first();
  await editor.getByText('Een gewone zin.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Hier staat een varriabele.');
  await expect(mark(page, 'varriabele')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^\d+ suggesties?$/ })).toBeVisible();
  await mark(page, 'varriabele').click();
  await expect(card(page)).toContainText('Onbekend woord: varriabele');
  await card(page).getByRole('button', { name: 'variabele', exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(editor).toContainText('Hier staat een variabele.');
  await expect(mark(page, 'varriabele')).toHaveCount(0);

  // Typing goes on where the cursor was, not at the start of the text.
  await page.keyboard.type('X');
  await expect(editor).not.toContainText('XLes');
  await page.keyboard.press('Backspace');

  await saveInConcept(page);
  expect(saves).toHaveLength(1);
  expect(saves[0].content).toContain('Hier staat een variabele.');
  expect(saves[0].content).toContain('Een gewone zin.');
  expect(saves[0].content).not.toMatch(/suggestie|varriabele/);
});

test('underlines alone never change the page', async ({ page }) => {
  await mockLesson(page, '# Les\n\n* Dat is eigenlijk\n  zo\n* Twee\n\n| a | b |\n|---|---|\n| eigenlijk | x |\n');
  await page.goto(address);
  await expect(mark(page, 'eigenlijk')).toHaveCount(1); // Tables are not checked for style.
  await expect(page.getByText('Opgeslagen', { exact: true })).toBeVisible();
  await expect(saveButton(page)).toBeDisabled();
});

test('nested blocks, tables and repeated words get their own underline', async ({ page }) => {
  await mockLesson(
    page,
    [
      "import Tabs from '@theme/Tabs';", "import TabItem from '@theme/TabItem';", '',
      'Het woord `fuotje` en fuotje en fuotje.', '',
      ':::tip', 'Dat is **eigenlijk** zo.', '', '- een fuotje', ':::', '',
      '<Tabs>', '<TabItem value="a" label="A">', '', 'Dat kan gewoon hier.', '', '</TabItem>', '</Tabs>', '',
      '| Kop | Uitleg |', '| --- | --- |', '| een | fuotje |', '',
    ].join('\n'),
  );
  await page.goto(address);
  await expect(mark(page, 'fuotje')).toHaveCount(4);
  await expect(page.locator('code .suggestie, .suggestie code')).toHaveCount(0);
  await expect(page.locator('.lesson-block-tip .suggestie')).toHaveText(['eigenlijk', 'fuotje']);
  await expect(page.locator('td .suggestie')).toHaveText('fuotje');
  await expect(mark(page, 'gewoon')).toHaveCount(1);
});

test('a suggestion without a place in the text marks its block', async ({ page }) => {
  await mockLesson(page, '# Les\n\n## Dat is eigenlijk zo {#vast}\n\nTekst.\n');
  await page.goto(address);
  const marker = page.locator('.lesson-block').getByRole('button', { name: 'Suggestie: Vulwoord' });
  await marker.click();
  await expect(card(page)).toContainText('zonder "eigenlijk"');
  await expect(page.locator('.suggestie')).toHaveCount(0);
});

test('findings of the check move with the text and leave when it changes', async ({ page }) => {
  await mockLesson(page, 'Nieuw begin.\n\nEen regel.\n\nDe tweede regel.\n', {
    saved: 'Een regel.\n\nDe tweede regel.\n',
    findings: [
      { check: 'python', level: 'error', title: 'Codeblok werkt niet', message: 'Regel klopt niet', line: 3 },
      { check: 'python', level: 'warning', title: 'Los bericht', message: 'Zonder plaats', line: null },
    ],
  });
  await page.goto(address);
  await expect(page.locator('.suggestie-blokkeert')).toHaveText('De tweede regel.');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: '1 probleem · 1 suggestie', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Eerst oplossen' })).toContainText('Codeblok werkt niet');
  await expect(page.getByText('Los bericht')).toBeVisible();
  await page.locator('.ProseMirror').getByText('De tweede regel.').click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('x');
  await expect(page.locator('.ProseMirror')).toContainText('De tweede regelx.');
  await expect(page.locator('.suggestie-blokkeert')).toHaveCount(0);
  await expect(page.getByRole('region', { name: /vorige controle/ })).toContainText('Codeblok werkt niet');
});

test('the counter tells problems and suggestions apart, on one line at every width', async ({ page }) => {
  await mockLesson(page, 'Dat is eigenlijk zo, en eigenlijk niet.\n\nDe tweede regel.\n\nDe derde regel.\n', {
    findings: [3, 5].map((line) => ({
      check: 'python', level: 'error', title: 'Codeblok werkt niet', message: 'Regel klopt niet', line,
    })),
  });
  await page.goto(address);
  const counter = page.getByRole('button', { name: '2 problemen · 2 suggesties', exact: true });
  for (const width of [320, 360, 390, 768, 1024, 1280, 1366, 1440, 1600, 1920]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(counter).toBeVisible();
    const { height, text, title, overflow, cut } = await counter.evaluate((button) => {
      const visible = [...button.querySelectorAll('.mantine-Button-label, .editor-suggestions-count')]
        .filter((part) => part.getBoundingClientRect().width > 1)
        .map((part) => part.textContent);
      return {
        height: button.getBoundingClientRect().height,
        text: visible.join('|'),
        title: document.querySelector('.editor-toolbar-title')!.getBoundingClientRect().width,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        // A longer count must not push the last view out of its frame.
        cut: Math.max(
          0,
          document.querySelector('.editor-toolbar-tools [role="radiogroup"]')!.scrollWidth -
            document.querySelector('.editor-toolbar-tools [role="radiogroup"]')!.clientWidth,
        ),
      };
    });
    expect({ width, height, overflow, cut }).toEqual({ width, height: 30, overflow: 0, cut: 0 });
    expect(['22', '2 problemen · 2 suggesties']).toContain(text);
    expect(title).toBeGreaterThan(120);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await counter.click();
  await expect(page.getByRole('dialog').getByText('2 problemen · 2 suggesties')).toBeVisible();
});

test('works from the keyboard, in the text and from the list', async ({ page }) => {
  await mockLesson(page, 'Dat is eigenlijk zo.\n');
  await page.goto(address);
  await expect(mark(page, 'eigenlijk')).toHaveCount(1);
  const editor = page.locator('.milkdown .ProseMirror').first();
  await editor.click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+.');
  await expect(card(page).getByRole('button', { name: 'Uitleg sluiten' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(editor).toBeFocused();

  await page.getByRole('button', { name: '1 suggestie', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Vulwoord', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(card(page)).toBeVisible();
  await card(page).getByRole('button', { name: 'Weglaten' }).focus();
  await page.keyboard.press('Enter');
  await expect(editor).toContainText('Dat is zo.');
  await expect(page.getByRole('button', { name: 'Geen suggesties' })).toBeVisible();
});

test('ignoring lasts after a reload and can be undone', async ({ page }) => {
  await mockLesson(page, 'Dat is eigenlijk zo.\n');
  await page.goto(address);
  await mark(page, 'eigenlijk').click();
  await card(page).getByRole('button', { name: /Negeren/ }).click();
  await expect(mark(page, 'eigenlijk')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Geen suggesties' }).click();
  await expect(page.getByText('1 genegeerd.')).toBeVisible();
  await expect(mark(page, 'eigenlijk')).toHaveCount(0);
  await page.getByRole('button', { name: 'Weer tonen' }).click();
  await expect(mark(page, 'eigenlijk')).toHaveCount(1);
});

test('the source view has the same underlines and fixes', async ({ page }) => {
  await mockLesson(page, '---\ntitle: Les\n---\n\nHier kunt u lezen.\n\nZie [x](site:python/docs/weg).\n');
  await page.goto(address);
  const editor = await source(page);
  await expect(mark(page, 'site:python/docs/weg')).not.toHaveCount(0);
  await editor.locator('.suggestie', { hasText: /^u$/ }).click();
  await card(page).getByRole('button', { name: 'kun je' }).click();
  await expect(editor).toContainText('Hier kun je lezen.');
  await page.keyboard.press('Control+z');
  await expect(editor).toContainText('Hier kunt u lezen.');
});

test('a link with a line number opens the suggestion on that line', async ({ page }) => {
  const filler = Array.from({ length: 60 }, (_, i) => `Regel nummer ${i} van de les.`).join('\n\n');
  await mockLesson(page, `${filler}\n\nDat is eigenlijk zo.\n\n${filler}\n`);
  await page.goto(`${address}&regel=121`);
  await expect(card(page)).toContainText('Vulwoord');
  await expect(mark(page, 'eigenlijk')).toBeInViewport();
});

test('a line without a suggestion is still scrolled to', async ({ page }) => {
  const filler = Array.from({ length: 60 }, (_, i) => `Zin ${i} van de les.`).join('\n\n');
  await mockLesson(page, `${filler}\n`);
  await page.goto(`${address}&regel=101`);
  await expect(page.locator('.ProseMirror').getByText('Zin 50 van de les.')).toBeInViewport();
  await expect(card(page)).toHaveCount(0);
});

test('a word inside an underlined line keeps its own suggestion', async ({ page }) => {
  await mockLesson(page, 'Dat is eigenlijk zo.\n', {
    findings: [{ check: 'python', level: 'error', title: 'Codeblok werkt niet', message: 'Kapot', line: 1 }],
  });
  await page.goto(address);
  await expect(page.locator('.suggestie .suggestie, .suggestie-blokkeert').first()).toBeVisible();
  const word = page.locator('.suggestie', { hasText: /^eigenlijk$/ }).last();
  await word.click();
  await expect(card(page)).toContainText('Vulwoord');
  await page.locator('.suggestie-blokkeert', { hasText: /^Dat is/ }).first().click({ position: { x: 5, y: 8 } });
  await expect(card(page)).toContainText('Codeblok werkt niet');
  await expect(card(page).getByRole('button', { name: /Negeren/ })).toHaveCount(0);
});

const FLOW = [
  '---', 'title: Lussen', 'custom_key: "blijft"', '---', '', "import Tabs from '@theme/Tabs';", '',
  '# Lussen', '', '* Een lus herhaalt code', '* Een lus stopt vanzelf', '',
  ...Array.from({ length: 40 }, (_, i) => `Uitleg nummer ${i} van de les.\n`),
  'Hier kunt u de lus proberen.', '', ':::tip[Let op]', 'Tel vanaf nul.', ':::', '',
].join('\n');

async function mockConceptPage(page: Page, changes: object = {}) {
  await page.route('**/api/concepts/7', (route) =>
    route.fulfill({
      json: {
        number: 7, title: 'Les verbeteren', branch: 'lesson', site: 'python', author_login: 'teacher',
        state: 'open', status: 'klaar', head_sha: 'head-7', html_url: '', updated_at: '2026-10-01T10:00:00Z',
        body: '', mergeable: true, merged: false, publish_blocked: null, behind_by: 0,
        previews: [], expected_previews: [],
        checks: [
          { id: 1, name: 'build', status: 'completed', conclusion: 'success' },
          { id: 2, name: 'tekst', status: 'completed', conclusion: 'failure' },
        ],
        ...changes,
      },
    }),
  );
}

test('from the concept page to a finding, its fix and the saved lesson', async ({ page }) => {
  const line = FLOW.split('\n').indexOf('Hier kunt u de lus proberen.') + 1;
  const saves = await mockLesson(page, FLOW, {
    findings: [
      { check: 'tekst', level: 'error', title: 'u-vorm', message: '"u": spreek de lezer aan met "je"', line },
    ],
  });
  await mockConceptPage(page);
  await page.goto('/concepten/7');
  await page.getByRole('link', { name: `Schrijf je en jouw, regel ${line} in Les bekijken` }).click();
  await expect(page).toHaveURL(new RegExp(`regel=${line}$`));
  await expect(card(page)).toContainText('Schrijf je en jouw');
  await expect(mark(page, /^u$/)).toBeInViewport();
  await expect(card(page)).toBeInViewport();
  await card(page).getByRole('button', { name: 'kun je', exact: true }).click();
  await expect(page.locator('.ProseMirror').getByText('Hier kun je de lus proberen.')).toBeInViewport();
  await saveInConcept(page);
  expect(saves).toHaveLength(1);
  expect(saves[0].content).toBe(FLOW.replace('kunt u', 'kun je'));
});

test('a broken link from the build is in the group of its page and opens the editor there', async ({ page }) => {
  const message = 'Op /python/docs/les staat een link naar /python/docs/weg, maar die pagina bestaat niet.';
  await mockLesson(page, FLOW, {
    findings: [
      { check: 'tekst', level: 'error', title: 'u-vorm', message: '"u": spreek de lezer aan met "je"', line: 3 },
      { check: 'build (python)', level: 'error', title: 'Kapotte link', message, line: null, page: '/python/docs/les' },
    ],
  });
  await mockConceptPage(page, {
    status: 'aandacht', publish_blocked: 'Controle mislukt: build (python).',
    checks: [{ id: 1, name: 'build (python)', status: 'completed', conclusion: 'failure' }],
  });
  await page.goto('/concepten/7');
  const groups = page.getByRole('region', { name: 'Nog te doen' }).getByRole('region');
  await expect(groups).toHaveCount(1);
  await expect(groups).toContainText('Schrijf je en jouw');
  await groups.getByRole('link', { name: 'Kapotte link in Les bekijken' }).click();
  await expect(page).toHaveURL(/\/sites\/python\/edit\?path=les\.mdx&ref=lesson&scope=docs$/);
  await page.getByRole('button', { name: /^1 probleem/ }).click();
  await expect(page.getByRole('region', { name: 'Eerst oplossen' })).toContainText(message);
});

test('a line number opens the setting or the source when the text does not show it', async ({ page }) => {
  await mockLesson(page, FLOW);
  await page.goto(`${address}&regel=2`);
  await expect(page.getByLabel('Titel', { exact: true })).toBeFocused();
  await page.goto(`${address}&regel=3`);
  await expect(page.locator('.cm-content')).toContainText('custom_key');
  await page.goto(`${address}&regel=6`);
  await expect(page.locator('.cm-content')).toContainText("import Tabs from '@theme/Tabs';");
  await page.goto(`${address}&regel=10`);
  await expect(page.locator('.ProseMirror').getByText('Een lus herhaalt code')).toBeInViewport();
});

test('a line number on a page that cannot be read opens the source with the reason', async ({ page }) => {
  await mockLesson(page, 'Goed.\n\nEen los <teken\n', {
    findings: [{ check: 'build (python)', level: 'error', title: 'Bouwen mislukt', message: 'MDX', line: 3 }],
  });
  await page.goto(`${address}&regel=3`);
  await expect(page.locator('.cm-content')).toBeVisible();
  await expect(card(page)).toContainText('De site kan deze tekst niet lezen');
  // The build stumbles over the same place; that is one problem, not two.
  await expect(page.getByRole('button', { name: '1 probleem', exact: true })).toBeVisible();
});

test('a problem with its own notice or field is not marked a second time', async ({ page }) => {
  await mockLesson(page, '---\npagination_prev: ""\n---\n\nBoven.\n\n![Schema](blob:weg)\n\n<Los>\n\n![Foto](blob:ook)\n\n</Los>\n');
  await page.goto(address);
  await page.getByRole('button', { name: '3 problemen', exact: true }).click();
  await expect(page.locator('.image-problem')).toHaveCount(2);
  await expect(page.locator('.suggestie-blokkeert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Moet opgelost/ })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  const list = page.getByRole('region', { name: 'Eerst oplossen' });
  await list.getByRole('button', { name: 'Deze afbeelding is niet opgeslagen' }).last().click();
  await expect(
    page.locator('.image-problem').last().getByRole('button', { name: 'Afbeelding vervangen' }),
  ).toBeFocused();
  await list.getByRole('button', { name: 'Vorige les' }).click();
  await expect(page.getByLabel('Vorige les: waarde')).toBeFocused();
});
