# docs-management

Beheer- en hostingplatform voor het [Coderius-Education/docs](https://github.com/Coderius-Education/docs) monorepo:

- **Inloggen met GitHub** — alleen leden van de Coderius-Education organisatie.
- **Docs bewerken** — hybride editor (WYSIWYG + raw MDX) met huisstijl-snippets; wijzigingen gaan naar een zelfgekozen branch en een PR die je vanuit de UI kunt mergen.
- **Hosting** — GitHub Actions bouwt elke site als artifact; deze backend haalt ze op en serveert ze per vak: `https://<vak>.coderius.nl/<pad>/` (bv. `informatica.coderius.nl/python/`, `wo.coderius.nl/onderzoek/`). De apex `coderius.nl` en de root van elk vak tonen de `home`-build. Oude subdomeinen (`python.coderius.nl/x`) geven een 301 naar de nieuwe URL.
- **Voorbeelden (previews)** — elk concept is bereikbaar op `{branch}--{vak}.preview.coderius.nl/<pad>/`; sites zonder build op die branch vallen terug op main.
- **A/B-testen** — verdeel echt verkeer over twee varianten van een pagina en vergelijk engagement-metrics.

## Architectuur

Eén codebase, één Docker-image, drie containers:

| Service | Rol |
|---|---|
| `api` | Beheer-UI (React) + REST-API + GitHub-integratie + artifact-ingestie |
| `delivery` | Serveert gebouwde sites o.b.v. Host-header; A/B-cookies; analytics-snippet |
| `db` | PostgreSQL 16 |

Builds staan op een gedeeld volume: `/data/builds/<site>/<branch-slug>/<sha12>/` met een `current`-symlink per branch. Live = `<site>/main/current`.

### Tokens

- **Schrijfacties** (branches, commits, PR's) gebruiken het OAuth-token van de ingelogde gebruiker → correcte attributie op GitHub.
- **Artifact-ingestie** gebruikt een fine-grained PAT (alleen-lezen op het docs-repo). Upgrade-pad: een GitHub App met installation tokens, zodra PAT-verlenging gaat irriteren.

## Lokaal ontwikkelen

```bash
# Backend + Postgres + delivery
docker compose -f compose.dev.yml up --build

# Frontend (aparte terminal)
cd frontend && pnpm install && pnpm dev   # http://localhost:5173, proxy naar :8000
```

Of zonder Docker:

```bash
cd backend && uv sync && uv run uvicorn app.main_api:app --reload
```

Tests:

```bash
cd backend && uv run pytest
cd frontend && pnpm build   # typecheck + build
```

GitHub-koppeling lokaal testen: maak een *dev* OAuth App met callback `http://localhost:8000/api/auth/callback` en zet de client-id/secret in `.env` (zie `.env.example`). Webhooks lokaal: `gh webhook forward --repo Coderius-Education/docs --events workflow_run,pull_request,delete --url http://localhost:8000/api/webhooks/github`.

Previews lokaal: `*.localtest.me` wijst naar 127.0.0.1. `compose.dev.yml` zet `DOMAIN_ROOT=localtest.me`, dus `http://informatica.localtest.me:8001/python/` en `http://wo.localtest.me:8001/onderzoek/` werken zonder hosts-bestand, en `http://python.localtest.me:8001/` geeft een 301.

### Vakken en sites

Het register komt uit het docs-repo: `packages/shared/sites.js` (vakken, sites, paden, oude subdomeinen, `legacyPaths`, `legacyLiveUntil`, `renamedFrom`). De CI uploadt het bij elke run als artifact `registry` (uitvoer van `scripts/sites-json.mjs`); de ingest-worker neemt dat van `main` over naar `<BUILDS_DIR>/_registry/sites.json` en werkt de sites-tabel bij. Admin- en delivery-app lezen het daar opnieuw zodra het verandert, dus een nieuwe site of een nieuw vak vraagt geen redeploy. Een verse installatie haalt bij het opstarten het nieuwste register-artifact van `main` op. In het docs-repo staat een site in `sites/<vak>/<slug>` (`home` in `sites/home`). Een nieuwe site of een nieuw vak vraagt geen Traefik-wijziging: één wildcard-router stuurt alles naar de delivery-app, die host en pad zelf toewijst. Een nieuw vak heeft alleen een DNS-record nodig (of het `*.coderius.nl`-wildcardrecord).

Een hernoemde site krijgt in `sites.js` `renamedFrom` (oude id en pad): het oude pad stuurt met een 301 door naar de start van de nieuwe site, en de oude rij in de database gaat uit. Zo werd `dvwa` in november 2026 `linux`.

`LEGACY_REDIRECTS=false` laat oude subdomeinen de site nog zelf serveren in plaats van te 301'en; gebruik dat zolang de docs-builds nog met `baseUrl: '/'` gebouwd zijn.

## Deploy (Portainer)

1. Zet DNS: een A/AAAA-record voor de apex `coderius.nl`, een wildcard `*.coderius.nl` (dekt `informatica.`, `wo.`, de oude cursus-subdomeinen en het admin-domein) en `*.preview.coderius.nl` naar de VPS. De apex valt niet onder de wildcard.
2. Maak in Portainer een stack van `compose.yml` met een `stack.env` op basis van `.env.example`.
3. Controleer: naam van het externe Traefik-netwerk (`TRAEFIK_NETWORK`), Traefik **v3** (de `HostRegexp`-syntax), en een DNS-01 certresolver (`lednsresolver`) voor de wildcard-certificaten (`coderius.nl` + `*.coderius.nl`, en `*.preview.coderius.nl`); zie §Hetzner DNS-01 hieronder.
4. Registreer de webhook op het docs-repo: `https://<admin-domein>/api/webhooks/github`, events `workflow_run`, `pull_request`, `delete`, `push`; secret = `GITHUB_WEBHOOK_SECRET`.
5. `GET /api/health` toont de status van database, builds-volume en PAT.

### Hetzner DNS-01 (wildcard preview-cert)

Het admin-domein krijgt een eigen cert via HTTP-01 (`leresolver`). De sites
draaien achter één router met een wildcard-cert voor `coderius.nl` +
`*.coderius.nl`, en de previews op `*.preview.coderius.nl`; een wildcard-cert
kan **alleen** via een DNS-01-challenge. De `docsite`- en `docspreview`-routers
in `compose.yml` vragen die certs aan bij de certresolver **`lednsresolver`**,
die je op de **externe Traefik-container** definieert (niet in deze stack).

Voorwaarden:
- De zone `coderius.nl` wordt gehost op **Hetzner DNS** (dns.hetzner.com).
- Een **Hetzner DNS Console** API-token (dns.hetzner.com → *API tokens*) — dit
  is níét een Hetzner Cloud-token.
- Een wildcard-DNS-record `*.preview.coderius.nl` dat naar de Traefik-host wijst
  (nodig om de previews te kunnen serveren; DNS-01 zelf heeft geen A-record nodig).

Voeg op de **Traefik-container** de resolver + credential toe. Via CLI-flags:

```yaml
# in de Traefik-service (de bestaande, externe Traefik):
command:
  - --certificatesresolvers.lednsresolver.acme.email=admin@coderius.nl
  - --certificatesresolvers.lednsresolver.acme.storage=/letsencrypt/acme-dns.json
  - --certificatesresolvers.lednsresolver.acme.dnschallenge=true
  - --certificatesresolvers.lednsresolver.acme.dnschallenge.provider=hetzner
environment:
  - HETZNER_API_KEY=<jouw-hetzner-dns-token>
volumes:
  - letsencrypt:/letsencrypt
```

Of via `traefik.yml` (static config):

```yaml
certificatesResolvers:
  lednsresolver:
    acme:
      email: admin@coderius.nl
      storage: /letsencrypt/acme-dns.json
      dnsChallenge:
        provider: hetzner
```

Na een Traefik-redeploy mét `HETZNER_API_KEY` haalt Traefik het wildcard-cert
op; de previews zijn dan bereikbaar op `{branch}--{vak}.preview.coderius.nl/<pad>/`.

## Database-migraties

Het schema wordt bij het opstarten aangemaakt (idempotent); ontbrekende kolommen van `0002_subjects` (`sites.subject`, `sites.path`) worden daarbij ook toegevoegd. Voor schemawijzigingen: `alembic revision --autogenerate` + `alembic upgrade head` (baseline in `backend/alembic/versions/0001_initial.py`).

## Lesmateriaal maken en bewerken

De editor opent lesmateriaal in **Bewerken**. Gewone Markdown, callouts en
uitklapbare tips/oplossingen kunnen visueel worden aangepast. **Blok toevoegen**
voegt een onderdeel bij het actieve tekstblok in; de blokken staan in groepen
(Tekst, Code, Uitleg en tips, Media, Oefeningen).

De werkbalk toont de titel van de les, of alles is opgeslagen en in welk concept
je werkt. Zeldzame acties (opslaan met omschrijving, cursusvoorbeeld, volledig
scherm) staan onder **Meer acties** (`…`). **Instellingen** opent het zijpaneel
met de tabbladen Instellingen, Suggesties en Voorbeeld. Het paneel begint dicht, onthoudt of
het open stond en is op een telefoon een schermvullende lade.

In het tabblad Instellingen staan titel, naam in menu, volgorde en beschrijving
bovenaan, de rest onder kopjes en YAML als laatste. Het zoekveld zoekt in namen
en uitleg van alle instellingen. Onbekende pagina-instellingen blijven bewaard.

Kan de pagina niet worden opgeslagen, dan staat de reden naast **Opslaan**; een
klik brengt je naar het veld, de afbeelding of de regel in de broncode.

Ondersteunde interactieve onderdelen hebben formulieren:

- Python: `CodeExercise` (startcode).
- Algorithms: `PyRunner` (code, bewerkbaarheid, aantal regels en pakketten).
- Play: `TryButton` (code en uitvoermodus).

Imports worden bij invoegen automatisch gekoppeld en zijn alleen in **Broncode**
te zien. Andere MDX-componenten en expressies blijven als bronblokken behouden,
ook wanneer je omliggende tekst bewerkt. De naam van een blok en **Bron bewerken**
verschijnen als je het blok aanwijst of er met het toetsenbord in komt; op een
aanraakscherm staan ze er altijd. **Bron bewerken** opent één blok; **Broncode** toont het volledige
bestand inclusief pagina-instellingen. Ongeldige MDX of YAML blijft beschikbaar
voor herstel in de bronweergave.

**Voorbeeld** is een statisch inhoudsvoorbeeld: code wordt hier niet uitgevoerd.
Het toont callouts, tips, tabellen en ondersteunde componentconfiguraties. Via
**Meer acties → Cursusvoorbeeld** open je een bestaande branch-build in een apart tabblad.
Afbeeldingen met openbare URLs of `/img/...` / `@site/static/...` worden waar
mogelijk tegen de betreffende site of branch-preview opgelost. Relatieve PNG-,
JPEG-, GIF- en WebP-afbeeldingen worden rechtstreeks uit de gekozen GitHub-branch
getoond, zonder op een build te wachten. Andere bronassets behouden een placeholder.

Via **Blok toevoegen → Afbeelding** kies je een lokaal bestand en alternatieve tekst.
**Uploaden en invoegen** commit de afbeelding met je eigen GitHub-account naast de
les en voegt een blijvende relatieve verwijzing in. Bestanden mogen maximaal 5 MB
zijn (PNG, JPEG, GIF of WebP; geen SVG). De bestandsnaam bevat een inhoudshash:
een bestaande afbeelding wordt niet overschreven en opnieuw uploaden van hetzelfde
bestand onder dezelfde naam maakt geen extra commit. Vanuit de gepubliceerde versie maakt de editor
automatisch een concept. Uploaden bewaart de afbeelding meteen; **sla daarna
ook de les op** om de verwijzing te bewaren. Verwijderen uit de les verwijdert het
gecommitte bestand niet automatisch. Tijdelijke `blob:`- en `data:`-afbeeldingen
blijven geblokkeerd bij opslaan; op die plek in de tekst kun je ze vervangen of
verwijderen.

### Met het toetsenbord uit de tekst

`Tab` verlaat gewone tekst. In een lijst springt `Tab` in, in een tabel gaat het
naar de volgende cel en in code voegt het een inspringing toe. Druk daar eerst op
`Escape`; de volgende `Tab` of `Shift` + `Tab` verlaat dan de tekst (in code binnen
twee seconden).

### Suggesties in de tekst

De editor kijkt de pagina na terwijl je typt en zet een dunne streep onder tekst
waar iets over te zeggen is. Klik erop, of druk op `Ctrl` + `.` met de cursor in
de tekst, voor de uitleg, een verbetering en **Negeren**. De teller in de werkbalk
opent de hele lijst in het zijpaneel; een klik op een punt brengt je naar de tekst of
de instelling. Een golvende streep betekent dat opslaan of publiceren er
echt op vastloopt; stijl en spelling houden nooit iets tegen.

| Controle | Waar |
| --- | --- |
| Schrijfstijl (`packages/shared/stijl.js` uit de docs-repo) | in de browser, web worker |
| Spelling (woordenlijsten en patronen van `cspell.json` uit de docs-repo) | in de browser, web worker; de woordenboeken (circa 1,3 MB) laden pas bij het openen van een pagina |
| Links naar pagina's en kopjes | in de browser, tegen de laatste gepubliceerde builds |
| MDX, YAML, pagina-instellingen, afbeeldingsadressen | in de browser |
| Al het andere (codeblokken, builds) | CI van het concept; de meldingen komen als suggestie in de tekst |

- Een pagina die nieuw is in een concept staat niet in de linkindex. Zo'n link heet
  daarom "nog niet te controleren" en nooit kapot.
- Een CI-melding hoort bij de versie die is gecontroleerd en schuift mee met wat je
  typt. Is de tekst zelf gewijzigd, dan verdwijnt ze (stijl en spelling) of staat ze
  in de lijst als melding uit de vorige controle.
- **Negeren** geldt voor deze gebruiker, pagina en tekst, en staat in deze browser.
  Een genegeerd woord geldt voor de hele pagina.
- Een afbeelding die niet bewaard kan worden en een instelling die niet klopt, staan
  op hun eigen plek uitgelegd en krijgen daar geen streep.
- `&regel=<n>` achter het adres van de editor opent de suggestie op die regel. Hoort
  de regel bij een instelling, dan gaat het zijpaneel open; is hij alleen in de
  broncode te zien (een import, of een pagina die niet te lezen is), dan **Broncode**.

De regels en de woordenlijst zijn een kopie uit de docs-repo; wijzig ze daar. De
herkomst staat in `frontend/src/lib/suggestions/docs/herkomst.json`.

```bash
cd frontend
npm run docs-regels             # kopie vernieuwen, uit ../../docs of DOCS_REPO
npm run docs-regels -- --check  # faalt als de docs-repo verder is
```

De spelling is niet cspell zelf, want dat heeft Node nodig. Gemeten op 181 lessen
met ingebrachte tikfouten vindt de editor 1428 van de 1449 meldingen van cspell, op
dezelfde plek. De andere 21 zijn veelgemaakte Engelse fouten die in een ander
woordenboek wel een woord zijn; die meldt alleen de CI. Op alle 1085 lessen
zonder fouten meldt de editor één woord te veel.

### Opslaan en publiceren

**Opslaan** bewaart je wijziging in een **concept**. Kies een bestaand concept
op titel, of **Nieuw concept** met een titel ("Waar gaat dit over?"). Staat de
pagina al in een open concept, dan slaat **Opslaan** (of Ctrl/Cmd+S) daar direct
in op, zonder venster en met een standaardomschrijving. Een eigen omschrijving of
een ander concept kies je via **Meer acties → Opslaan met omschrijving of in ander
concept…**. Tekst die je typt terwijl het opslaan loopt, blijft staan. Een concept
is achter de schermen altijd een branch plus een pull request
(`concept/<site>-<base36>`, door de server gemaakt), maar die woorden zie je in de
UI niet. Opslaan publiceert niet: op de conceptpagina (**Concepten**) zie je
bovenaan of je kunt publiceren en waarom niet, met daaronder **Nog te doen** en de
voorbeelden. **Publiceren** kan pas als de controle (`build`) op de nieuwste versie
geslaagd is, geen ander onderdeel mislukt is en er geen conflict is. Alleen `tekst`
(spelling en schrijfstijl) mag mislukt zijn: dat zijn suggesties, net als in de
verplichte check van de docs-repo. De server controleert dit zelf nog eens vlak voor
het publiceren.

**Nog te doen** groepeert wat de controle vond per pagina. Elk punt met een bestand
linkt naar de regel in de editor (`&regel=<nummer>`). Een kapotte link uit de buildlog
noemt alleen een route; `backend/app/github/routes.py` zoekt daar het bestand bij, met
het adres dat Docusaurus eraan geeft (`slug:`, nummers, `routeBasePath`). Past er niet
precies één bestand bij, dan staat de melding er zonder link. Alleen een fout uit een
onderdeel dat de server noemt als reden om niet te publiceren (`publish_blocked`)
krijgt het label **Eerst oplossen**; de rest is een suggestie. De losse onderdelen
van de controle staan onder **Details van de controle**. De namen van de
schrijfregels staan in `frontend/src/lib/meldingen.ts`.

Is de gepubliceerde versie intussen veranderd, dan werkt de conceptpagina het
concept automatisch bij. Wat niet overlapt wordt samengevoegd; blokken die aan
beide kanten zijn veranderd kies je per blok (jouw versie, gepubliceerde versie,
beide, of zelf aanpassen). Hetzelfde gebeurt als iemand anders tegelijk dezelfde
pagina in hetzelfde concept opslaat.

Een herstelkopie wordt per gebruiker, cursus, concept en bestand in deze browser
bewaard; bij heropenen kun je haar herstellen of de serverversie gebruiken.

**Tweede slot (handmatig):** zet op GitHub branch protection op `main` aan met de
verplichte check `build`, zodat ook buiten deze app niets ongecontroleerd op main
komt.

Extra frontendchecks:

```bash
cd frontend
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Browserchecks gebruiken gemockte API-antwoorden en schrijven niet naar GitHub.
Met `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/pad/naar/chromium` kun je een reeds
geïnstalleerde browser gebruiken. De lesfixtures in `frontend/tests/fixtures`
komen uit het Coderius-Education/docs-repo (Python hoofdstuk 1 en Algorithms,
Vind maximum, stap 6) en vallen onder dezelfde CC BY-NC 4.0-licentie als het
lesmateriaal.

## Cursus-homepages, pagina-eigenschappen en vormgeving

Een cursus heeft één rij met onderdelen: **Lessen**, **Pagina's**, **Startpagina en
vormgeving** en **Geavanceerd** (categorie-instellingen en tags). De Svelte-hoofdsite
`coderius.nl` heeft geen startpagina in deze editor. Boven de lijst met pagina's staat
een zoekveld. Klik op een pagina om hem te bekijken; dubbelklik, of druk op Enter op
de gekozen pagina, om hem te bewerken.

In het menu links staat alleen het vak van de huidige cursus open. Vakken die je zelf
opent of sluit, blijven zo. Tijdens het bewerken kun je het hele menu sluiten; ook die
keuze wordt in deze browser onthouden.

De homepage bewaart bewerkbare MDX in `src/content/homepage.mdx`. Voeg intro's,
tekstsecties, kolommen, kaarten, knoppen, afbeeldingen en scheidingslijnen toe.
Klik rechtstreeks op titels, knopteksten en inhoud om ze te bewerken. Kies nieuwe
secties uit de visuele galerij en verplaats ze met slepen of de pijltjes.
Dupliceren, verwijderen, ongedaan maken en opnieuw uitvoeren werken op de pagina.
Controleer de indeling met het mobiele voorbeeld en de licht/donker-weergave.
Alles staat in één balk boven de pagina. Houdt iets het opslaan tegen, dan staat dat
bij de sectie of het veld zelf en telt de balk de punten (**Eerst 2 punten
oplossen**); een klik brengt je erheen. Een pagina die niet getoond kan worden,
herstel je ter plekke als broncode. De vakpagina-editor werkt met dezelfde balk.
Bestaande interactieve onderdelen blijven als bronblokken behouden en werken in de echte cursusbuild. De IDE behoudt zijn
schermvullende indeling. Onbekende MDX en dynamische eigenschappen blijven intact.

Bij **Lessen** maak je met **Nieuwe map** een hoofdstuk aan. Kies de naam en
bovenliggende map; de categorie-instellingen en overzichtspagina worden automatisch
aangemaakt. Na opslaan blijft de nieuwe map geselecteerd voor **Nieuwe les**.
Les- en paginatemplates zijn visuele keuzes; de bestandsnaam wordt uit de titel
afgeleid. Het menu bij een map heeft **Mapinstellingen**, hernoemen of verplaatsen, en
verwijderen.

Pagina-instellingen bevatten de Docusaurus 3.10.1-eigenschappen voor het gekozen
paginatype, inclusief tags, SEO, menu, navigatie, inhoudsopgave en publicatie.
**Overnemen**, expliciet **Nee** en **Uitgeschakeld** zijn verschillende waarden.
Onbekende YAML-eigenschappen en opmerkingen blijven behouden; geavanceerde YAML
kan rechtstreeks worden aangepast. Gewone pagina's ondersteunen Docusaurus
`draft` en `unlisted`. De beheerde homepage gebruikt een React-omsluiting en
ondersteunt die twee vlaggen niet; gebruik daar een concept. Het vaste
homepagepad is `/`. Codevoorbeelden hebben velden voor titel, regelnummers en
markeringen. Tabs en koppen met een vast anker zijn visueel bewerkbaar.

Vormgeving toont de startpagina van het gekozen concept met directe previews
voor kleuren, lettertypen, afmetingen, koptekst en voettekst. Klik een gebied op
de pagina aan of kies een van de duidelijke categorieën. Extra instellingen staan
onder **Geavanceerd**.

Vormgeving bewaart per cursus `site-settings.json` en gegenereerde
`src/css/managed-theme.css`. Instelbaar zijn onder meer kleuren voor licht/donker,
lettertypen, afmetingen, logo's, navigatie, voettekst, mededelingen, zijmenu en
codethema. Lege velden nemen bestaande instellingen over. Navigatie en
voettekstlinks hebben formulieren; geavanceerde configuratie kan via JSON.
Een overeenkomstige, schone cursusbuild levert de effectief samengevoegde
instellingen. Bestaande CSS-waarden worden daarbij niet uit stylesheets afgeleid.
Het lokale voorbeeld toont expliciete stijlkeuzes; controleer de volledige
cursus in het branchvoorbeeld.

Opslaan gebruikt de concept-flow. Homepage-, pagina- en
metadata-assets krijgen een eigen begrensde opslaglocatie; lokale herstelkopieën
onderscheiden gebruiker, cursus, branch en inhoudstype. Vormgeving en CSS worden
samen opgeslagen, met een controle op de verwachte branchversie.

### Vereiste Docusaurus-integratie

Integreer eerst de bijbehorende wijzigingen in het docs-repository en bouw de
cursussen opnieuw, daarna de management-app. De nieuwe-site-template gebruikt
ook deze gedeelde runtime. Zie [integratie en bewaakte migratie](integrations/docusaurus/README.md)
en [uitgevoerde runtimechecks](integrations/docusaurus/VERIFICATION.md).
De patch migreert de 13 bestaande cursus-homepages met behoud van inhoud en tools.
Mermaid/wiskunde worden niet als beschikbaar aangeboden wanneer de cursusbuild
hun plugins niet heeft ingeschakeld. Blog-, vertaal-, versie- en algemeen
pluginbeheer zijn geen onderdeel van deze uitbreiding.
