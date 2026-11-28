import base64
import json

import pytest
import respx
from httpx import Response

from tests.helpers import make_logged_in_user

REPO = "https://api.github.com/repos/Coderius-Education/docs"
DOCS = "sites/informatica/python/docs"

FILES = {
    f"{DOCS}/intro.md": "s-intro",
    f"{DOCS}/unit/_category_.json": "s-cat",
    f"{DOCS}/unit/01-les.md": "s-les",
    f"{DOCS}/unit/img/plaatje.png": "s-png",
    f"{DOCS}/unit2/andere.md": "s-andere",
    "sites/informatica/web/docs/unit/les.md": "s-web",
}


def _mock_branch(files: dict[str, str] = FILES):
    respx.get(f"{REPO}/git/ref/heads/draft").mock(
        return_value=Response(200, json={"object": {"sha": "head"}})
    )
    respx.get(f"{REPO}/git/trees/head").mock(
        return_value=Response(
            200,
            json={
                "tree": [
                    {"path": p, "type": "blob", "sha": s, "mode": "100644"}
                    for p, s in files.items()
                ]
                + [{"path": f"{DOCS}/unit", "type": "tree", "sha": "t-unit"}]
            },
        )
    )
    respx.get(f"{REPO}/git/commits/head").mock(
        return_value=Response(200, json={"tree": {"sha": "basetree"}})
    )
    respx.post(f"{REPO}/git/blobs").mock(return_value=Response(201, json={"sha": "newblob"}))
    tree = respx.post(f"{REPO}/git/trees").mock(return_value=Response(201, json={"sha": "newtree"}))
    respx.post(f"{REPO}/git/commits").mock(return_value=Response(201, json={"sha": "newcommit"}))
    respx.patch(f"{REPO}/git/refs/heads/draft").mock(return_value=Response(200, json={}))
    return tree


def _committed(tree_route) -> dict[str, str | None]:
    assert tree_route.call_count == 1
    items = json.loads(tree_route.calls[0].request.content)["tree"]
    return {item["path"]: item["sha"] for item in items}


async def _post(api_client, endpoint: str, payload: dict):
    auth = await make_logged_in_user(api_client)
    return await api_client.post(
        f"/api/sites/python/{endpoint}",
        json={"branch": "draft", "message": "Opruimen", **payload},
        headers={"X-CSRF-Token": auth["csrf"]},
    )


@respx.mock
async def test_deleting_a_page_removes_only_that_file(api_client):
    tree = _mock_branch()
    resp = await _post(api_client, "page/delete", {"path": "intro.md"})
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"commit_sha": "newcommit"}
    assert _committed(tree) == {f"{DOCS}/intro.md": None}


@respx.mock
async def test_deleting_a_missing_page_commits_nothing(api_client):
    tree = _mock_branch()
    resp = await _post(api_client, "page/delete", {"path": "bestaat-niet.md"})
    assert resp.status_code == 404
    assert not tree.called


@respx.mock
async def test_deleting_a_folder_removes_everything_inside_but_not_lookalikes(api_client):
    tree = _mock_branch()
    resp = await _post(api_client, "folder/delete", {"path": "unit"})
    assert resp.status_code == 200, resp.text
    assert _committed(tree) == {
        f"{DOCS}/unit/_category_.json": None,
        f"{DOCS}/unit/01-les.md": None,
        f"{DOCS}/unit/img/plaatje.png": None,
    }


@respx.mock
async def test_deleting_a_missing_folder_commits_nothing(api_client):
    tree = _mock_branch()
    resp = await _post(api_client, "folder/delete", {"path": "uni"})
    assert resp.status_code == 404
    assert not tree.called


@respx.mock
async def test_renaming_a_page_without_content_keeps_its_blob(api_client):
    tree = _mock_branch()
    resp = await _post(
        api_client, "page/rename", {"old_path": "unit/01-les.md", "new_path": "unit2/01-les.md"}
    )
    assert resp.status_code == 200, resp.text
    assert _committed(tree) == {
        f"{DOCS}/unit2/01-les.md": "s-les",
        f"{DOCS}/unit/01-les.md": None,
    }


@respx.mock
async def test_renaming_a_page_with_content_writes_that_content(api_client):
    tree = _mock_branch()
    resp = await _post(
        api_client,
        "page/rename",
        {"old_path": "intro.md", "new_path": "welkom.md", "content": "# Welkom\n"},
    )
    assert resp.status_code == 200, resp.text
    assert _committed(tree) == {f"{DOCS}/welkom.md": "newblob", f"{DOCS}/intro.md": None}


@pytest.mark.parametrize("target", ["unit2/andere.md", "unit/01-les.md", "unit/img"])
@respx.mock
async def test_renaming_a_page_never_overwrites(api_client, target):
    tree = _mock_branch()
    resp = await _post(api_client, "page/rename", {"old_path": "intro.md", "new_path": target})
    assert resp.status_code in (400, 409)
    assert not tree.called


@respx.mock
async def test_renaming_a_missing_page_commits_nothing(api_client):
    tree = _mock_branch()
    resp = await _post(api_client, "page/rename", {"old_path": "weg.md", "new_path": "nieuw.md"})
    assert resp.status_code == 404
    assert not tree.called


@respx.mock
async def test_renaming_a_folder_moves_every_file_with_its_blob(api_client):
    tree = _mock_branch()
    resp = await _post(
        api_client, "folder/rename", {"old_path": "unit", "new_path": "hoofdstuk/lijsten"}
    )
    assert resp.status_code == 200, resp.text
    assert _committed(tree) == {
        f"{DOCS}/hoofdstuk/lijsten/_category_.json": "s-cat",
        f"{DOCS}/hoofdstuk/lijsten/01-les.md": "s-les",
        f"{DOCS}/hoofdstuk/lijsten/img/plaatje.png": "s-png",
        f"{DOCS}/unit/_category_.json": None,
        f"{DOCS}/unit/01-les.md": None,
        f"{DOCS}/unit/img/plaatje.png": None,
    }


@pytest.mark.parametrize(
    "new_path,status",
    [("unit2", 409), ("intro.md", 409), ("unit/sub", 400), ("unit", 400)],
)
@respx.mock
async def test_renaming_a_folder_refuses_occupied_or_nested_targets(api_client, new_path, status):
    tree = _mock_branch()
    resp = await _post(api_client, "folder/rename", {"old_path": "unit", "new_path": new_path})
    assert resp.status_code == status
    assert not tree.called


@pytest.mark.parametrize(
    "endpoint,payload",
    [
        ("page/delete", {"path": "intro.md"}),
        ("page/rename", {"old_path": "intro.md", "new_path": "x.md"}),
        ("folder/delete", {"path": "unit"}),
        ("folder/rename", {"old_path": "unit", "new_path": "x"}),
    ],
)
@respx.mock
async def test_file_operations_never_touch_main(api_client, endpoint, payload):
    resp = await _post(api_client, endpoint, {**payload, "branch": "main"})
    assert resp.status_code == 400
    assert not respx.calls


@pytest.mark.parametrize("scope", ["homepage", "metadata"])
@respx.mock
async def test_folder_operations_only_work_on_lessons_and_pages(api_client, scope):
    resp = await _post(api_client, "folder/delete", {"path": "unit", "scope": scope})
    assert resp.status_code == 400
    assert not respx.calls


@respx.mock
async def test_deleting_traversal_paths_is_refused(api_client):
    resp = await _post(api_client, "folder/delete", {"path": "../web/docs/unit"})
    assert resp.status_code == 400
    assert not respx.calls


def _blob_contents(blobs) -> list[str]:
    return [
        base64.b64decode(json.loads(call.request.content)["content"]).decode()
        for call in blobs.calls
    ]


@respx.mock
async def test_renaming_a_folder_gives_its_category_the_new_label(api_client):
    tree = _mock_branch()
    respx.get(f"{REPO}/git/blobs/s-cat").mock(
        return_value=Response(
            200,
            json={
                "content": _b64('{\n  "label": "Unit",\n  "position": 3\n}\n'),
                "encoding": "base64",
            },
        )
    )
    blobs = respx.post(f"{REPO}/git/blobs").mock(
        return_value=Response(201, json={"sha": "catblob"})
    )
    resp = await _post(
        api_client,
        "folder/rename",
        {"old_path": "unit", "new_path": "lijsten", "label": "Werken met lijsten"},
    )
    assert resp.status_code == 200, resp.text
    assert json.loads(_blob_contents(blobs)[0]) == {"label": "Werken met lijsten", "position": 3}
    assert _committed(tree)[f"{DOCS}/lijsten/_category_.json"] == "catblob"


@respx.mock
async def test_a_yaml_category_keeps_its_comments_when_relabelled(api_client):
    files = {f"{DOCS}/unit/_category_.yml": "s-yml", f"{DOCS}/unit/les.md": "s-les"}
    _mock_branch(files)
    respx.get(f"{REPO}/git/blobs/s-yml").mock(
        return_value=Response(
            200,
            json={"content": _b64("# volgorde\nlabel: Unit\nposition: 2\n"), "encoding": "base64"},
        )
    )
    blobs = respx.post(f"{REPO}/git/blobs").mock(
        return_value=Response(201, json={"sha": "catblob"})
    )
    resp = await _post(
        api_client, "folder/rename", {"old_path": "unit", "new_path": "x", "label": 'Lijst: "a"'}
    )
    assert resp.status_code == 200, resp.text
    assert _blob_contents(blobs) == ['# volgorde\nlabel: "Lijst: \\"a\\""\nposition: 2\n']


def _b64(text: str) -> str:
    return base64.b64encode(text.encode()).decode()
