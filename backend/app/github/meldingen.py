"""Meldingen van de controle (CI) bij een concept, in woorden voor docenten.

Bron: de annotaties van de check-runs (spelling, cross-links, codeblokken
schrijven `::error file=…::`). Docusaurus' eigen kapotte-linkfout staat alleen
in het log van `build (<site>)`; die lezen we daar uit, en zoeken het bestand erbij.
"""

import asyncio
import re

from fastapi import HTTPException

from app.config import get_registry, site_dir
from app.github.client import GitHubClient, repo_path
from app.github.routes import bestand_bij_route

MAX_PER_CHECK = 50
MAX_LOG_FOUTEN = 5

# Herhaalt alleen dat een stap faalde, of (in de verzameljob `build`) dat een
# andere job faalde; die meldingen staan dan al bij die job zelf.
RUIS_RE = re.compile(r"^(Process completed with exit code \d+\.?|[\w-]+: (failure|cancelled))$")
TIJD_RE = re.compile(r"^\d{4}-\d\d-\d\dT[\d:.]+Z ?")
KLEUR_RE = re.compile(r"\x1b\[[0-9;]*m")
BRON_RE = re.compile(r"^- Broken (link|anchor) on source page path = (.+?):?$")
DOEL_RE = re.compile(r"^-> linking to (\S+)")
FOUT_RE = re.compile(r"\[ERROR\]\s*(?:Error:\s*)?(.+)")


def uit_log(log: str) -> list[dict]:
    meldingen: list[dict] = []
    fouten: list[str] = []
    bron: tuple[str, str] | None = None
    for ruw in log.splitlines():
        regel = KLEUR_RE.sub("", TIJD_RE.sub("", ruw)).strip()
        if match := BRON_RE.match(regel):
            bron = (match.group(1), match.group(2))
        elif bron and (match := DOEL_RE.match(regel)):
            soort, pagina = bron
            meldingen.append(
                {
                    "title": "Kapotte link" if soort == "link" else "Kapot anker",
                    "message": f"Op {pagina} staat een link naar {match.group(1)}, maar "
                    + (
                        "die pagina bestaat niet." if soort == "link" else "dat kopje bestaat niet."
                    ),
                    "page": pagina,
                }
            )
        else:
            bron = None
            if match := FOUT_RE.search(regel):
                fouten.append(match.group(1)[:300])
    if meldingen:
        return meldingen
    # Zonder kapotte links: de foutregels zelf, behalve Docusaurus' algemene slotregel.
    fouten = [f for f in fouten if not f.startswith("Unable to build website")]
    return [
        {"title": "Bouwen mislukt", "message": f, "page": None} for f in fouten[:MAX_LOG_FOUTEN]
    ]


def _bestand(path: str | None) -> dict | None:
    if not path or not re.search(r"\.mdx?$", path, re.IGNORECASE):
        return None
    for slug in get_registry().sites:
        for scope, root in (("docs", "docs"), ("pages", "src/pages")):
            prefix = f"{site_dir(slug)}/{root}/"
            if path.startswith(prefix):
                return {"site": slug, "scope": scope, "path": path[len(prefix) :]}
    return None


async def _van_run(client: GitHubClient, run: dict) -> list[dict]:
    meldingen: list[dict] = []
    if (run.get("output") or {}).get("annotations_count"):
        annotaties = await client.get(
            repo_path(f"/check-runs/{run['id']}/annotations"), params={"per_page": MAX_PER_CHECK}
        )
        for a in annotaties:
            level = {"failure": "error", "warning": "warning"}.get(a.get("annotation_level"))
            message = (a.get("message") or "").strip()
            if level is None or RUIS_RE.match(message):
                continue
            bestand = _bestand(a.get("path"))
            meldingen.append(
                {
                    "check": run["name"],
                    "level": level,
                    "title": a.get("title") or "",
                    "message": message,
                    "file": bestand,
                    "line": a.get("start_line") if bestand else None,
                    "column": a.get("start_column") if bestand else None,
                    "page": None,
                }
            )
    failed = run["conclusion"] in ("failure", "timed_out")
    if (
        failed
        and run["name"].startswith("build (")
        and not any(m["level"] == "error" for m in meldingen)
    ):
        try:
            log = (await client.download(repo_path(f"/actions/jobs/{run['id']}/logs"))).decode(
                "utf-8", errors="replace"
            )
        except HTTPException:
            log = ""
        meldingen += [
            {
                "check": run["name"],
                "level": "error",
                "file": None,
                "line": None,
                "column": None,
                **m,
            }
            for m in uit_log(log)
        ]
    return meldingen


async def _koppel_bestanden(client: GitHubClient, sha: str, meldingen: list[dict]) -> None:
    """Vult `file` in bij meldingen uit de buildlog, die alleen een route noemen."""
    per_site: dict[str, list[dict]] = {}
    for melding in meldingen:
        match = re.fullmatch(r"build \((.+)\)", melding["check"])
        if melding["page"] and match:
            per_site.setdefault(match.group(1), []).append(melding)
    for site, lijst in per_site.items():
        bestanden = await bestand_bij_route(client, site, sha, {m["page"] for m in lijst})
        for melding in lijst:
            melding["file"] = bestanden.get(melding["page"])


async def concept_meldingen(client: GitHubClient, number: int) -> dict:
    pr = await client.get(repo_path(f"/pulls/{number}"))
    sha = pr["head"]["sha"]
    checks = await client.get(repo_path(f"/commits/{sha}/check-runs"), params={"per_page": 100})
    runs = [run for run in checks.get("check_runs", []) if run.get("status") == "completed"]
    per_run = await asyncio.gather(*(_van_run(client, run) for run in runs))
    meldingen = [m for lijst in per_run for m in lijst]
    await _koppel_bestanden(client, sha, meldingen)
    return {"head_sha": sha, "meldingen": meldingen}
