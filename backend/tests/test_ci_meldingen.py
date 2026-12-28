import respx
from httpx import Response

from app.github.meldingen import uit_log
from tests.helpers import make_logged_in_user

REPO = "https://api.github.com/repos/Coderius-Education/docs"

LOG = """2026-11-28T10:00:00.1234567Z [INFO] Creating an optimized production build...
2026-11-28T10:01:00.1234567Z \x1b[31m[ERROR]\x1b[39m Error: Unable to build website for locale nl.
2026-11-28T10:01:00.1234567Z Exhaustive list of all broken links found:
2026-11-28T10:01:00.1234567Z - Broken link on source page path = /python/docs/intro:
2026-11-28T10:01:00.1234567Z    -> linking to /python/docs/weg
2026-11-28T10:01:00.1234567Z    -> linking to /python/docs/ook-weg#stap
2026-11-28T10:01:00.1234567Z - Broken anchor on source page path = /python/docs/b:
2026-11-28T10:01:00.1234567Z    -> linking to /python/docs/c#nergens
"""


def test_broken_links_are_read_from_a_docusaurus_log():
    assert uit_log(LOG) == [
        {
            "title": "Kapotte link",
            "message": "Op /python/docs/intro staat een link naar /python/docs/weg, "
            "maar die pagina bestaat niet.",
            "page": "/python/docs/intro",
        },
        {
            "title": "Kapotte link",
            "message": "Op /python/docs/intro staat een link naar /python/docs/ook-weg#stap, "
            "maar die pagina bestaat niet.",
            "page": "/python/docs/intro",
        },
        {
            "title": "Kapot anker",
            "message": "Op /python/docs/b staat een link naar /python/docs/c#nergens, "
            "maar dat kopje bestaat niet.",
            "page": "/python/docs/b",
        },
    ]


def test_other_build_errors_fall_back_to_the_error_lines():
    log = "2026-11-28T10:00:00Z [ERROR] MDX compilation failed for file docs/x.mdx\n"
    assert uit_log(log) == [
        {
            "title": "Bouwen mislukt",
            "message": "MDX compilation failed for file docs/x.mdx",
            "page": None,
        }
    ]


def _run(id_, name, conclusion, annotations=0):
    return {
        "id": id_,
        "name": name,
        "status": "completed",
        "conclusion": conclusion,
        "output": {"annotations_count": annotations},
    }


@respx.mock
async def test_concept_messages_come_from_annotations_and_failed_build_logs(api_client):
    await make_logged_in_user(api_client)
    respx.get(f"{REPO}/pulls/9").mock(
        return_value=Response(200, json={"head": {"sha": "head", "ref": "concept/x"}})
    )
    respx.get(f"{REPO}/commits/head/check-runs").mock(
        return_value=Response(
            200,
            json={
                "check_runs": [
                    _run(1, "tekst", "success", 1),
                    _run(2, "build (python)", "failure", 1),
                    _run(3, "build", "failure", 2),
                    _run(4, "checks", "success"),
                    {"id": 5, "name": "test", "status": "in_progress", "conclusion": None},
                ]
            },
        )
    )
    respx.get(f"{REPO}/check-runs/1/annotations").mock(
        return_value=Response(
            200,
            json=[
                {
                    "path": "sites/informatica/python/docs/unit/les.md",
                    "start_line": 4,
                    "start_column": 12,
                    "annotation_level": "warning",
                    "title": "spelling",
                    "message": "Onbekend woord: 'lusje'",
                }
            ],
        )
    )
    respx.get(f"{REPO}/check-runs/2/annotations").mock(
        return_value=Response(
            200,
            json=[
                {
                    "path": ".github",
                    "start_line": 1,
                    "annotation_level": "failure",
                    "title": "",
                    "message": "Process completed with exit code 1.",
                }
            ],
        )
    )
    respx.get(f"{REPO}/check-runs/3/annotations").mock(
        return_value=Response(
            200,
            json=[
                {
                    "path": ".github",
                    "start_line": 1,
                    "annotation_level": "failure",
                    "title": "",
                    "message": "build: failure",
                },
                {
                    "path": ".github",
                    "start_line": 1,
                    "annotation_level": "failure",
                    "title": "",
                    "message": "test was nodig maar is overgeslagen (viel er een job ervoor om?)",
                },
            ],
        )
    )
    respx.get(f"{REPO}/actions/jobs/2/logs").mock(return_value=Response(200, text=LOG))
    respx.get(f"{REPO}/git/trees/head").mock(return_value=Response(404, json={}))

    resp = await api_client.get("/api/concepts/9/meldingen")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["head_sha"] == "head"
    meldingen = body["meldingen"]
    assert meldingen[0] == {
        "check": "tekst",
        "level": "warning",
        "title": "spelling",
        "message": "Onbekend woord: 'lusje'",
        "file": {"site": "python", "scope": "docs", "path": "unit/les.md"},
        "line": 4,
        "column": 12,
        "page": None,
    }
    assert [(m["check"], m["level"], m["title"]) for m in meldingen[1:]] == [
        ("build (python)", "error", "Kapotte link"),
        ("build (python)", "error", "Kapotte link"),
        ("build (python)", "error", "Kapot anker"),
        ("build", "error", ""),
    ]
    assert all(m["column"] is None and m["file"] is None for m in meldingen[1:])
    assert meldingen[-1]["message"].startswith("test was nodig")
