import json
import re
from pathlib import Path

import pytest
import respx
from httpx import Response

from app.github import routes
from app.github.meldingen import uit_log
from tests.helpers import make_logged_in_user

API = "https://api.github.com"
REPO = f"{API}/repos/Coderius-Education/docs"
# Uitvoer van een echte `docusaurus build` (3.10.2) met de bestanden hieronder.
LOG = (Path(__file__).parent / "fixtures" / "docusaurus-kapotte-links.log").read_text()

CONFIG = "export default { presets: [['classic', { docs: { sidebarPath: './s.ts' } }]] }"
DOCS = {
    "01-intro.md": "# Intro",
    "02-unit/03-map/04-les een.mdx": "# Les",
    "02-unit/slug.md": "---\nslug: /eigen-adres\n---\n# S",
    "02-unit/slug2.md": "---\nslug: naast\n---\n# S",
    "02-unit/05-id.md": "---\nid: anders\n---\n# S",
    "lussen/lussen.md": "# Lus",
    "FastAPI/index.mdx": "# F",
    "2021-11-versie.md": "# V",
    "café.md": "# C",
}
VERWACHT = {
    "/python/docs/intro": "01-intro.md",
    "/python/docs/unit/map/les een": "02-unit/03-map/04-les een.mdx",
    "/python/docs/eigen-adres": "02-unit/slug.md",
    "/python/docs/unit/naast": "02-unit/slug2.md",
    "/python/docs/unit/anders": "02-unit/05-id.md",
    "/python/docs/lussen/": "lussen/lussen.md",
    "/python/docs/FastAPI/": "FastAPI/index.mdx",
    "/python/docs/2021-11-versie": "2021-11-versie.md",
    "/python/docs/café": "café.md",
}


@pytest.fixture(autouse=True)
def _lege_cache():
    routes.reset_cache()
    yield
    routes.reset_cache()


def _routes(docs: dict[str, str], config: str = CONFIG, basis: str = "python") -> dict[str, str]:
    gevonden = routes.routes_van({("docs", p): t for p, t in docs.items()}, config, basis)
    return {route: bestand["path"] for route, bestand in gevonden.items()}


def test_every_page_in_a_real_build_log_is_found():
    paginas = {m["page"] for m in uit_log(LOG)}
    assert paginas == {*VERWACHT, "/python/extra/hulp", "/python/"}
    gevonden = _routes(DOCS)
    assert {p: gevonden[routes._normaal(p)] for p in VERWACHT} == VERWACHT


def test_the_base_path_and_number_prefixes_come_from_the_site_config():
    config = "docs: { routeBasePath: 'bronnen', numberPrefixParser: false, path: 'docs' }"
    assert _routes({"01-a/02-b.md": ""}, config) == {"/python/bronnen/01-a/02-b": "01-a/02-b.md"}
    op_de_root = "docs: { admonitions: { x: 1 }, routeBasePath: '/' }"
    assert _routes({"01-a.md": ""}, op_de_root, "editor") == {"/editor/a": "01-a.md"}


@pytest.mark.parametrize(
    "config",
    [
        "docs: { numberPrefixParser: eigenParser }",
        "docs: { path: 'lessen' }",
        "plugins: [['@docusaurus/plugin-content-docs', { routeBasePath: 'docs' }]]",
    ],
)
def test_a_config_we_cannot_follow_gives_no_file(config):
    assert _routes({"a.md": ""}, config) == {}


def test_two_files_on_one_route_give_no_file():
    assert _routes({"01-a.md": "", "02-a.md": "", "b.md": ""}) == {"/python/docs/b": "b.md"}


def test_broken_frontmatter_gives_no_file():
    assert _routes({"a.md": "---\nslug: [\n---\n"}) == {}


def _mock_github(docs: dict[str, str], *, graphql: Response | None = None):
    wortel = "sites/informatica/python"
    bestanden = {
        f"{wortel}/docusaurus.config.ts": CONFIG,
        **{f"{wortel}/docs/{pad}": tekst for pad, tekst in docs.items()},
        f"{wortel}/docs/_deel.md": "",
        f"{wortel}/src/pages/extra/hulp.md": "# P",
        f"{wortel}/src/pages/index.js": "",
        "sites/informatica/web/docs/01-intro.md": "# Andere site",
    }
    respx.get(f"{REPO}/pulls/9").mock(
        return_value=Response(200, json={"head": {"sha": "head", "ref": "concept/x"}})
    )
    run = {
        "id": 2,
        "name": "build (python)",
        "status": "completed",
        "conclusion": "failure",
        "output": {"annotations_count": 0},
    }
    respx.get(f"{REPO}/commits/head/check-runs").mock(
        return_value=Response(200, json={"check_runs": [run]})
    )
    respx.get(f"{REPO}/actions/jobs/2/logs").mock(return_value=Response(200, text=LOG))
    respx.get(f"{REPO}/git/trees/head").mock(
        return_value=Response(
            200, json={"tree": [{"path": pad, "type": "blob"} for pad in bestanden]}
        )
    )

    def antwoord(request):
        vraag = json.loads(request.content)["query"]
        velden = re.findall(r'(f\d+): object\(expression: ("(?:[^"\\]|\\.)*")\)', vraag)
        assert velden
        repo = {}
        for naam, expressie in velden:
            sha, pad = json.loads(expressie).split(":", 1)
            assert sha == "head"
            repo[naam] = {"text": bestanden[pad]}
        return Response(200, json={"data": {"repository": repo}})

    return respx.post(f"{API}/graphql").mock(
        **({"return_value": graphql} if graphql else {"side_effect": antwoord})
    )


async def _meldingen(api_client) -> list[dict]:
    resp = await api_client.get("/api/concepts/9/meldingen")
    assert resp.status_code == 200, resp.text
    return resp.json()["meldingen"]


@respx.mock
async def test_broken_links_get_the_file_the_route_belongs_to(api_client):
    await make_logged_in_user(api_client)
    graphql = _mock_github(DOCS)
    meldingen = await _meldingen(api_client)
    per_pagina = {m["page"]: m["file"] for m in meldingen}
    assert per_pagina == {
        **{p: {"site": "python", "scope": "docs", "path": pad} for p, pad in VERWACHT.items()},
        "/python/extra/hulp": {"site": "python", "scope": "pages", "path": "extra/hulp.md"},
        # De voorpagina is geen Markdown: de melding blijft, zonder bestand.
        "/python/": None,
    }
    assert len(meldingen) == 21
    await _meldingen(api_client)
    assert graphql.call_count == 1


@pytest.mark.parametrize(
    "antwoord",
    [
        Response(502, json={"message": "stuk"}),
        Response(200, json={"data": None, "errors": [{"message": "x"}]}),
    ],
)
@respx.mock
async def test_unreadable_files_leave_the_findings_without_a_link(api_client, antwoord):
    await make_logged_in_user(api_client)
    _mock_github(DOCS, graphql=antwoord)
    meldingen = await _meldingen(api_client)
    assert len(meldingen) == 21
    assert all(m["file"] is None and m["page"] for m in meldingen)
