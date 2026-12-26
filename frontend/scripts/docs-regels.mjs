// Haalt de schrijfregels en de spellinginstellingen uit de docs-repo, of
// controleert met --check of de kopie hier nog gelijk is aan de bron.
//
//   pnpm docs-regels            kopie vernieuwen
//   pnpm docs-regels --check    faalt als de docs-repo intussen verder is
//
// De bron is de laatste commit van de docs-repo op DOCS_REPO, standaard de map
// `docs` naast deze repo. Wijzig de regels daar, nooit in de kopie.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = fileURLToPath(new URL('..', import.meta.url));
const DOEL = resolve(FRONTEND, 'src/lib/suggestions/docs');
const DOCS = resolve(process.env.DOCS_REPO ?? resolve(FRONTEND, '../../docs'));
const REF = process.env.DOCS_REF ?? 'HEAD';

const EXPORT = 'module.exports = {';

/** De bron is CommonJS; de browser heeft een ES-module nodig. Verder niets. */
function alsModule(bron) {
  if (bron.split(EXPORT).length !== 2)
    throw new Error(`stijl.js heeft niet precies één regel '${EXPORT}'; pas scripts/docs-regels.mjs aan.`);
  return bron.replace(EXPORT, 'export {');
}

const BESTANDEN = [
  { bron: 'packages/shared/stijl.js', naam: 'stijl.js', maak: alsModule },
  { bron: 'cspell.json', naam: 'cspell.json', maak: (tekst) => tekst },
  { bron: 'cspell-woorden.txt', naam: 'cspell-woorden.txt', maak: (tekst) => tekst },
];

const git = (...args) =>
  execFileSync('git', ['-C', DOCS, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const hash = (tekst) => createHash('sha256').update(tekst).digest('hex');

if (!existsSync(DOCS)) {
  console.error(`Geen docs-repo op ${DOCS}. Zet DOCS_REPO op de map van die repo.`);
  process.exit(2);
}

const commit = git('log', '-1', '--format=%H', REF, '--', ...BESTANDEN.map((b) => b.bron)).trim();
const inhoud = BESTANDEN.map(({ bron, naam, maak }) => ({
  bron,
  naam,
  tekst: maak(git('show', `${REF}:${bron}`)),
}));

if (process.argv.includes('--check')) {
  const anders = inhoud.filter(({ naam, tekst }) => {
    const pad = resolve(DOEL, naam);
    return !existsSync(pad) || readFileSync(pad, 'utf8') !== tekst;
  });
  if (anders.length) {
    console.error(
      `Loopt achter op de docs-repo (${commit.slice(0, 8)}): ${anders.map((b) => b.bron).join(', ')}.\nDraai: pnpm docs-regels`,
    );
    process.exit(1);
  }
  console.log(`Gelijk aan de docs-repo (${commit.slice(0, 8)}).`);
} else {
  mkdirSync(DOEL, { recursive: true });
  for (const { naam, tekst } of inhoud) writeFileSync(resolve(DOEL, naam), tekst);
  const herkomst = {
    toelichting:
      'Kopie uit de docs-repo, gemaakt met `pnpm docs-regels`. Wijzig de regels daar, niet hier.',
    repo: 'Coderius-Education/docs',
    commit,
    bestanden: Object.fromEntries(
      inhoud.map(({ bron, naam, tekst }) => [naam, { bron, sha256: hash(tekst) }]),
    ),
  };
  writeFileSync(resolve(DOEL, 'herkomst.json'), `${JSON.stringify(herkomst, null, 2)}\n`);
  console.log(`Kopie vernieuwd vanaf ${commit.slice(0, 8)}.`);
}
