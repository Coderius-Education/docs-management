"""Pagina's en mappen verwijderen, hernoemen en verplaatsen in een concept."""

import base64
import json
import re
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.api.sites import valid_site
from app.auth.deps import CurrentUser, require_csrf, user_github_token
from app.authoring.content import validate_content
from app.db.models import Site
from app.github.client import GitHubClient, repo_path
from app.github.commits import multi_file_commit
from app.github.contents import (
    ContentScope,
    content_root,
    get_branch_head,
    safe_page_path,
    safe_relative_path,
    validate_branch,
)

router = APIRouter(prefix="/sites", tags=["sites"], dependencies=[Depends(require_csrf)])

SiteDep = Annotated[Site, Depends(valid_site)]


class _Change(BaseModel):
    scope: ContentScope = "docs"
    branch: str
    message: str
    expected_head: str | None = None


class PathDelete(_Change):
    path: str


class PathRename(_Change):
    old_path: str
    new_path: str


class FolderRename(PathRename):
    # Naam in het cursusmenu; die komt uit _category_.*, niet uit de mapnaam.
    label: str | None = None


class PageRename(PathRename):
    # Inhoud die de editor nog niet opsloeg; zonder gaat het bestand ongewijzigd mee.
    content: str | None = None


def _check_scope(scope: ContentScope, allowed: tuple[str, ...]) -> None:
    if scope not in allowed:
        raise HTTPException(400, "Dit kan niet bij dit inhoudstype")


def _folder_path(site: str, path: str, scope: ContentScope) -> str:
    _check_scope(scope, ("docs", "pages"))
    return f"{content_root(site, scope)}/{safe_relative_path(path)}"


async def _branch_files(client: GitHubClient, branch: str) -> tuple[str, dict[str, str]]:
    head = await get_branch_head(client, branch)
    tree = await client.get(repo_path(f"/git/trees/{head}"), params={"recursive": "1"})
    if tree.get("truncated"):
        raise HTTPException(502, "GitHub-tree is afgekapt; repo te groot")
    return head, {item["path"]: item["sha"] for item in tree["tree"] if item["type"] == "blob"}


def _inside(files: dict[str, str], folder: str) -> list[str]:
    return sorted(path for path in files if path.startswith(folder + "/"))


def _occupied(files: dict[str, str], path: str) -> bool:
    return path in files or bool(_inside(files, path))


@router.post("/{site}/page/delete")
async def delete_page(payload: PathDelete, user: CurrentUser, site_obj: SiteDep) -> dict:
    validate_branch(payload.branch, writing=True)
    _check_scope(payload.scope, ("docs", "pages", "metadata"))
    full = safe_page_path(site_obj.slug, payload.path, payload.scope)
    client = GitHubClient(user_github_token(user))
    head, files = await _branch_files(client, payload.branch)
    if full not in files:
        raise HTTPException(404, "Pagina niet gevonden")
    sha = await multi_file_commit(
        client,
        payload.branch,
        payload.message,
        delete=[full],
        expected_head=payload.expected_head or head,
    )
    return {"commit_sha": sha}


@router.post("/{site}/page/rename")
async def rename_page(payload: PageRename, user: CurrentUser, site_obj: SiteDep) -> dict:
    validate_branch(payload.branch, writing=True)
    _check_scope(payload.scope, ("docs", "pages"))
    old_full = safe_page_path(site_obj.slug, payload.old_path, payload.scope)
    new_full = safe_page_path(site_obj.slug, payload.new_path, payload.scope)
    if payload.content is not None:
        validate_content(payload.scope, payload.new_path, payload.content)
    client = GitHubClient(user_github_token(user))
    head, files = await _branch_files(client, payload.branch)
    if old_full not in files:
        raise HTTPException(404, "Pagina niet gevonden")
    if new_full != old_full and _occupied(files, new_full):
        raise HTTPException(409, "Op die plek staat al een pagina of map")
    sha = await multi_file_commit(
        client,
        payload.branch,
        payload.message,
        add={new_full: payload.content.encode("utf-8")} if payload.content is not None else None,
        blob_shas={new_full: files[old_full]} if payload.content is None else None,
        delete=[old_full] if new_full != old_full else None,
        expected_head=payload.expected_head or head,
    )
    return {"commit_sha": sha}


@router.post("/{site}/folder/delete")
async def delete_folder(payload: PathDelete, user: CurrentUser, site_obj: SiteDep) -> dict:
    validate_branch(payload.branch, writing=True)
    folder = _folder_path(site_obj.slug, payload.path, payload.scope)
    client = GitHubClient(user_github_token(user))
    head, files = await _branch_files(client, payload.branch)
    doomed = _inside(files, folder)
    if not doomed:
        raise HTTPException(404, "Map niet gevonden")
    sha = await multi_file_commit(
        client,
        payload.branch,
        payload.message,
        delete=doomed,
        expected_head=payload.expected_head or head,
    )
    return {"commit_sha": sha}


CATEGORY_RE = re.compile(r"_category_\.(json|ya?ml)$")
YAML_LABEL_RE = re.compile(r"^label:.*$", re.MULTILINE)


def relabel_category(text: str, kind: str, label: str) -> str:
    if kind == "json":
        data = json.loads(text)
        data["label"] = label
        return json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    # Een JSON-string is geldige YAML; de rest van het bestand (ook commentaar) blijft staan.
    line = f"label: {json.dumps(label, ensure_ascii=False)}"
    if YAML_LABEL_RE.search(text):
        return YAML_LABEL_RE.sub(lambda _: line, text, count=1)
    return f"{line}\n{text}"


async def _relabelled(
    client: GitHubClient, files: dict[str, str], old: str, new: str, label: str
) -> dict[str, bytes]:
    for name in ("_category_.json", "_category_.yml", "_category_.yaml"):
        sha = files.get(f"{old}/{name}")
        if sha is None:
            continue
        blob = await client.get(repo_path(f"/git/blobs/{sha}"))
        kind = CATEGORY_RE.search(name).group(1)
        try:
            text = base64.b64decode(blob["content"]).decode("utf-8")
            updated = relabel_category(text, kind, label)
        except (ValueError, TypeError):
            raise HTTPException(
                422, f"{name} is ongeldig; pas de naam aan via Mapinstellingen"
            ) from None
        return {f"{new}/{name}": updated.encode("utf-8")}
    return {}


@router.post("/{site}/folder/rename")
async def rename_folder(payload: FolderRename, user: CurrentUser, site_obj: SiteDep) -> dict:
    validate_branch(payload.branch, writing=True)
    old = _folder_path(site_obj.slug, payload.old_path, payload.scope)
    new = _folder_path(site_obj.slug, payload.new_path, payload.scope)
    if new == old or new.startswith(old + "/"):
        raise HTTPException(400, "Een map kan niet in zichzelf worden verplaatst")
    client = GitHubClient(user_github_token(user))
    head, files = await _branch_files(client, payload.branch)
    moving = _inside(files, old)
    if not moving:
        raise HTTPException(404, "Map niet gevonden")
    if _occupied(files, new):
        raise HTTPException(409, "Op die plek staat al een pagina of map")
    label = (payload.label or "").strip()
    add = await _relabelled(client, files, old, new, label) if label else {}
    sha = await multi_file_commit(
        client,
        payload.branch,
        payload.message,
        add=add or None,
        blob_shas={
            new + path[len(old) :]: files[path]
            for path in moving
            if new + path[len(old) :] not in add
        },
        delete=moving,
        expected_head=payload.expected_head or head,
    )
    return {"commit_sha": sha}
