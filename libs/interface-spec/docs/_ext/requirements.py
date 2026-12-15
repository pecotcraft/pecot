"""要件のページ。`interface-spec requirements` の JSON から、owner（プラグインと Action）ごとに要件のページを作る。"""

from __future__ import annotations

import html
import json
import re
import shutil
from pathlib import Path
from typing import Any, cast

from docutils import nodes
from docutils.statemachine import StringList
from sphinx.application import Sphinx
from sphinx.directives.other import TocTree
from sphinx.util import logging
from sphinx.util.typing import ExtensionMetadata

logger = logging.getLogger(__name__)

PAGES_DIR = Path("_generated") / "requirements"
# docs の target が `interface-spec requirements` の出力を書く場所（srcdir からの相対）。
DEFAULT_JSON = Path("_generated") / "requirements.json"
REQUIREMENT_ID = re.compile(r"req-\d{3,}")
LEVELS = {
    "component": "コンポーネントテスト",
    "component-integration": "コンポーネント統合テスト",
    "system-integration": "システム統合テスト",
    "system": "システムテスト",
}
NO_RESULT = "テストの結果がありません"


def report_href(depth: int, url: str, requirement_id: str) -> str:
    """ページ（側のルートから depth 階層下）から、側のルートのテストレポートの、その要件の tag の一覧への相対のパス。"""
    return "../" * depth + f"{url}?tags=%40{requirement_id}"


def json_href(depth: int, url: str) -> str:
    """ページから、テストレポートと同じ場所の requirements.json への相対のパス。"""
    return "../" * depth + url.rsplit("/", 1)[0] + "/requirements.json"


def _rst_text(text: str) -> str:
    # 題は rst の 1 行として読まれる。バッククォートの対は literal に、ほかの記号は打ち消す。
    parts = text.split("`")
    if len(parts) % 2 == 0:
        return re.sub(r"([\\*|_\[\]<>`])", r"\\\1", text)
    return "".join(
        f"``{part}``" if index % 2 else re.sub(r"([\\*|_\[\]<>])", r"\\\1", part)
        for index, part in enumerate(parts)
    )


def _report_url(app: Sphinx, owner: str) -> str | None:
    """その owner の要件から、テストレポートへリンクするときの側のルートからの相対。しないときは None。"""
    report = cast("dict[str, Any]", app.config.iface_report)
    url = report.get("url")
    if not isinstance(url, str) or not url:
        return None
    site = cast("dict[str, Any]", app.config.html_context.get("site") or {})
    if site.get("side") == "release" and owner not in (report.get("plugins") or []):
        return None
    return url


def _body(requirement: dict[str, Any], depth: int, url: str | None) -> list[str]:
    scenarios = [
        "<li>{}（{}{}）</li>".format(
            html.escape(s["name"]),
            LEVELS.get(s["level"], html.escape(s["level"])),
            "・eval" if s["eval"] else "",
        )
        for s in requirement["scenarios"]
    ]
    lines = ["<ul>", *scenarios, "</ul>"]
    if url is not None:
        rid = requirement["id"]
        lines.append(
            f'<p data-requirement-id="{rid}" data-requirements-url="{json_href(depth, url)}">'
            f'<a href="{report_href(depth, url, rid)}">テストレポート</a> '
            f"<span data-requirement-result></span></p>"
        )
    return [f"      {line}" for line in lines]


def _page(app: Sphinx, owner: str, items: list[dict[str, Any]]) -> str:
    depth = PAGES_DIR.as_posix().count("/") + 1
    url = _report_url(app, owner)
    title = f"{owner} の要件"
    lines = [title, "=" * (len(title) * 2), ""]
    for item in items:
        lines += [
            f".. req:: {_rst_text(item['rule'])}",
            f"   :id: {item['id']}",
            "",
            "   .. raw:: html",
            "",
            *_body(item, depth, url),
            "",
        ]
    return "\n".join(lines)


def _load(app: Sphinx) -> list[dict[str, Any]] | None:
    configured = str(app.config.requirements_json)
    path = Path(configured) if configured else Path(app.srcdir) / DEFAULT_JSON
    if not path.is_file():
        return None
    app.env.note_dependency(str(path))
    data = json.loads(path.read_text(encoding="utf-8"))
    return [
        item for item in cast("list[dict[str, Any]]", data) if REQUIREMENT_ID.fullmatch(item["id"])
    ]


def write_pages(app: Sphinx) -> None:
    """owner ごとの rst を ``_generated/requirements/`` に書く。要件の無くなった owner のページは消す。"""
    root = Path(app.srcdir) / PAGES_DIR
    items = _load(app) or []
    owners: dict[str, list[dict[str, Any]]] = {}
    for item in items:
        owners.setdefault(item["owner"], []).append(item)
    if not owners:
        shutil.rmtree(root, ignore_errors=True)
        return
    root.mkdir(parents=True, exist_ok=True)
    for stale in root.glob("*.rst"):
        if stale.stem not in owners:
            stale.unlink()
    for owner, group in owners.items():
        target, text = root / f"{owner}.rst", _page(app, owner, group)
        if not target.exists() or target.read_text(encoding="utf-8") != text:
            target.write_text(text, encoding="utf-8")


class RequirementsToc(TocTree):
    """要件のページの目次。要件が無ければ、目次の代わりにその旨の段落を出す（glob の空振りの警告を出さない）。"""

    has_content = False

    def run(self) -> list[nodes.Node]:
        configured = str(self.config.requirements_json)
        self.env.note_dependency(configured or str(Path(self.env.srcdir) / DEFAULT_JSON))
        root = Path(self.env.srcdir) / PAGES_DIR
        pages = sorted(p.stem for p in root.glob("*.rst")) if root.is_dir() else []
        if not pages:
            return [nodes.paragraph(text="要件はまだありません。")]
        self.content = StringList([f"/{(PAGES_DIR / page).as_posix()}" for page in pages])
        self.options.setdefault("maxdepth", 1)
        return super().run()


def setup(app: Sphinx) -> ExtensionMetadata:
    app.add_config_value("requirements_json", "", "env", types=[str])
    app.connect("builder-inited", write_pages)
    app.add_directive("requirements-toc", RequirementsToc)
    app.add_js_file("requirements.js", type="module")
    return {"parallel_read_safe": True, "parallel_write_safe": True}
