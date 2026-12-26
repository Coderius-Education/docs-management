"""Van een route in de buildlog (`/python/docs/unit/les`) naar het bronbestand.

Docusaurus noemt bij een kapotte link alleen de route. Veel lessen hebben een
eigen adres (`slug:`), dus we rekenen de route van elk bestand uit de frontmatter
van de gecontroleerde versie uit, volgens de regels van plugin-content-docs.
Past er niet precies één bestand bij, dan geven we geen bestand.
"""

import asyncio
import json
import logging
import posixpath
import re
from collections import OrderedDict
from urllib.parse import unquote

import httpx
import yaml
from fastapi import HTTPException

from app.authoring.content import FRONTMATTER_RE
from app.config import get_registry, get_settings, site_dir
from app.github.client import GitHubClient, repo_path

log = logging.getLogger(__name__)

PER_VRAAG = 100
MAX_CACHE = 16

# Docusaurus' standaard-numberPrefixParser: een datum of versie is geen nummer.
GEEN_NUMMER_RE = re.compile(r"^\d+[-_.]\d+")
NUMMER_RE = re.compile(r"^\d+\s*[-_.]+\s*(?=[^-_.\s])")
WORTELS = {"docs": "docs", "pages": "src/pages"}

_cache: OrderedDict[tuple[str, str], dict[str, dict]] = OrderedDict()


def reset_cache() -> None:
    _cache.clear()


def _docs_blok(config: str) -> str:
    """Het `docs: {…}`-blok van de preset; losse docs-plugins tellen niet mee."""
    start = re.search(r"\bdocs:\s*\{", config)
    if not start:
        return ""
    diepte = 0
    for i in range(start.end() - 1, len(config)):
        diepte += {"{": 1, "}": -1}.get(config[i], 0)
        if diepte == 0:
            return config[start.start() : i + 1]
    return ""


def _zonder_nummer(deel: str) -> str:
    return deel if GEEN_NUMMER_RE.match(deel) else NUMMER_RE.sub("", deel)


def _frontmatter(tekst: str) -> dict | None:
    match = FRONTMATTER_RE.match(tekst)
    try:
        waarde = yaml.safe_load(match.group(1)) if match else {}
    except yaml.YAMLError:
        return None
    return waarde if isinstance(waarde, dict) else {}


def _docs_slug(pad: str, matter: dict, nummers_weg: bool) -> str:
    kaal = _zonder_nummer if nummers_weg else str
    map_, bestand = posixpath.split(posixpath.splitext(pad)[0])
    mappen = [deel for deel in map_.split("/") if deel]
    basis = "/" + "/".join(kaal(deel) for deel in mappen)
    slug = matter.get("slug")
    if slug:
        return posixpath.join(basis, str(slug))
    if bestand.lower() in {"index", "readme", *(deel.lower() for deel in mappen[-1:])}:
        return basis
    return posixpath.join(basis, str(matter.get("id") or kaal(bestand)))


def _pagina_slug(pad: str, matter: dict) -> str:
    if matter.get("slug"):
        return str(matter["slug"])
    stam = posixpath.splitext(pad)[0]
    return stam.removesuffix("index") if posixpath.basename(stam) == "index" else stam


def _normaal(route: str) -> str:
    return posixpath.normpath("/" + unquote(route).strip("/"))


def routes_van(teksten: dict[tuple[str, str], str], config: str, basis: str) -> dict[str, dict]:
    """Route -> {scope, path}, voor bestanden `(scope, pad) -> tekst` van één site."""
    blok = _docs_blok(config)
    match = re.search(r"\brouteBasePath:\s*['\"]([^'\"]*)['\"]", blok)
    docs_basis = match.group(1) if match else "docs"
    nummers = re.search(r"\bnumberPrefixParser:\s*(\w+)", blok)
    map_ = re.search(r"\bpath:\s*['\"]([^'\"]*)['\"]", blok)
    # Een eigen parser of een andere map is hier niet na te rekenen.
    docs_bekend = (
        bool(blok)
        and (not map_ or map_[1].strip("./") == "docs")
        and (not nummers or nummers[1] == "false")
    )

    routes: dict[str, list[dict]] = {}
    for (scope, pad), tekst in teksten.items():
        matter = _frontmatter(tekst)
        if matter is None or (scope == "docs" and not docs_bekend):
            continue
        slug = (
            f"{docs_basis}/{_docs_slug(pad, matter, nummers is None)}"
            if scope == "docs"
            else _pagina_slug(pad, matter)
        )
        routes.setdefault(_normaal(f"{basis}/{slug}"), []).append({"scope": scope, "path": pad})
    return {route: gevonden[0] for route, gevonden in routes.items() if len(gevonden) == 1}


def _bronbestand(pad: str, wortel: str) -> tuple[str, str] | None:
    for scope, map_ in WORTELS.items():
        rel = pad.removeprefix(f"{wortel}/{map_}/")
        if rel != pad and re.search(r"\.mdx?$", rel, re.IGNORECASE):
            # Docusaurus bouwt niets met een _ ervoor.
            if any(deel.startswith("_") for deel in rel.split("/")):
                return None
            return scope, rel
    return None


async def _teksten(client: GitHubClient, sha: str, paden: list[str]) -> dict[str, str]:
    """De inhoud van veel bestanden in weinig verzoeken; dat kan alleen met GraphQL."""
    eigenaar, naam = get_settings().repo_full.split("/")

    async def lees(deel: list[str]) -> dict[str, str]:
        velden = " ".join(
            f"f{i}: object(expression: {json.dumps(f'{sha}:{pad}')}) {{ ... on Blob {{ text }} }}"
            for i, pad in enumerate(deel)
        )
        antwoord = await client.post(
            "/graphql",
            json={
                "query": "query($o: String!, $n: String!) "
                f"{{ repository(owner: $o, name: $n) {{ {velden} }} }}",
                "variables": {"o": eigenaar, "n": naam},
            },
        )
        repo = (antwoord.get("data") or {}).get("repository")
        if repo is None:
            raise HTTPException(502, "GitHub: bestanden niet gelezen")
        blobs = {pad: repo.get(f"f{i}") or {} for i, pad in enumerate(deel)}
        return {pad: blob["text"] for pad, blob in blobs.items() if blob.get("text") is not None}

    delen = [paden[i : i + PER_VRAAG] for i in range(0, len(paden), PER_VRAAG)]
    gelezen = await asyncio.gather(*(lees(deel) for deel in delen))
    return {pad: tekst for deel in gelezen for pad, tekst in deel.items()}


async def _site_routes(client: GitHubClient, site: str, sha: str) -> dict[str, dict]:
    wortel = site_dir(site)
    tree = await client.get(repo_path(f"/git/trees/{sha}"), params={"recursive": "1"})
    paden = [item["path"] for item in tree["tree"] if item["type"] == "blob"]
    bronnen = {pad: bron for pad in paden if (bron := _bronbestand(pad, wortel))}
    config = [pad for pad in paden if re.fullmatch(rf"{wortel}/docusaurus\.config\.\w+", pad)]
    if tree.get("truncated") or len(config) != 1:
        return {}
    teksten = await _teksten(client, sha, [*config, *bronnen])
    return routes_van(
        {bron: teksten[pad] for pad, bron in bronnen.items() if pad in teksten},
        teksten.get(config[0], ""),
        get_registry().sites[site]["path"],
    )


async def bestand_bij_route(
    client: GitHubClient, site: str, sha: str, routes: set[str]
) -> dict[str, dict]:
    """De routes waar precies één bronbestand bij hoort, met dat bestand."""
    if site not in get_registry().sites:
        return {}
    sleutel = (site, sha)
    if sleutel not in _cache:
        try:
            _cache[sleutel] = await _site_routes(client, site, sha)
        except (HTTPException, httpx.HTTPError) as exc:
            # De melding zelf blijft staan, alleen zonder link naar de editor.
            log.warning("Routes van %s op %s niet gelezen: %s", site, sha[:12], exc)
            return {}
        while len(_cache) > MAX_CACHE:
            _cache.popitem(last=False)
    bekend = _cache[sleutel]
    return {
        route: {"site": site, **bekend[_normaal(route)]}
        for route in routes
        if _normaal(route) in bekend
    }
