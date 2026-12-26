import { describe, expect, it } from 'vitest';

import { imageSectionProblems, pageProblems, settingPlace } from './studioProblems';

const page = `import { Hero, Section, Picture } from '@coderius/shared/components/HomepageSections';

<Hero title="Welkom" />

<Section title="Foto">

Tekst.

<Picture src="blob:http://x/1" alt="Tijdelijk" />

</Section>

![los](data:image/png;base64,AAAA)
`;

describe('studio problems', () => {
  it('points at the section with the invalid image', () => {
    expect(imageSectionProblems(page).map((p) => p.section)).toEqual(['1.1', '2']);
    expect(imageSectionProblems(page.replace(/blob:[^"]*/, '/img/a.png'))).toHaveLength(1);
  });

  it('sends a setting to its control, and to Broncode when it has none', () => {
    expect(settingPlace('tokens.dark.--ifm-font-size-base')).toMatchObject({
      panel: 'style',
      colorMode: 'dark',
    });
    expect(settingPlace('themeConfig.tableOfContents.maxHeadingLevel')).toMatchObject({
      panel: 'site',
      part: 'docs',
    });
    for (const path of ['settings', 'tokens.light.--ifm-code-font-size', 'tokens.sepia'])
      expect(settingPlace(path)).toMatchObject({ panel: 'site', part: 'source' });
  });

  it('explains page settings the homepage does not support', () => {
    expect(
      pageProblems({ draft: true, slug: '/welkom', title: 'Ja' }, { title: 'Vul een tekstwaarde in.' }).map(
        (p) => p.id,
      ),
    ).toEqual(['pagina:draft', 'pagina:slug', 'pagina:title']);
    expect(pageProblems({ slug: '/', unlisted: false }, {})).toEqual([]);
  });
});
