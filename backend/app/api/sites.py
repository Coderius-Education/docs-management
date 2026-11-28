"""Sites- en content-endpoints: lijst, boom, pagina lezen/schrijven, aanmaken."""

import re
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUser, require_csrf, user_github_token
from app.authoring.content import validate_content
from app.authoring.effective import read_effective_settings
from app.authoring.homepage import read_homepage, save_homepage
from app.authoring.settings import capabilities, read_settings, save_settings
from app.authoring.vakpagina import (
    read_vak_image,
    read_vakpagina,
    save_vakpagina,
    write_vak_image,
)
from app.config import get_registry, get_settings, register_site_subject, site_dir_for
from app.db.models import Site
from app.db.session import get_db
from app.github.assets import MAX_IMAGE_BYTES, read_image, write_image
from app.github.client import GitHubClient, repo_path
from app.github.commits import multi_file_commit
from app.github.contents import (
    ContentScope,
    get_file_text,
    get_tree,
    read_page,
    safe_page_path,
    write_page,
)
from app.github.merge import hunks, merge_text
from app.github.pulls import create_branch, create_pr, new_site_branch
from app.scaffold.site_template import (
    CURRICULUM_TS,
    HUISSTIJL_JS,
    README_MD,
    add_course_to_curriculum,
    add_course_to_huisstijl,
    add_course_to_readme,
    add_site_to_sites_js,
    add_subject_themes,
    add_subject_to_sites_js,
    scaffold_files,
    subject_themes,
)

router = APIRouter(prefix="/sites", tags=["sites"])

SLUG_RE = re.compile(r"^[a-z][a-z0-9-]*$")


async def valid_site(
    site: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Site:
    found = await db.scalar(select(Site).where(Site.slug == site, Site.enabled))
    if found is None:
        raise HTTPException(status_code=404, detail="Onbekende site")
    return found


def _site_url(site: Site) -> str:
    return f"https://{site.domain}/{site.path}/" if site.path else f"https://{site.domain}/"


async def _sync_unpublished_sites(db: AsyncSession, client: GitHubClient) -> None:
    """Een site die nog niet in het register staat, bestaat alleen op zijn branch
    `nieuwe-site-<slug>`. Is die PR gesloten zonder publiceren, dan verdwijnt de
    site uit het beheer (anders start een concept vanaf main zonder de site);
    wordt hij heropend, dan komt de site terug."""
    registry = get_registry().sites
    renamed = {old["slug"] for entry in registry.values() for old in entry.get("renamed_from", [])}
    org = get_settings().github_org
    changed = False
    for site in (await db.scalars(select(Site))).all():
        if site.slug in registry or site.slug in renamed:
            continue
        try:
            prs = await client.get(
                repo_path("/pulls"),
                params={"head": f"{org}:{new_site_branch(site.slug)}", "state": "all"},
            )
        except HTTPException:
            continue
        alive = any(pr["state"] == "open" or pr.get("merged_at") for pr in prs)
        if site.enabled != alive:
            site.enabled = alive
            changed = True
    if changed:
        await db.commit()


@router.get("")
async def list_sites(
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[dict]:
    await _sync_unpublished_sites(db, GitHubClient(user_github_token(user)))
    sites = (await db.scalars(select(Site).where(Site.enabled).order_by(Site.slug))).all()
    return [
        {
            "slug": s.slug,
            "domain": s.domain,
            "display_name": s.display_name,
            "subject": s.subject,
            "path": s.path,
            "url": _site_url(s),
        }
        for s in sites
    ]


subjects_router = APIRouter(prefix="/subjects", tags=["sites"])


@subjects_router.get("")
async def list_subjects(user: CurrentUser) -> list[dict]:
    settings = get_settings()
    return [
        {"slug": slug, "display_name": s["display_name"], "domain": settings.localize(s["domain"])}
        for slug, s in get_registry().subjects.items()
    ]


class VakpaginaWrite(BaseModel):
    branch: str
    expected_head: str
    message: str
    document: dict


@subjects_router.get("/{vak}/pagina")
async def get_vakpagina(user: CurrentUser, vak: str, ref: str = "main") -> dict:
    """De vakpagina op een concept (of main); `document: null` = standaardpagina."""
    return await read_vakpagina(GitHubClient(user_github_token(user)), vak, ref)


@subjects_router.put("/{vak}/pagina", dependencies=[Depends(require_csrf)])
async def update_vakpagina(payload: VakpaginaWrite, user: CurrentUser, vak: str) -> dict:
    if payload.branch == "main":
        raise HTTPException(status_code=400, detail="Rechtstreeks naar main schrijven mag niet")
    return await save_vakpagina(
        GitHubClient(user_github_token(user)),
        vak,
        payload.branch,
        payload.expected_head,
        payload.message,
        payload.document,
    )


@subjects_router.post("/{vak}/pagina/afbeeldingen", dependencies=[Depends(require_csrf)])
async def upload_vak_image(
    user: CurrentUser,
    vak: str,
    branch: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
) -> dict:
    if branch == "main":
        raise HTTPException(status_code=400, detail="Rechtstreeks naar main schrijven mag niet")
    content = await file.read(MAX_IMAGE_BYTES + 1)
    client = GitHubClient(user_github_token(user))
    return await write_vak_image(client, vak, branch, file.filename or "", content)


@subjects_router.get("/{vak}/pagina/afbeeldingen/{name}")
async def preview_vak_image(user: CurrentUser, vak: str, name: str, ref: str = "main") -> Response:
    content, media_type = await read_vak_image(
        GitHubClient(user_github_token(user)), vak, name, ref
    )
    return Response(
        content,
        media_type=media_type,
        headers={"Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff"},
    )


class NewSubject(BaseModel):
    slug: str
    display_name: str
    domain: str


class SiteCreate(BaseModel):
    slug: str
    display_name: str
    title: str
    tagline: str = ""
    # Vak waaronder de site komt; of een nieuw vak via `new_subject`.
    subject: str = ""
    new_subject: NewSubject | None = None
    # URL-segment onder het vak-domein; standaard de slug.
    path: str = ""


@router.post("", dependencies=[Depends(require_csrf)])
async def create_site(
    payload: SiteCreate,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> dict:
    """Maakt een nieuwe docs-site aan via een PR in het docs-repo met de
    gescaffolde Docusaurus-site en de registry-entry (packages/shared/sites.js),
    plus een DB-rij zodat de site meteen in de UI verschijnt voor content-bewerking.

    Na de merge brengt de CI het register als artifact mee en neemt de
    ingest-worker het over: geen redeploy, en één wildcard-router dekt elk
    vak-domein."""
    slug = payload.slug.strip().lower()
    path = (payload.path or slug).strip().lower().strip("/")
    title = payload.title.strip()
    display_name = payload.display_name.strip()
    tagline = payload.tagline.strip()
    new_subject = payload.new_subject
    subject = (new_subject.slug if new_subject else payload.subject).strip().lower()

    if not SLUG_RE.match(slug) or not SLUG_RE.match(path):
        raise HTTPException(
            status_code=400,
            detail="Slug en pad mogen alleen kleine letters, cijfers en koppeltekens bevatten",
        )
    if not title or not display_name:
        raise HTTPException(status_code=400, detail="Titel en weergavenaam zijn verplicht")
    if not SLUG_RE.match(subject):
        raise HTTPException(status_code=400, detail="Kies een vak")
    subjects = get_registry().subjects
    if new_subject:
        if subject in subjects:
            raise HTTPException(status_code=409, detail=f"Vak '{subject}' bestaat al")
        subject_domain = new_subject.domain.strip().lower()
        subject_name = new_subject.display_name.strip()
        if "." not in subject_domain or not subject_name:
            raise HTTPException(status_code=400, detail="Geef het nieuwe vak een naam en domein")
    elif subject not in subjects:
        raise HTTPException(status_code=400, detail=f"Onbekend vak '{subject}'")
    else:
        subject_domain = subjects[subject]["domain"]

    existing = (await db.scalars(select(Site))).all()
    # Een rij van een eerder voorstel dat zonder publiceren is gesloten, mag
    # opnieuw: die site bestaat nergens anders dan in deze tabel.
    abandoned = next(
        (
            s
            for s in existing
            if s.slug == slug and not s.enabled and slug not in get_registry().sites
        ),
        None,
    )
    existing = [s for s in existing if s is not abandoned]
    if any(s.slug == slug for s in existing):
        raise HTTPException(status_code=409, detail=f"Site '{slug}' bestaat al")
    if any(s.subject == subject and s.path == path for s in existing):
        raise HTTPException(
            status_code=409, detail=f"Pad '/{path}/' is al in gebruik binnen dit vak"
        )

    settings = get_settings()
    client = GitHubClient(user_github_token(user))
    branch = new_site_branch(slug)
    description = tagline or f"Leermateriaal: {title}"
    origin = f"https://{subject_domain}"

    # 0) Eerst alles lezen en uitrekenen, nog zonder iets te schrijven: een
    #    register dat anders is opgebouwd faalt hier, niet halverwege.
    sites_js = await get_file_text(client, SITES_JS, "main")
    huisstijl_js = await get_file_text(client, HUISSTIJL_JS, "main")
    curriculum_ts = await get_file_text(client, CURRICULUM_TS, "main")
    readme = await get_file_text(client, README_MD, "main")
    try:
        if new_subject:
            sites_js = add_subject_to_sites_js(sites_js, subject, subject_domain, subject_name)
        themes = subject_themes(curriculum_ts, subject)
        if not themes:
            vak_name = subject_name if new_subject else subjects[subject]["display_name"]
            curriculum_ts = add_subject_themes(curriculum_ts, subject, vak_name)
            themes = [vak_name]
        docs_files = scaffold_files(slug, title, tagline, description, subject=subject)
        docs_files[SITES_JS] = add_site_to_sites_js(
            sites_js, slug, subject, path, display_name, description
        ).encode("utf-8")
        docs_files[HUISSTIJL_JS] = add_course_to_huisstijl(huisstijl_js, slug, display_name).encode(
            "utf-8"
        )
        docs_files[CURRICULUM_TS] = add_course_to_curriculum(
            curriculum_ts, slug, themes[0], subject
        ).encode("utf-8")
        docs_files[README_MD] = add_course_to_readme(
            readme, site_dir_for(subject, slug), display_name, f"{origin}/{path}/", description
        ).encode("utf-8")
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    # 1) docs-repo: scaffold + registers in één voorstel. De workflow
    #    nieuwe-site.yml maakt er de lockfile, de huisstijl en de opmaak bij.
    await _ensure_branch(client, branch)
    await multi_file_commit(client, branch, f"Nieuwe site '{slug}' toevoegen", add=docs_files)
    docs_pr = await _ensure_pr(
        client,
        branch,
        f"Nieuwe site: {display_name}",
        _docs_pr_body(slug, subject, path, display_name, subject_domain),
    )

    # 2) DB-rij zodat de site meteen zichtbaar/bewerkbaar is in de UI.
    if abandoned is not None:
        await db.delete(abandoned)
        await db.flush()
    db.add(
        Site(
            slug=slug,
            domain=settings.localize(subject_domain),
            display_name=display_name,
            subject=subject,
            path=path,
            enabled=True,
        )
    )
    await db.commit()
    register_site_subject(slug, subject)

    steps = [
        "Wacht tot de workflow 'Nieuwe site afmaken' het docs-voorstel heeft "
        "aangevuld (lockfile, huisstijl) en 'Build sites' groen is.",
        f"Publiceer het voorstel: {docs_pr.get('html_url')}. Na de build op main "
        "neemt het beheer het register vanzelf over.",
        f"Zet niveau, klas, thema en de raakvlakken met het examenprogramma van de "
        f"kaart goed in {CURRICULUM_TS}, en kies "
        f"eventueel een eigen glyph in {HUISSTIJL_JS}.",
    ]
    if new_subject:
        steps.insert(
            2,
            f"Zorg dat {subject_domain} naar de server wijst (DNS-record, of het "
            "*.coderius.nl-wildcardrecord).",
        )
    return {
        "slug": slug,
        "url": f"{origin}/{path}/",
        "docs_pr": docs_pr.get("html_url"),
        "manual_steps": steps,
    }


async def _ensure_branch(client: GitHubClient, branch: str) -> None:
    """Maakt de branch, of hergebruikt hem bij een nieuwe poging."""
    try:
        await client.get(repo_path(f"/git/ref/heads/{branch}"))
    except HTTPException as exc:
        if exc.status_code != 404:
            raise
        await create_branch(client, branch)


async def _ensure_pr(client: GitHubClient, branch: str, title: str, body: str) -> dict:
    """Opent de PR, of geeft de open PR van deze branch terug bij een nieuwe poging."""
    org = get_settings().github_org
    open_prs = await client.get(
        repo_path("/pulls"), params={"head": f"{org}:{branch}", "state": "open"}
    )
    if open_prs:
        return {"html_url": open_prs[0].get("html_url"), "number": open_prs[0].get("number")}
    return await create_pr(client, branch, title, body)


SITES_JS = "packages/shared/sites.js"


def _docs_pr_body(slug: str, subject: str, path: str, display_name: str, domain: str) -> str:
    return (
        f"Scaffold voor de nieuwe site **{display_name}** (`{site_dir_for(subject, slug)}`), "
        f"bedoeld voor https://{domain}/{path}/.\n\n"
        "Bevat de minimale Docusaurus-bestanden, de docentenhandleiding, en een "
        "entry in `packages/shared/sites.js`, de huisstijl en de homepagekaart.\n\n"
        "> De workflow *Nieuwe site afmaken* zet er de regel in `pnpm-lock.yaml` en "
        "de gegenereerde huisstijl bij, en start daarna *Build sites*."
    )


@router.get("/{site}/tree")
async def site_tree(
    user: CurrentUser,
    site_obj: Annotated[Site, Depends(valid_site)],
    ref: str = "main",
    scope: ContentScope = "docs",
) -> list[dict]:
    client = GitHubClient(user_github_token(user))
    return await get_tree(client, site_obj.slug, ref, scope)


@router.get("/{site}/page")
async def site_page(
    user: CurrentUser,
    site_obj: Annotated[Site, Depends(valid_site)],
    path: str,
    ref: str = "main",
    scope: ContentScope = "docs",
) -> dict:
    client = GitHubClient(user_github_token(user))
    return await read_page(client, site_obj.slug, path, ref, scope)


class PageWrite(BaseModel):
    scope: ContentScope = "docs"
    path: str
    branch: str
    content: str
    message: str
    sha: str | None = None  # verplicht bij update; None bij nieuwe pagina
    # De tekst die de editor laadde. Bij een 409 (iemand anders sloeg intussen
    # hetzelfde bestand op) voegt de server dan zelf samen.
    base_text: str | None = None


class PageRename(BaseModel):
    scope: ContentScope = "docs"
    expected_head: str | None = None
    old_path: str
    new_path: str
    branch: str
    content: str  # huidige inhoud (gaat mee naar het nieuwe pad)
    message: str


@router.put("/{site}/page", dependencies=[Depends(require_csrf)])
async def save_page(
    payload: PageWrite,
    user: CurrentUser,
    site_obj: Annotated[Site, Depends(valid_site)],
) -> dict:
    if payload.branch == "main":
        raise HTTPException(status_code=400, detail="Rechtstreeks naar main schrijven mag niet")
    client = GitHubClient(user_github_token(user))
    try:
        return await write_page(
            client,
            site_obj.slug,
            payload.path,
            payload.branch,
            payload.content,
            payload.message,
            payload.sha,
            payload.scope,
        )
    except HTTPException as exc:
        if exc.status_code != 409 or payload.base_text is None or payload.sha is None:
            raise
    return await _merge_and_save(client, site_obj.slug, payload)


async def _merge_and_save(client: GitHubClient, site: str, payload: "PageWrite") -> dict:
    """3-weg: base = geladen tekst, ours = editortekst, theirs = huidige versie."""
    current = await read_page(client, site, payload.path, payload.branch, payload.scope)
    merged, segments = merge_text(payload.base_text, payload.content, current["content"])
    if merged is None:
        raise HTTPException(
            409,
            detail={
                "message": "Iemand anders heeft deze pagina in hetzelfde concept gewijzigd. "
                "Kies per blok welke tekst blijft.",
                "conflict": {
                    "file": payload.path,
                    "segments": segments,
                    "hunks": hunks(segments),
                    "current_sha": current["sha"],
                    "current_content": current["content"],
                },
            },
        )
    result = await write_page(
        client,
        site,
        payload.path,
        payload.branch,
        merged,
        payload.message,
        current["sha"],
        payload.scope,
    )
    return {**result, "merged": True, "content": merged}


@router.post("/{site}/page/rename", dependencies=[Depends(require_csrf)])
async def rename_page(
    payload: PageRename,
    user: CurrentUser,
    site_obj: Annotated[Site, Depends(valid_site)],
) -> dict:
    if payload.branch == "main":
        raise HTTPException(status_code=400, detail="Rechtstreeks naar main schrijven mag niet")
    old_full = safe_page_path(site_obj.slug, payload.old_path, payload.scope)
    new_full = safe_page_path(site_obj.slug, payload.new_path, payload.scope)
    validate_content(payload.scope, payload.new_path, payload.content)
    client = GitHubClient(user_github_token(user))
    sha = await multi_file_commit(
        client,
        payload.branch,
        payload.message,
        add={new_full: payload.content.encode("utf-8")},
        delete=[old_full],
        expected_head=payload.expected_head,
    )
    return {"commit_sha": sha}


@router.post("/{site}/assets", dependencies=[Depends(require_csrf)])
async def upload_asset(
    user: CurrentUser,
    site_obj: Annotated[Site, Depends(valid_site)],
    branch: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
    directory: Annotated[str, Form()] = "",
    scope: Annotated[ContentScope, Form()] = "docs",
) -> dict:
    """Commit een afbeelding naast de les, zonder bestaande bestanden te overschrijven."""
    if branch == "main":
        raise HTTPException(status_code=400, detail="Rechtstreeks naar main schrijven mag niet")
    content = await file.read(MAX_IMAGE_BYTES + 1)
    client = GitHubClient(user_github_token(user))
    return await write_image(
        client, site_obj.slug, directory, file.filename or "", branch, content, scope
    )


@router.get("/{site}/assets")
async def preview_asset(
    user: CurrentUser,
    site_obj: Annotated[Site, Depends(valid_site)],
    path: str,
    ref: str = "main",
    scope: ContentScope = "docs",
) -> Response:
    client = GitHubClient(user_github_token(user))
    content, media_type = await read_image(client, site_obj.slug, path, ref, scope)
    return Response(
        content,
        media_type=media_type,
        headers={
            "Cache-Control": "private, no-cache",
            "X-Content-Type-Options": "nosniff",
        },
    )


class SettingsWrite(BaseModel):
    branch: str
    expected_head: str
    settings: dict
    message: str


@router.get("/{site}/settings")
async def site_settings(
    user: CurrentUser,
    site_obj: Annotated[Site, Depends(valid_site)],
    db: Annotated[AsyncSession, Depends(get_db)],
    ref: str = "main",
) -> dict:
    result = await read_settings(GitHubClient(user_github_token(user)), site_obj.slug, ref)
    effective = await read_effective_settings(db, site_obj, ref, result["head_sha"])
    if effective is not None:
        result["effective"] = effective
    return result


@router.put("/{site}/settings", dependencies=[Depends(require_csrf)])
async def update_settings(
    payload: SettingsWrite, user: CurrentUser, site_obj: Annotated[Site, Depends(valid_site)]
) -> dict:
    return await save_settings(
        GitHubClient(user_github_token(user)),
        site_obj.slug,
        payload.branch,
        payload.expected_head,
        payload.settings,
        payload.message,
    )


class HomepageWrite(BaseModel):
    branch: str
    expected_head: str
    message: str
    content: str | None = None
    settings: dict | None = None


@router.get("/{site}/homepage")
async def site_homepage(
    user: CurrentUser,
    site_obj: Annotated[Site, Depends(valid_site)],
    db: Annotated[AsyncSession, Depends(get_db)],
    ref: str = "main",
) -> dict:
    result = await read_homepage(GitHubClient(user_github_token(user)), site_obj.slug, ref)
    effective = await read_effective_settings(db, site_obj, ref, result["head_sha"])
    if effective is not None:
        result["effective"] = effective
    return result


@router.put("/{site}/homepage", dependencies=[Depends(require_csrf)])
async def update_homepage(
    payload: HomepageWrite, user: CurrentUser, site_obj: Annotated[Site, Depends(valid_site)]
) -> dict:
    """Commit the homepage and its appearance together, so they never drift apart."""
    if payload.branch == "main":
        raise HTTPException(status_code=400, detail="Rechtstreeks naar main schrijven mag niet")
    return await save_homepage(
        GitHubClient(user_github_token(user)),
        site_obj.slug,
        payload.branch,
        payload.expected_head,
        payload.message,
        payload.content,
        payload.settings,
    )


@router.get("/{site}/capabilities")
async def site_capabilities(
    user: CurrentUser, site_obj: Annotated[Site, Depends(valid_site)], ref: str = "main"
) -> dict:
    return await capabilities(GitHubClient(user_github_token(user)), site_obj.slug, ref)
