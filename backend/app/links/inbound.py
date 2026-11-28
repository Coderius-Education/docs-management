"""Welke gepubliceerde pagina's linken naar een les of map? Voor de waarschuwing
bij verplaatsen en verwijderen.

Gelezen uit de gebouwde HTML van de nieuwste main-build van elke site. Een
doc-pagina draagt `docs-doc-id-<id>` op <html>; zo vinden we de route van een
bronbestand zonder Docusaurus' regels voor routes na te bouwen. Alleen het
nummervoorvoegsel verschilt per site (eigen numberPrefixParser), dus we
proberen beide vormen en houden de id die in de build bestaat.
"""

import asyncio
import posixpath
import re
from collections import OrderedDict
from pathlib import Path
from urllib.parse import urljoin, urlsplit, urlunsplit

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Site
from app.links.index import (
    MAX_BYTES,
    MAX_CACHE,
    MAX_PAGINAS,
    OVERSLAAN,
    _Pagina,
    _schoon,
    nieuwste_main_build,
    route_van,
)

# Docusaurus' standaard-numberPrefixParser.
NUMMER_RE = re.compile(r"^\d+\s*[-_.]+\s*(?=[^-_.\s])")

_cache: OrderedDict[int, dict] = OrderedDict()


def reset_cache() -> None:
    _cache.clear()


def site_url(site: Site) -> str:
    return f"https://{site.domain}/{site.path}/" if site.path else f"https://{site.domain}/"


class _Links(_Pagina):
    def __init__(self) -> None:
        super().__init__()
        self.hrefs: list[str] = []

    def handle_starttag(self, tag, attrs):
        super().handle_starttag(tag, attrs)
        if tag == "a" and self._main:
            href = dict(attrs).get("href")
            if href and not href.startswith("#"):
                self.hrefs.append(href)


def scan(root: Path) -> dict:
    """Doc-id's met hun route, en per pagina de links in <main>."""
    doc_ids: dict[str, str] = {}
    pages: list[dict] = []
    for count, bestand in enumerate(sorted(root.rglob("*.html"))):
        relatief = bestand.relative_to(root).as_posix()
        if relatief.split("/")[0] in ("assets", "img") or bestand.name in OVERSLAAN:
            continue
        if count > MAX_PAGINAS:
            break
        try:
            if bestand.stat().st_size > MAX_BYTES:
                continue
            html = bestand.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        parser = _Links()
        parser.feed(html)
        parser.close()
        if parser.doorsturen:
            continue
        route = route_van(relatief)
        if "plugin-id-default" in parser.klassen:
            for klasse in parser.klassen:
                if klasse.startswith("docs-doc-id-"):
                    doc_ids[klasse.removeprefix("docs-doc-id-")] = route
        pages.append(
            {
                "route": route,
                "index": bestand.name == "index.html",
                "title": parser.h1 or _schoon(parser.titel.split(" | ")[0]) or route,
                "hrefs": parser.hrefs,
            }
        )
    return {"doc_ids": doc_ids, "routes": {page["route"] for page in pages}, "pages": pages}


async def _scan(db: AsyncSession, site: Site) -> tuple[dict, bool] | None:
    gevonden = await nieuwste_main_build(db, site)
    if gevonden is None:
        return None
    build, root, stale = gevonden
    result = _cache.get(build.id)
    if result is None:
        result = await asyncio.to_thread(scan, root)
        _cache[build.id] = result
        while len(_cache) > MAX_CACHE:
            _cache.popitem(last=False)
    else:
        _cache.move_to_end(build.id)
    return result, stale


def _varianten(parts: list[str]) -> set[str]:
    return {"/".join(parts), "/".join(NUMMER_RE.sub("", part) for part in parts)}


def target_routes(scanned: dict, scope: str, kind: str, path: str) -> set[str]:
    stem = re.sub(r"\.mdx?$", "", path, flags=re.IGNORECASE)
    parts = [part for part in stem.split("/") if part]
    if scope == "pages":
        if kind == "folder":
            prefix = "/" + "/".join(parts)
            return {r for r in scanned["routes"] if r == prefix or r.startswith(prefix + "/")}
        if parts and parts[-1] == "index":
            parts = parts[:-1]
        route = "/" + "/".join(parts)
        return {route} if route in scanned["routes"] else set()
    doc_ids = scanned["doc_ids"]
    if kind == "folder":
        prefixes = _varianten(parts)
        return {
            route
            for doc_id, route in doc_ids.items()
            if any(doc_id.startswith(prefix + "/") for prefix in prefixes)
        }
    candidates = {
        posixpath.join(folder, name) if folder else name
        for folder in _varianten(parts[:-1])
        for name in _varianten(parts[-1:])
    }
    return {doc_ids[c] for c in candidates if c in doc_ids}


def _normaal(url: str) -> str:
    parts = urlsplit(url)
    path = parts.path.removesuffix(".html").rstrip("/")
    return urlunsplit((parts.scheme, parts.netloc, path, "", ""))


async def inbound_links(db: AsyncSession, site: Site, scope: str, kind: str, path: str) -> dict:
    own = await _scan(db, site)
    if own is None:
        return {"checked": False, "reason": "geen_build", "links": []}
    routes = target_routes(own[0], scope, kind, path)
    if not routes:
        return {"checked": False, "reason": "niet_gepubliceerd", "links": []}
    base = site_url(site).rstrip("/")
    targets = {_normaal(base + route) for route in routes}

    links: list[dict] = []
    stale = own[1]
    for source in (await db.scalars(select(Site).where(Site.enabled).order_by(Site.slug))).all():
        scanned = own if source.id == site.id else await _scan(db, source)
        if scanned is None:
            continue
        stale = stale or scanned[1]
        source_base = site_url(source).rstrip("/")
        for page in scanned[0]["pages"]:
            inside = source.id == site.id and page["route"] in routes
            if inside and kind == "page":
                continue
            route = page["route"]
            page_url = source_base + (route.rstrip("/") + "/" if page["index"] else route)
            if any(_normaal(urljoin(page_url, href)) in targets for href in page["hrefs"]):
                links.append(
                    {
                        "site": source.slug,
                        "label": source.display_name,
                        "path": page["route"],
                        "title": page["title"],
                        "inside": inside,
                    }
                )
    return {"checked": True, "stale": stale, "links": links}
