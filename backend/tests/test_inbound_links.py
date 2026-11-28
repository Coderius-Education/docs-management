from datetime import UTC, datetime

from sqlalchemy import select

from app.db.models import Build, BuildStatus, Site
from app.db.session import get_sessionmaker
from app.links import inbound
from tests.helpers import make_logged_in_user


def _doc(doc_id: str, title: str, body: str = "", plugin: str = "default") -> str:
    return (
        f'<html class="plugin-docs plugin-id-{plugin} docs-doc-page docs-doc-id-{doc_id}">'
        f"<head><title>{title} | X</title></head>"
        '<body><nav><a href="/python/docs/unit/01-les">menu</a></nav>'
        f"<main><h1>{title}</h1>{body}</main></body></html>"
    )


async def _build(builds_dir, site: str, files: dict[str, str]) -> None:
    sha = (site * 40)[:40]
    target = builds_dir / site / "main" / sha[:12]
    for path, html in {"index.html": "<html><main></main></html>", **files}.items():
        (target / path).parent.mkdir(parents=True, exist_ok=True)
        (target / path).write_text(html)
    async with get_sessionmaker()() as db:
        site_id = await db.scalar(select(Site.id).where(Site.slug == site))
        db.add(
            Build(
                site_id=site_id,
                branch="main",
                branch_slug="main",
                head_sha=sha,
                run_id=abs(hash(site)) % 10**8,
                status=BuildStatus.ready,
                path=str(target),
                created_at=datetime.now(UTC),
            )
        )
        await db.commit()


async def _sites(builds_dir) -> None:
    inbound.reset_cache()
    await _build(
        builds_dir,
        "python",
        {
            "docs/unit/01-les.html": _doc("unit/01-les", "Lijsten", '<a href="#boven">zelf</a>'),
            "docs/unit/02-meer.html": _doc(
                "unit/02-meer", "Meer", '<a href="/python/docs/unit/01-les#stap">terug</a>'
            ),
            "docs/basis/les.html": _doc("basis/les", "Basis"),
            "docs/intro.html": _doc(
                "intro",
                "Intro",
                '<a href="/python/docs/unit/01-les">lijsten</a><a href="./basis/les">basis</a>',
            ),
            "docs/robot.html": _doc("intro", "Ander plugin", "", plugin="golfbot"),
            "over.html": '<html class="mdx-page"><main><h1>Over</h1></main></html>',
        },
    )
    await _build(
        builds_dir,
        "web",
        {
            "docs/html.html": _doc(
                "html",
                "HTML",
                '<a href="https://informatica.coderius.nl/python/docs/unit/01-les/">py</a>'
                '<a href="https://informatica.coderius.nl/python/over">over</a>',
            ),
        },
    )


async def _inbound(api_client, **params):
    await make_logged_in_user(api_client)
    resp = await api_client.get("/api/sites/python/inbound-links", params=params)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _sources(result) -> list[tuple[str, str, bool]]:
    return sorted((link["site"], link["path"], link["inside"]) for link in result["links"])


async def test_links_to_a_page_come_from_its_own_and_other_sites(api_client, builds_dir):
    await _sites(builds_dir)
    result = await _inbound(api_client, scope="docs", kind="page", path="unit/01-les.md")
    assert result["checked"] is True
    assert _sources(result) == [
        ("python", "/docs/intro", False),
        ("python", "/docs/unit/02-meer", False),
        ("web", "/docs/html", False),
    ]
    assert {link["title"] for link in result["links"]} == {"Intro", "Meer", "HTML"}


async def test_a_number_prefix_stripped_by_docusaurus_still_matches(api_client, builds_dir):
    await _sites(builds_dir)
    result = await _inbound(api_client, scope="docs", kind="page", path="03-basis/02-les.mdx")
    assert _sources(result) == [("python", "/docs/intro", False)]


async def test_links_into_a_folder_mark_sources_inside_it(api_client, builds_dir):
    await _sites(builds_dir)
    result = await _inbound(api_client, scope="docs", kind="folder", path="unit")
    assert _sources(result) == [
        ("python", "/docs/intro", False),
        ("python", "/docs/unit/02-meer", True),
        ("web", "/docs/html", False),
    ]


async def test_pages_outside_docs_match_by_route(api_client, builds_dir):
    await _sites(builds_dir)
    result = await _inbound(api_client, scope="pages", kind="page", path="over.md")
    assert _sources(result) == [("web", "/docs/html", False)]


async def test_an_unpublished_page_cannot_be_checked(api_client, builds_dir):
    await _sites(builds_dir)
    result = await _inbound(api_client, scope="docs", kind="page", path="nieuw.md")
    assert result == {"checked": False, "reason": "niet_gepubliceerd", "links": []}


async def test_without_a_build_nothing_can_be_checked(api_client, builds_dir):
    inbound.reset_cache()
    result = await _inbound(api_client, scope="docs", kind="page", path="intro.md")
    assert result == {"checked": False, "reason": "geen_build", "links": []}
