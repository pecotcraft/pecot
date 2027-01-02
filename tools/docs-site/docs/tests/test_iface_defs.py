"""iface_defs 拡張のテスト。小さいリポジトリの形の fixture を Sphinx で実際にビルドし、needs.json・HTML・警告を読む。"""

import html
import json
import os
import re
import runpy
import shutil
import sys
from pathlib import Path
from typing import Any

import allure
import pytest
from scenario import given_step, then_step, when_step
from sphinx.cmd.build import build_main

DOCS = Path(__file__).resolve().parent.parent
FIXTURES = Path(__file__).resolve().parent / "fixtures"
sys.path.insert(0, str(DOCS / "_ext"))

from iface_defs import (  # noqa: E402
    COMMON_OUTPUT_TITLE,
    MCP_FIELDS_EMPTY,
    PLUGIN_KEY,
    common_output_label,
    interface_dir,
    interface_plugins,
    render_sections,
    requirement_label,
    requirement_link,
    requirement_result,
    site_plugins,
    skill_names,
)
from site_stamp import SiteStamp, SiteStampError, site_stamp  # noqa: E402

pytestmark = [allure.feature("DOCS_SITE-SCREEN-DOCS_SITE"), pytest.mark.component_integration]


@pytest.fixture(autouse=True)
def no_site_env(monkeypatch: pytest.MonkeyPatch) -> None:
    # conf.py は外の PECOT_SITE_* を読むので、テストの結果が端末の環境で変わらないようにする。
    for key in list(os.environ):
        if key.startswith("PECOT_SITE_"):
            monkeypatch.delenv(key)


INDEX = """\
Sample
======

.. iface-defs:: sample

.. needtable::
   :columns: id;title
"""


def _attach(body: str, name: str, *, json: bool = False) -> None:
    # 動いているテストの外では呼ばない。allure-pytest を入れない pytest では読めない。
    if not os.environ.get("PYTEST_CURRENT_TEST"):
        return
    try:
        import allure
    except ImportError:
        return
    kind = allure.attachment_type.JSON if json else allure.attachment_type.TEXT
    allure.attach(body, name=name, attachment_type=kind)


class Built:
    def __init__(self, out: Path, code: int, warnings: str, stdout: str, stderr: str) -> None:
        self.out = out
        self.code = code
        self.warnings = warnings
        self.stdout = stdout
        self.stderr = stderr
        self.needs: dict[str, dict[str, Any]] = {}
        if (out / "needs.json").is_file():
            needs_text = (out / "needs.json").read_text(encoding="utf-8")
            _attach(needs_text, "needs.json", json=True)
            data: dict[str, Any] = json.loads(needs_text)
            versions: dict[str, Any] = data["versions"]
            self.needs = next(iter(versions.values()))["needs"]

    def html(self, page: str = "index.html") -> str:
        text = (self.out / page).read_text(encoding="utf-8")
        _attach(text, page)
        return text


def build(
    tmp_path: Path,
    capfd: pytest.CaptureFixture[str],
    files: dict[str, str] | None = None,
    pages: bool = False,
    site: dict[str, str] | None = None,
    plugins: tuple[str, ...] = ("sample",),
    root: Path = FIXTURES / "repo",
    requirements: list[dict[str, Any]] | None = None,
    descriptions: list[dict[str, Any]] | None = None,
) -> Built:
    src = tmp_path / "src"
    src.mkdir(exist_ok=True)
    requirements_json = tmp_path / "requirements.json"
    output = {"requirements": requirements or [], "features": descriptions or []}
    requirements_json.write_text(json.dumps(output), encoding="utf-8")
    (src / "index.rst").write_text(INDEX, encoding="utf-8")
    for name, text in (files or {}).items():
        (src / name).parent.mkdir(parents=True, exist_ok=True)
        (src / name).write_text(text, encoding="utf-8")
    stamp = site_stamp(site or {}, plugins).context()
    context = {"site": stamp}
    report = {"url": stamp["report_url"], "plugins": stamp["report_plugins"]}
    (src / "conf.py").write_text(
        "import runpy\n"
        f"_ns = runpy.run_path({str(DOCS / 'conf.py')!r})\n"
        "globals().update({k: v for k, v in _ns.items() if not k.startswith('__')})\n"
        f"iface_root = {str(root)!r}\n"
        f"iface_pages = {pages!r}\n"
        f"html_context = {context!r}\n"
        f"iface_report = {report!r}\n"
        f"iface_requirements = {str(requirements_json)!r}\n"
        f"templates_path = [{str(DOCS / '_templates')!r}]\n",
        encoding="utf-8",
    )
    out = tmp_path / "out"
    warnings = tmp_path / "warnings.txt"
    code = build_main(
        ["-b", "html", "-w", str(warnings), "-d", str(tmp_path / "doctrees"), str(src), str(out)]
    )
    captured = capfd.readouterr()
    text = warnings.read_text(encoding="utf-8") if warnings.exists() else ""
    # Built の needs.json を読む処理より前に、判定に使う出力を残す。
    _attach(captured.out, f"sphinx-build（終了コード {code}） stdout")
    if captured.err:
        _attach(captured.err, f"sphinx-build（終了コード {code}） stderr")
    if text:
        _attach(text, "sphinx の warnings")
    return Built(out, code, text, captured.out, captured.err)


@allure.title("need は、定義書のコマンドについてだけ作成し、振る舞いの項目については作成しない")
def test_need_ids_from_definitions(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """小さなリポジトリの形の fixture を Sphinx でビルドした場合のテストです。`needs.json` に、コマンドの ID だけが含まれ、振る舞いの項目の ID が含まれないことを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("コマンドの need だけが作られる"):
        ids = {i for i in built.needs if i.startswith("SM-")}
        assert ids == {"SM-ONE", "SM-TWO", "SM-HALF"}


@allure.title("要件は、所属するコマンドの need に紐づく")
def test_requirement_belongs_to_its_command(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """コマンドの要件と製品の要件を渡してビルドした場合のテストです。コマンドの要件の `belongs` にコマンドの ID が入り、製品の要件の `belongs` が空になることを確認します。"""
    with given_step("コマンドの要件と製品の要件がある"):
        requirements = REQUIREMENTS
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, requirements=requirements)
    with then_step("コマンドの要件だけが、コマンドの need に紐づく"):
        assert built.needs["req-a-001"]["belongs"] == ["SM-ONE"]
        assert built.needs["req-a-004"]["belongs"] == []


@allure.title("コマンドの need の型は `cmd` になる")
def test_command_type(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """fixture をビルドして `needs.json` を読んだ場合の、コマンドの need のテストです。コマンドの型が `cmd` になることを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("コマンドの need の型が `cmd` になる"):
        assert built.needs["SM-ONE"]["type"] == "cmd"


@allure.title("need の本文は、ページの節の順に、前提条件・引数・エラーの順で並ぶ")
def test_body_follows_page_section_order(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """コマンドの need の本文を読んだ場合のテストです。前提条件の文、引数の文、エラーの文が、この順で出現することを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("本文が前提条件・引数・エラーの順に並ぶ"):
        content: str = built.needs["SM-ONE"]["content"]
        prerequisite = content.index("Needs the sample runtime.")
        exit_status = content.index("The target is missing.")
        assert prerequisite < content.index("Skip the check") < exit_status


# 引数は MCP の項目、入力は action の項目の節。
SECTION_TITLES = ["使用例", "引数", "入力", "出力", "エラー"]


def _heading(title: str) -> str:
    return f"**{title}**"


@allure.title("内容のある項目では、節が決まった順に並ぶ")
def test_sections_appear_in_order(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """内容のある action の項目の本文を読んだ場合のテストです。使用例・入力・出力・エラーの見出しが、この順に並ぶことを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("使用例・入力・出力・エラーの見出しが順に並ぶ"):
        content: str = built.needs["SM-ONE"]["content"]
        titles = ["使用例", "入力", "出力", "エラー"]
        positions = [content.index(_heading(title)) for title in titles]
        assert positions == sorted(positions)


@allure.title("ほとんど空の項目では、内容のない節を表示しない")
def test_empty_sections_are_left_out(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """ほとんど空の項目の本文を読んだ場合のテストです。「ありません」の文や、前提条件・環境変数・使用例の見出しが表示されないことを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("内容のない節の見出しも「ありません」の文も表示されない"):
        body: str = built.needs["SM-TWO"]["content"]
        assert "ありません。" not in body
        for title in ("前提条件", "環境変数", "使用例"):
            assert _heading(title) not in body, title


@allure.title("前提条件は、見出しを付けずに、使用例の前に表示する")
def test_prerequisites_come_before_the_examples(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """前提条件を持つコマンドの本文を読んだ場合のテストです。前提条件の文が使用例の前に表示され、前提条件の見出しが含まれないことを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("前提条件の文が、見出しなしで使用例の前に表示される"):
        content: str = built.needs["SM-ONE"]["content"]
        assert content.index("Needs the sample runtime.") < content.index(_heading("使用例"))
        assert _heading("前提条件") not in content


@allure.title("環境変数は、名前と見出しのどちらも表示しない")
def test_environment_is_not_shown(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """環境変数を持つコマンドの本文を読んだ場合のテストです。環境変数の名前と、環境変数の見出しが含まれないことを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("環境変数の名前と見出しのどちらも表示されない"):
        content: str = built.needs["SM-ONE"]["content"]
        assert "SAMPLE_HOME" not in content
        assert _heading("環境変数") not in content


@allure.title("要件のある項目のページの見出しは、決まった順に並び、最後が「機能要件」になる")
def test_page_headings_run_through_requirements_in_one_order(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """要件のある項目のページを生成して、各ページの `h2` の見出しを読んだ場合のテストです。使用例・引数・入力・出力・エラーのうち存在する節が順に並び、最後に「機能要件」が置かれることを確認します。"""
    with given_step("定義書ごとのページを生成する索引のページと、項目ごとの要件がある"):
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True, requirements=REQUIREMENTS)
    with then_step("各ページの見出しが決まった順に並び、最後が「機能要件」になる"):
        assert built.code == 0
        for page in ("one-run", "sample_two"):
            html = built.html(f"_generated/sample/{page}.html")
            headings = re.findall(r"<h2>(.*?)<a ", html, flags=re.S)
            present = [t for t in SECTION_TITLES if t in headings]
            assert headings == [*present, "機能要件"], page
        assert "使用例" in re.findall(
            r"<h2>(.*?)<a ", built.html("_generated/sample/one-run.html"), flags=re.S
        )


@allure.title("要件の無い項目のページには、「機能要件」の見出しと表を表示しない")
def test_page_without_requirements_has_no_requirement_section(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """要件の無い項目のページを生成した場合のテストです。定義書に振る舞いの項目があっても、ページに「機能要件」の見出しと要件の表が含まれないことを確認します。"""
    with given_step("定義書ごとのページを生成する索引のページがあり、要件が無い"):
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True)
    with then_step("各ページに「機能要件」の見出しと要件の表が表示されない"):
        assert built.code == 0
        for page in ("one-run", "sample_two"):
            html = built.html(f"_generated/sample/{page}.html")
            assert "機能要件" not in re.findall(r"<h2>(.*?)<a ", html, flags=re.S), page
            assert not requirement_heads(html), page


@allure.title("エラーのある項目は、エラー名の列を持つエラーの表を表示する")
def test_failures_table_is_shown_with_errors(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """エラーのある項目の本文を読んだ場合のテストです。エラー名の列とエラーの種別が含まれ、終了コードの列が含まれないことを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("エラー名の列とエラーの種別を持つ表が表示される"):
        filled: str = built.needs["SM-ONE"]["content"]
        assert "エラー名" in filled and "終了コード" not in filled
        assert "target-missing" in filled


@allure.title("エラーのない項目は、エラーの表と見出しのどちらも表示しない")
def test_failures_table_is_left_out_without_errors(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """エラーのない項目の本文を読んだ場合のテストです。エラーの表も「エラー」の見出しも含まれないことを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("エラーの表と見出しのどちらも表示されない"):
        empty: str = built.needs["SM-TWO"]["content"]
        assert "エラー名" not in empty
        assert _heading("エラー") not in empty


@allure.title("すべての表は、スクロールできる領域で包む")
def test_every_table_is_wrapped_in_a_scroll_region(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """ビルドした HTML のすべての表について、包む要素を読んだ場合のテストです。包む要素に、`pecot-table-scroll` のクラス、`region` のロール、`tabindex`、`aria-label` が付いていて、表の数と一致することを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("すべての表がスクロールできる領域で包まれる"):
        html = built.html()
        tables = html.count("<table")
        assert tables > 0
        # テーマの後処理（BeautifulSoup）が属性の順を並べ替えるので、順を問わずに見る。
        # 表の id の目印（空の span）が、包みと表の間に入ることがある。
        wrappers = re.findall(r"<div([^>]*)>\s*(?:<span[^>]*></span>\s*)*<table", html)
        expected = ['class="pecot-table-scroll"', 'role="region"', 'tabindex="0"', 'aria-label="']
        assert len([w for w in wrappers if all(a in w for a in expected)]) == tables


@allure.title("不正な項目は、警告を出して読み飛ばし、ビルドは成功させる")
def test_broken_entries_become_warnings_and_are_skipped(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """定義書に不正な項目が含まれる場合のテストです。警告に該当する ID が表示され、`needs.json` にはその項目が含まれず、ビルドの終了コードが 0 になることを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("不正な項目が警告になって読み飛ばされ、ビルドが成功する"):
        assert "SM-BAD" in built.warnings
        assert "SM-BAD" not in built.needs
        assert built.code == 0


PAGES_INDEX = """\
Sample
======

.. iface-index:: sample

.. toctree::
   :hidden:
   :glob:

   _generated/sample/*
"""


@allure.title("索引の表は、各ページへのリンクを持ち、列は表示名・ツール名・説明・型になる")
def test_index_table_links_each_page(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """`iface-index` を使ってビルドした場合のテストです。表の見出しが 4 列になり、各行の表示名が、生成されたページへのリンクになることを確認します。"""
    with given_step("`iface-index` を使う索引のページがある"):
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True)
    with then_step("索引の表が 4 列になり、各行の表示名がページへのリンクになる"):
        assert built.code == 0
        page = built.html()
        (head,) = re.findall(r"<thead>(.*?)</thead>", page, flags=re.S)
        assert re.findall(r"<th[^>]*><p>([^<]*)</p></th>", head) == [
            "表示名",
            "ツール名",
            "説明",
            "型",
        ]
        rows = {
            name: href
            for href, name in re.findall(
                r'<td><p><a class="reference internal" href="([^"]+)"><span[^>]*>([^<]+)</span></a></p></td>',
                page,
            )
        }
        assert rows == {
            "one run": "_generated/sample/one-run.html",
            "Sample two": "_generated/sample/sample_two.html",
            "half entry": "_generated/sample/half-entry.html",
        }


DEFS_ONLY = "Sample\n======\n\n.. iface-defs:: sample\n"


def _requirement(
    rid: str,
    rule: str,
    kind: str,
    name: str,
    feature: str | None = None,
    category: str = "functional",
) -> dict[str, Any]:
    return {
        "id": rid,
        "rule": rule,
        "feature": feature or name,
        "category": category,
        "file": "plugins/sample/features/a.feature",
        "line": 3,
        "subject": {"kind": kind, "product": "sample", "name": name},
    }


# interface-spec requirements の出力の形。項目・製品・スキルの主題の要件を 1 つ以上ずつ持つ。
REQUIREMENTS = [
    _requirement("req-a-001", "one run の要件", "item", "one run"),
    _requirement("req-a-002", "sample_two の 1 つ目の要件", "item", "sample_two"),
    _requirement("req-a-003", "sample_two の 2 つ目の要件", "item", "sample_two"),
    _requirement("req-a-004", "製品の要件", "product", "sample"),
    _requirement("req-a-005", "スキルの要件", "skill", "w-sample"),
]


@allure.title("要件の表は、ID と要件の 2 列を持ち、テスト結果の列は持たない")
def test_requirement_tables_have_id_and_requirement_columns(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """テストレポートへのリンクがない側でビルドした場合のテストです。要件の表の見出しが `ID` と `要件` だけになり、テスト結果に関する語がページに含まれず、各行の ID が属性として付くことを確認します。"""
    with given_step("`iface-defs` だけを使うページと、項目と製品の要件がある"):
        files = {"index.rst": DEFS_ONLY}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, requirements=REQUIREMENTS)
    with then_step("要件の表が ID と要件の 2 列だけを持ち、テスト結果の語が表示されない"):
        assert built.code == 0
        page = built.html()
        heads = re.findall(r"<thead>(.*?)</thead>", page, flags=re.S)
        tables = [h for h in heads if "要件" in h]
        assert tables
        for head in tables:
            assert re.findall(r"<th[^>]*><p>([^<]*)</p></th>", head) == ["ID", "要件"]
        for word in ("テスト結果", "未実行", "成功", "失敗したテスト", "スキップしたテスト"):
            assert word not in page, word
        assert re.search(r'<tr[^>]*id="req-a-001"', page)


@allure.title("ページの生成では、定義書の項目ごとのページを書き出す")
def test_pages_are_written(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """`_generated` が空の状態でページを生成してビルドした場合のテストです。定義書の項目ごとのページが書き出され、各ページに対応する `iface-defs` と、要件の識別子から番号を除いた ID があることを確認します。"""
    with given_step("定義書ごとのページを生成する索引のページがある"):
        generated = tmp_path / "src" / "_generated"
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True)
    with then_step("項目ごとのページが書き出され、各ページが対応する項目を指す"):
        assert built.code == 0
        assert {p.name for p in (generated / "sample").glob("*.rst")} == {
            "one-run.rst",
            "sample_two.rst",
            "half-entry.rst",
        }
        one_run = (generated / "sample" / "one-run.rst").read_text(encoding="utf-8")
        _attach(one_run, "one-run.rst")
        assert ".. iface-defs:: sample SM-ONE" in one_run
        assert ":iface-id: SM-ACTION-ONE_RUN\n" in one_run


@allure.title("ページの生成では、古いページと不要なプラグインのディレクトリを削除する")
def test_stale_pages_are_removed(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """`_generated` に、古い名前のページと、不要なプラグインのディレクトリが残っている状態でビルドした場合のテストです。現在の定義書のページだけが残り、不要なディレクトリが削除されることを確認します。"""
    with given_step(
        "`_generated` に古い名前のページと、不要なプラグインのディレクトリが残っている"
    ):
        generated = tmp_path / "src" / "_generated"
        (generated / "sample").mkdir(parents=True)
        (generated / "sample" / "old-name.rst").write_text("Old\n===\n", encoding="utf-8")
        (generated / "gone").mkdir()
        (generated / "gone" / "x.rst").write_text("X\n=\n", encoding="utf-8")
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True)
    with then_step("今の定義書のページだけが残り、不要なディレクトリが削除される"):
        assert built.code == 0
        assert {p.name for p in (generated / "sample").glob("*.rst")} == {
            "one-run.rst",
            "sample_two.rst",
            "half-entry.rst",
        }
        assert not (generated / "gone").exists()


WORKFLOWS_INDEX = """
Sample
======

.. iface-workflow-index::

.. toctree::
   :glob:

   _generated/sample/*
   _generated/pecot-actions-workflows/*
"""


@allure.title("ワークフローのページは、要件があるときだけ「機能要件」の表を表示する")
def test_workflow_pages_show_requirements_only_when_present(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """`packages/pecot-actions/workflows/` に 2 つのワークフローがあり、1 つだけに要件がある状態でビルドした場合のテストです。要件のあるページにだけ「機能要件」の見出しと表が表示され、ファイルの無くなったワークフローのページが削除されることを確認します。"""
    with given_step("要件のあるワークフローと無いワークフローと、古いワークフローのページがある"):
        root = tmp_path / "repo"
        shutil.copytree(FIXTURES / "repo", root)
        (root / "packages" / "pecot-actions" / "workflows").mkdir(parents=True)
        for name in ("with-rule", "without-rule"):
            (root / "packages" / "pecot-actions" / "workflows" / f"{name}.yml").write_text(
                "", encoding="utf-8"
            )
        pages = tmp_path / "src" / "_generated" / "pecot-actions-workflows"
        pages.mkdir(parents=True)
        (pages / "gone.rst").write_text("Gone\n====\n", encoding="utf-8")
        requirements = [_requirement("req-a-001", "ワークフローの要件", "workflow", "with-rule")]
        files = {"index.rst": WORKFLOWS_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(
            tmp_path, capfd, files=files, pages=True, root=root, requirements=requirements
        )
    with then_step("要件のあるページにだけ表があり、古いページが削除される"):
        assert built.code == 0, built.warnings
        assert {p.stem for p in pages.glob("*.rst")} == {"with-rule", "without-rule"}
        shown = {
            name: ("機能要件" in html, "iface-requirements" in html, f"{name}.yml" in html)
            for name in ("with-rule", "without-rule")
            for html in [built.html(f"_generated/pecot-actions-workflows/{name}.html")]
        }
        assert shown == {"with-rule": (True, True, True), "without-rule": (False, False, True)}


SKILLS_INDEX = """
Sample
======

.. iface-skill-index:: tool

.. toctree::
   :glob:

   _generated/sample/*
   _generated/tool-skills/*
"""


def _skill_root(tmp_path: Path, *names: str) -> Path:
    root = tmp_path / "repo"
    shutil.copytree(FIXTURES / "repo", root)
    for name in names:
        (root / "plugins" / "tool" / "skills" / name).mkdir(parents=True)
        (root / "plugins" / "tool" / "skills" / name / "SKILL.md").write_text("", encoding="utf-8")
    return root


def _skill_requirement(req_id: str, name: str, *, has_eval: bool) -> dict[str, Any]:
    requirement = _requirement(req_id, "スキルの要件", "skill", name)
    requirement["subject"]["product"] = "tool"
    requirement["scenarios"] = [{"name": "見本", "eval": has_eval}]
    return requirement


@allure.title(
    "スキルを持つプラグインは、定義書が無くても、サイトにページのあるプラグインに含まれる"
)
def test_site_plugins_include_plugins_with_skills(tmp_path: Path) -> None:
    """定義書の無いプラグインに 2 つのスキルがあるリポジトリで、スキルの一覧とサイトのプラグインを求めた場合のテストです。スキルの名前が名前の順に並び、定義書のあるプラグインとスキルのあるプラグインの両方が返ることを確認します。"""
    with given_step("定義書の無いプラグインに 2 つのスキルがある"):
        root = _skill_root(tmp_path, "t-two", "t-one")
        (root / "plugins" / "tool" / "skills" / "not-a-skill").mkdir()
    with when_step("スキルの一覧と、サイトにページのあるプラグインを求める"):
        found, plugins = skill_names(root), site_plugins(root)
    with then_step("スキルが名前の順に並び、両方のプラグインが返る"):
        assert found == {"tool": ["t-one", "t-two"]}
        assert plugins == ["sample", "tool"]


@allure.title("スキルのページと一覧に説明文を表示し、削除されたスキルのページは削除する")
def test_skill_page_and_index_show_the_description(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """説明文のあるスキルと無いスキルと、削除されたスキルのページがある状態でビルドした場合のテストです。説明文がページの冒頭に、最初の文が一覧に表示され、要件の無いスキルに「機能要件」が表示されないことを確認します。"""
    with given_step("説明文のあるスキルと無いスキルと、削除されたスキルのページがある"):
        root = _skill_root(tmp_path, "t-one", "t-two")
        pages = tmp_path / "src" / "_generated" / "tool-skills"
        pages.mkdir(parents=True)
        (pages / "gone.rst").write_text("Gone\n====\n", encoding="utf-8")
        subject = {"kind": "skill", "product": "tool", "name": "t-one"}
        text = "図を作成するスキルです。図を依頼するときに使用します。"
        descriptions = [{"name": "t-one", "description": text, "subject": subject}]
        files = {"index.rst": SKILLS_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(
            tmp_path, capfd, files=files, pages=True, root=root, descriptions=descriptions
        )
    with then_step("説明文がページの冒頭に、最初の文が一覧に表示される"):
        assert built.code == 0, built.warnings
        assert {p.stem for p in pages.glob("*.rst")} == {"t-one", "t-two"}
        one, two = (built.html(f"_generated/tool-skills/{n}.html") for n in ("t-one", "t-two"))
        assert (leads_of(one), leads_of(two)) == ([text], [])
        assert description_cells(built.html(), 0) == ["t-one", "t-two"]
        assert description_cells(built.html(), 1) == ["図を作成するスキルです。", ""]
        assert "機能要件" not in one + two


NOTE_LINKED = "ID のリンクから、eval の結果を確認できます。リンクの無い要件に、eval はありません。"
NOTE_NONE = "このスキルに eval はありません。"


@allure.title(
    "{param_id}、スキルのページのリンクと説明を、eval とテストレポートの有無に合わせて表示する"
)
@pytest.mark.parametrize(
    ("side", "evals", "linked", "note"),
    [
        pytest.param("dev", (True, False), ["001"], NOTE_LINKED, id="片方の要件に eval があると"),
        pytest.param("dev", (False, False), [], NOTE_NONE, id="どの要件にも eval が無いと"),
        pytest.param("", (True, False), [], "", id="テストレポートが無いと"),
    ],
)
def test_skill_requirements_link_only_to_evals(
    tmp_path: Path,
    capfd: pytest.CaptureFixture[str],
    side: str,
    evals: tuple[bool, bool],
    linked: list[str],
    note: str,
) -> None:
    """2 つの要件を持つスキルについて、eval とテストレポートの有無を変えてビルドした場合のテストです。eval のある要件の ID だけがテストレポートへのリンクになり、表の前の説明が場合ごとに変わることを確認します。"""
    with given_step("2 つの要件を持つスキルがある"):
        root = _skill_root(tmp_path, "t-one")
        requirements = [
            _skill_requirement(f"req-t-one-00{i}", "t-one", has_eval=e)
            for i, e in enumerate(evals, 1)
        ]
        site = {"PECOT_SITE_SIDE": side} if side else {}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(
            tmp_path,
            capfd,
            files={"index.rst": SKILLS_INDEX},
            pages=True,
            root=root,
            requirements=requirements,
            site=site,
            plugins=("sample", "tool"),
        )
    with then_step("eval のある要件だけがリンクになり、説明が場合に合う"):
        assert built.code == 0, built.warnings
        page = built.html("_generated/tool-skills/t-one.html")
        assert re.findall(r"\?tags=%40req-t-one-(\d+)", page) == linked
        assert re.findall(r'data-requirement-id="req-t-one-(\d+)"', page) == linked
        assert [n for n in (NOTE_LINKED, NOTE_NONE) if n in page] == ([note] if note else [])
        assert "自動テストで確かめています" not in page
        assert page.count("REQ-00") == 2


@allure.title("ページは、生成した JSON があるプラグインについてだけ書き出す")
def test_pages_are_written_only_for_plugins_with_generated_json(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """生成した JSON のないプラグインと、手書きの定義だけのプラグインが存在するリポジトリでビルドした場合のテストです。`interface_plugins` が `sample` だけを返し、`_generated` にも `sample` のディレクトリだけが作られることを確認します。"""
    with given_step(
        "生成した JSON のないプラグインと、手書きの定義だけのプラグインを持つリポジトリがある"
    ):
        root = tmp_path / "repo"
        shutil.copytree(FIXTURES / "repo", root)
        (root / "plugins" / "bare" / ".claude-plugin").mkdir(parents=True)
        (root / "plugins" / "bare" / ".claude-plugin" / "plugin.json").write_text(
            "{}", encoding="utf-8"
        )
        (root / "plugins" / "half" / "interface").mkdir(parents=True)
        (root / "plugins" / "half" / "interface" / "authored.yaml").write_text(
            "{}", encoding="utf-8"
        )
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True, root=root)
    with then_step("生成した JSON のあるプラグインのページだけが書き出される"):
        assert built.code == 0
        assert interface_plugins(root) == ["sample"]
        assert sorted(p.name for p in (tmp_path / "src" / "_generated").iterdir()) == ["sample"]


def _description(kind: str, name: str, text: str) -> dict[str, Any]:
    subject = {"kind": kind, "product": "sample", "name": name}
    return {"name": name, "description": text, "subject": subject}


# interface-spec requirements の出力の `features`。段落は空行で区切る
DESCRIPTIONS = [
    _description("item", "one run", "対象を `a。b` で動かします。テストで使用します。"),
    _description("item", "sample_two", "2 つを読みます。\n\n読むだけです。"),
    _description("workflow", "with-text", "確認します。毎日実行されます。"),
]


def leads_of(page: str) -> list[str]:
    return [text_of(p) for p in re.findall(r'<p class="iface-lead">(.*?)</p>', page, re.S)]


@allure.title("項目のページの冒頭には、`.feature` の説明文を段落ごとに表示する")
def test_page_shows_the_description_paragraphs(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """1 段落と 2 段落の説明文と、説明文の無い項目がある状態でビルドした場合のテストです。ページの冒頭に説明文が段落ごとに表示され、説明文の無いページには段落が表示されないことを確認します。"""
    with given_step("2 つの項目に説明文があり、1 つの項目に説明文が無い"):
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True, descriptions=DESCRIPTIONS)
    with then_step("説明文が段落ごとに表示され、説明文の無いページに段落が無い"):
        assert built.code == 0
        shown = {
            page: leads_of(built.html(f"_generated/sample/{page}.html"))
            for page in ("one-run", "sample_two", "half-entry")
        }
        assert shown == {
            "one-run": ["対象を a。b で動かします。テストで使用します。"],
            "sample_two": ["2 つを読みます。", "読むだけです。"],
            "half-entry": [],
        }


def description_cells(page: str, column: int) -> list[str]:
    body = re.findall(r"<tbody>(.*?)</tbody>", page, re.S)[0]
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", body, re.S)
    return [text_of(re.findall(r"<td>(.*?)</td>", row, re.S)[column]).strip() for row in rows]


@allure.title("一覧の説明の列には、説明文の最初の文だけを表示する")
def test_index_shows_the_first_sentence(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """2 つの文の説明文がある状態で `iface-index` を使ってビルドした場合のテストです。説明の列に最初の文だけが表示され、インラインコードの中の句点では文を区切らないことを確認します。"""
    with given_step("インラインコードの中に句点のある説明文と、2 段落の説明文がある"):
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True, descriptions=DESCRIPTIONS)
    with then_step("説明の列が最初の文だけになり、説明文の無い行は空になる"):
        assert built.code == 0
        assert description_cells(built.html(), 2) == [
            "対象を a。b で動かします。",
            "2 つを読みます。",
            "",
        ]


@allure.title("ワークフローのページに説明文を、一覧に最初の文を表示する")
def test_workflow_page_and_index_show_the_description(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """説明文のあるワークフローと無いワークフローがある状態でビルドした場合のテストです。説明文がそのワークフローのページの冒頭に表示され、一覧の説明の列に最初の文だけが表示されることを確認します。"""
    with given_step("説明文のあるワークフローと無いワークフローがある"):
        root = tmp_path / "repo"
        shutil.copytree(FIXTURES / "repo", root)
        (root / "packages" / "pecot-actions" / "workflows").mkdir(parents=True)
        for name in ("with-text", "without-text"):
            (root / "packages" / "pecot-actions" / "workflows" / f"{name}.yml").write_text(
                "", encoding="utf-8"
            )
        files = {"index.rst": WORKFLOWS_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(
            tmp_path, capfd, files=files, pages=True, root=root, descriptions=DESCRIPTIONS
        )
    with then_step("説明文がページの冒頭に、最初の文が一覧に表示される"):
        assert built.code == 0, built.warnings
        pages = "_generated/pecot-actions-workflows"
        assert leads_of(built.html(f"{pages}/with-text.html")) == ["確認します。毎日実行されます。"]
        assert leads_of(built.html(f"{pages}/without-text.html")) == []
        assert description_cells(built.html(), 2) == ["確認します。", ""]


PAGE_ONLY = """\
Page
====

.. iface-defs:: sample {arg}
"""


def page_files(arg: str) -> dict[str, str]:
    index = "Sample\n======\n\n.. toctree::\n\n   page\n"
    return {"index.rst": index, "page.rst": PAGE_ONLY.format(arg=arg)}


def requirements_of(built: Built) -> set[str]:
    return {i for i, n in built.needs.items() if n["type"] == "req"}


@allure.title("`iface-defs` に項目の ID を渡すと、その項目とその要件だけをビルドする")
def test_defs_with_item_builds_only_that_item(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """`iface-defs:: sample SM-ONE` のように項目を指定した場合のテストです。`needs.json` に、その項目と所属する要件の ID だけが含まれることを確認します。"""
    with given_step("`iface-defs` に項目の ID を渡すページがある"):
        files = page_files("SM-ONE")
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, requirements=REQUIREMENTS)
    with then_step("その項目と所属する要件の need だけが作られる"):
        assert built.code == 0
        assert set(built.needs) == {"SM-ONE", "req-a-001"}


@allure.title("`iface-defs` に `common` を渡すと、製品の要件だけをビルドする")
def test_defs_common_builds_only_product_requirements(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """`iface-defs:: sample common` を指定した場合のテストです。`needs.json` に、製品の要件の ID だけが含まれることを確認します。"""
    with given_step("`iface-defs` に `common` を渡すページがある"):
        files = page_files("common")
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, requirements=REQUIREMENTS)
    with then_step("製品の要件の need だけが作られる"):
        assert built.code == 0
        assert set(built.needs) == {"req-a-004"}


@allure.title("`iface-defs` に存在しない ID を渡すと、警告を出し、項目をビルドしない")
def test_defs_with_unknown_id_warns(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """`iface-defs:: sample SM-NOPE` のように存在しない ID を指定した場合のテストです。警告に ID が表示され、`needs.json` にその定義書の項目が含まれないことを確認します。"""
    with given_step("`iface-defs` に存在しない ID を渡すページがある"):
        files = page_files("SM-NOPE")
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files)
    with then_step("警告に ID が表示され、定義書の項目の need が作られない"):
        assert "SM-NOPE" in built.warnings
        assert not {i for i in built.needs if i.startswith("SM-")}


@allure.title("要件の表は、その項目の名前の要件だけを、要件の ID を属性に持つ行で表示する")
def test_requirement_rows_carry_the_id(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """`iface-defs:: sample SM-TWO` を要件とともにビルドした場合のテストです。`sample_two` の要件だけが行になり、各行の `id` 属性に要件の ID が入り、振る舞いの項目の行が無いことを確認します。"""
    with given_step("`iface-defs` に項目の ID を渡すページと、項目・製品・スキルの要件がある"):
        files = page_files("SM-TWO")
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, requirements=REQUIREMENTS)
    with then_step("要件の表の行が sample_two の要件の ID を持ち、列が ID と要件だけになる"):
        assert built.code == 0
        page = built.html("page.html")
        rows = re.findall(r'<tr[^>]*id="([^"]+)"', page)
        assert rows == ["req-a-002", "req-a-003"]
        assert requirement_heads(page) == [["ID", "要件"]]
        assert "SM-TWO-02" not in page
        assert requirements_of(built) == {"req-a-002", "req-a-003"}
        assert built.needs["req-a-002"]["belongs"] == ["SM-TWO"]


@allure.title(
    "`common` を渡すと、製品の要件の表を表示し、要件が無ければ「機能要件」の節を表示しない"
)
@pytest.mark.parametrize(
    ("requirements", "expected"),
    [(REQUIREMENTS, ["req-a-004"]), ([], [])],
    ids=["with-product-requirements", "without-requirements"],
)
def test_common_shows_product_requirements_or_no_section(
    tmp_path: Path,
    capfd: pytest.CaptureFixture[str],
    requirements: list[dict[str, Any]],
    expected: list[str],
) -> None:
    """「概要」の見出しの後に `iface-defs:: sample common` を置いたページのテストです。製品の要件があれば「機能要件」の節にその行だけの表が表示され、要件が無ければ見出しと表が表示されないことを確認します。"""
    with given_step("「概要」の見出しの後で `common` を渡すページがある"):
        index = "Sample\n======\n\n.. toctree::\n\n   page\n"
        page_text = "Page\n====\n\n概要\n----\n\n本文\n\n.. iface-defs:: sample common\n"
        files = {"index.rst": index, "page.rst": page_text}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, requirements=requirements)
    with then_step("製品の要件の行だけが表示されるか、「機能要件」の節が表示されない"):
        assert built.code == 0, built.warnings
        page = built.html("page.html")
        headings = re.findall(r"<h2>(.*?)<a ", page, flags=re.S)
        assert headings == (["概要", "機能要件"] if expected else ["概要"])
        assert re.findall(r'<tr[^>]*id="([^"]+)"', page) == expected


@allure.title(
    "`common` を渡すと、製品の名前でない Feature の要件を、Feature の名前の見出しの下の表に分ける"
)
def test_common_groups_requirements_under_feature_headings(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """ページの題の下に `iface-defs:: sample common` を置いたページのテストです。製品の名前の Feature の要件の表が先に表示され、ほかの Feature の要件が、Feature の名前の見出しの下の表に分かれて表示されることを確認します。"""
    with given_step("製品の要件に、製品の名前の Feature と、ほかの 2 つの Feature のものがある"):
        index = "Sample\n======\n\n.. toctree::\n\n   page\n"
        page_text = "Page\n====\n\n.. iface-defs:: sample common\n"
        files = {"index.rst": index, "page.rst": page_text}
        requirements = [
            _requirement("req-a-001", "例外の 1 つ目", "product", "sample", "例外処理"),
            _requirement("req-a-002", "製品の要件", "product", "sample"),
            _requirement("req-a-003", "接続の要件", "product", "sample", "接続方式"),
            _requirement("req-a-004", "例外の 2 つ目", "product", "sample", "例外処理"),
        ]
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, requirements=requirements)
    with then_step("製品の名前の Feature の表に続けて、Feature ごとの見出しと表が表示される"):
        assert built.code == 0, built.warnings
        section = built.html("page.html").split("<h2>機能要件", 1)[1]
        first, *parts = re.split(r"<h3>", section)
        found = [("", re.findall(r'<tr[^>]*id="([^"]+)"', first))]
        found += [(p.split("<", 1)[0], re.findall(r'<tr[^>]*id="([^"]+)"', p)) for p in parts]
        assert found == [
            ("", ["req-a-002"]),
            ("例外処理", ["req-a-001", "req-a-004"]),
            ("接続方式", ["req-a-003"]),
        ]


@allure.title("`common` を渡すと、Feature の名前がページのほかの見出しと同じでも、ビルドが成功する")
def test_common_feature_heading_same_as_another_heading(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """`iface-defs:: sample common` の前に `例外処理` の見出しがあるページのテストです。Feature の名前が `例外処理` の要件を表示しても、見出しの重複の警告が出力されず、2 つの節に別の id が付くことを確認します。"""
    with given_step("ページの見出しと同じ `例外処理` という名前の Feature の要件がある"):
        index = "Sample\n======\n\n.. toctree::\n\n   page\n"
        page_text = "Page\n====\n\n例外処理\n--------\n\n本文。\n\n.. iface-defs:: sample common\n"
        files = {"index.rst": index, "page.rst": page_text}
        requirements = [_requirement("req-a-001", "例外の要件", "product", "sample", "例外処理")]
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, requirements=requirements)
    with then_step("ビルドが成功し、2 つの `例外処理` の節に別の id が付く"):
        assert built.code == 0, built.warnings
        assert "Duplicate" not in built.warnings
        ids = re.findall(r'<section id="([^"]+)">\s*<h[23]>例外処理', built.html("page.html"))
        assert len(ids) == 2 and len(set(ids)) == 2, ids


@allure.title("`common` を渡すと、「機能要件」の節の後に「非機能要件」の節を表示する")
def test_common_shows_non_functional_requirements_after_functional_ones(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """「概要」と「補足」の見出しの間に `iface-defs:: sample common` を置いたページのテストです。非機能要件が JSON の先頭にあっても「機能要件」「非機能要件」の順に「補足」の前に並び、どちらも「概要」と同じ段の見出しになることを確認します。"""
    with given_step("非機能要件が 1 件目、機能要件が 2 件目の JSON がある"):
        index = "Sample\n======\n\n.. toctree::\n\n   page\n"
        page_text = "Page\n====\n\n概要\n----\n\n本文\n\n.. iface-defs:: sample common\n\n補足\n----\n\n本文\n"
        files = {"index.rst": index, "page.rst": page_text}
        requirements = [
            _requirement("req-a-001", "性能の Rule", "product", "sample", "性能", "non-functional"),
            _requirement("req-a-002", "例外の Rule", "product", "sample", "例外処理"),
        ]
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, requirements=requirements)
    with then_step(
        "「概要」「機能要件」「非機能要件」「補足」の順に並び、要件の見出しの下に Feature の見出しがある"
    ):
        assert built.code == 0, built.warnings
        headings = re.findall(r"<(h[23])>(.*?)<a ", built.html("page.html"), flags=re.S)
        assert headings == [
            ("h2", "概要"),
            ("h2", "機能要件"),
            ("h3", "例外処理"),
            ("h2", "非機能要件"),
            ("h3", "性能"),
            ("h2", "補足"),
        ]


# ---------------------------------------------------------------- site_stamp

PR_ENV = {"PECOT_SITE_SIDE": "pr", "PECOT_SITE_PR": "612"}
REPORT = "test-report/index.html"
PLUGINS = ("pecot-tools", "pecot-visual", "pecot-workflow")
NO_REPORT: dict[str, object] = {"report_url": None, "report_plugins": [], "report_missing": []}


@allure.title("環境変数がない場合は、ローカルの側として扱う")
def test_site_stamp_defaults_to_local() -> None:
    """`site_stamp` に空の環境変数を渡した場合のテストです。側が `local` で、PR の番号が `None` になることを確認します。"""
    with given_step("サイトの環境変数が 1 つもない"):
        env: dict[str, str] = {}
    with when_step("環境変数からスタンプを作る"):
        stamp = site_stamp(env)
    with then_step("ローカルの側で、PR の番号のないスタンプが返る"):
        assert stamp == SiteStamp(side="local", pr=None)


@allure.title("環境変数が {env} の場合は、側に応じた表示の値（注意書き・リンク・レポート）を返す")
@pytest.mark.parametrize(
    ("env", "expected"),
    [
        (
            {},
            {
                "side": "local",
                "notice": "これはローカルでビルドしたドキュメントです。",
                "pr_url": None,
                "release_url": None,
                **NO_REPORT,
            },
        ),
        (
            {"PECOT_SITE_SIDE": "dev"},
            {
                "side": "dev",
                "notice": "開発バージョンのドキュメントです",
                "pr_url": None,
                "release_url": "/pecot/",
                "report_url": REPORT,
                "report_plugins": list(PLUGINS),
                "report_missing": [],
            },
        ),
        (
            PR_ENV,
            {
                "side": "pr",
                "notice": "プルリクエスト #612 のプレビューです",
                "pr_url": "https://github.com/pecotcraft/pecot/pull/612",
                "release_url": "/pecot/",
                **NO_REPORT,
            },
        ),
        (
            {"PECOT_SITE_SIDE": "release"},
            {
                "side": "release",
                "notice": None,
                "pr_url": None,
                "release_url": None,
                "report_url": None,
                "report_plugins": [],
                "report_missing": list(PLUGINS),
            },
        ),
    ],
)
def test_site_context_per_side(env: dict[str, str], expected: dict[str, object]) -> None:
    """環境変数を、指定なし・開発版・PR 版・リリース版にした場合のテストです。`context()` の側、注意書き、PR とリリース版の URL、レポートの URL とプラグインが、それぞれ期待どおりになることを確認します。"""
    with given_step("側を指定する環境変数から作ったスタンプがある"):
        stamp = site_stamp(env, PLUGINS)
    with when_step("スタンプから表示の値を求める"):
        context = stamp.context()
    with then_step("側に応じた注意書き・リンク・レポートの値が返る"):
        assert context == expected


@allure.title(
    "リリース版では、`PECOT_SITE_REPORT_PLUGINS` を読み、レポートに含むプラグインと含まないプラグインを分ける"
)
@pytest.mark.parametrize(
    ("value", "url", "plugins", "missing"),
    [
        (
            " pecot-workflow , pecot-visual ",
            REPORT,
            ["pecot-workflow", "pecot-visual"],
            ["pecot-tools"],
        ),
        ("pecot-tools,pecot-visual,pecot-workflow", REPORT, list(PLUGINS), []),
        ("", None, [], list(PLUGINS)),
        (" , ", None, [], list(PLUGINS)),
    ],
)
def test_site_context_reads_report_plugins_on_release(
    value: str, url: str | None, plugins: list[str], missing: list[str]
) -> None:
    """リリース版で、`PECOT_SITE_REPORT_PLUGINS` に前後の空白、全プラグイン、空文字列、空白とカンマだけを指定した場合のテストです。レポートの URL、含むプラグイン、含まないプラグインが期待どおりになることを確認します。"""
    with given_step("レポートに含むプラグインを指定したリリース版の環境変数がある"):
        env = {"PECOT_SITE_SIDE": "release", "PECOT_SITE_REPORT_PLUGINS": value}
    with when_step("環境変数からスタンプの表示の値を求める"):
        context = site_stamp(env, PLUGINS).context()
    with then_step("レポートの URL と、含むプラグイン・含まないプラグインが分かれる"):
        assert (context["report_url"], context["report_plugins"], context["report_missing"]) == (
            url,
            plugins,
            missing,
        )


@allure.title("リリース版以外では、`PECOT_SITE_REPORT_PLUGINS` を指定しても結果を変えない")
@pytest.mark.parametrize("env", [{}, {"PECOT_SITE_SIDE": "dev"}, PR_ENV])
def test_site_context_ignores_report_plugins_off_release(env: dict[str, str]) -> None:
    """ローカル・開発版・PR 版で、`PECOT_SITE_REPORT_PLUGINS` を追加した場合のテストです。追加しない場合と同じ `context()` が返ることを確認します。"""
    with given_step("`PECOT_SITE_REPORT_PLUGINS` を加えた環境変数がある"):
        added = {**env, "PECOT_SITE_REPORT_PLUGINS": "pecot-tools"}
    with when_step("加えない環境変数と加えた環境変数から、スタンプの表示の値を求める"):
        plain = site_stamp(env, PLUGINS).context()
        given = site_stamp(added, PLUGINS).context()
    with then_step("2 つの表示の値が同じになる"):
        assert given == plain


@allure.title("環境変数が {env} のように不正な場合は、変数の名前を示して例外が発生する")
@pytest.mark.parametrize(
    ("env", "names"),
    [
        ({"PECOT_SITE_SIDE": "pr"}, "PECOT_SITE_PR"),
        ({"PECOT_SITE_SIDE": "pr", "PECOT_SITE_PR": "#612"}, "PECOT_SITE_PR"),
        ({"PECOT_SITE_SIDE": "staging"}, "PECOT_SITE_SIDE"),
    ],
)
def test_site_stamp_fails_on_bad_values(env: dict[str, str], names: str) -> None:
    """PR の番号がない場合、番号が `#612` のように不正な場合、側が未知の値の場合のテストです。`SiteStampError` が発生し、メッセージに該当する環境変数の名前が含まれることを確認します。"""
    with given_step("不正な値を持つ環境変数がある"):
        bad = dict(env)
    with when_step("環境変数からスタンプを作る"):
        with pytest.raises(SiteStampError) as raised:
            site_stamp(bad)
    with then_step("例外のメッセージに不正な環境変数の名前が含まれる"):
        assert raised.match(names)


def notice_of(built: Built, page: str = "index.html") -> str | None:
    found = re.search(r'<div class="pecot-site"[\s\S]*?</div>\s*</div>', built.html(page))
    return found.group(0) if found else None


def links_of(notice: str) -> dict[str, str]:
    return {
        html.unescape(re.sub(r"<[^>]+>", "", text)).strip(): html.unescape(href)
        for href, text in re.findall(r'<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)</a>', notice)
    }


def text_of(notice: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", notice))).strip()


@allure.title("ローカルのページには、リンクのない注意書きを表示する")
def test_local_page_has_notice_without_links(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """環境変数なしでビルドした場合のテストです。ローカルでビルドした旨の注意書きが表示され、注意書きの中にリンクが含まれないことを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("ローカルでビルドした旨の、リンクのない注意書きが表示される"):
        assert built.code == 0, built.warnings
        notice = notice_of(built)
        assert notice is not None
        assert text_of(notice) == "これはローカルでビルドしたドキュメントです。"
        assert links_of(notice) == {}


@allure.title("PR 版の注意書きには、PR とリリース版へのリンクを表示する")
def test_pr_notice_links_pr_and_release(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """PR 版の環境変数を指定してビルドした場合のテストです。注意書きの文に PR の番号が含まれ、PR を開くリンクと最新リリースを見るリンクの先が期待どおりになることを確認します。"""
    with given_step("PR 版の環境変数がある"):
        site = PR_ENV
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, site=site)
    with then_step("注意書きに、PR とリリース版へのリンクが表示される"):
        assert built.code == 0, built.warnings
        notice = notice_of(built)
        assert notice is not None
        assert text_of(notice) == (
            "プルリクエスト #612 のプレビューです プルリクエストを開く 最新リリースを見る"
        )
        assert links_of(notice) == {
            "プルリクエストを開く": "https://github.com/pecotcraft/pecot/pull/612",
            "最新リリースを見る": "/pecot/",
        }


@allure.title("開発版の注意書きには、リリース版へのリンクを表示する")
def test_dev_notice_links_release(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """開発版の環境変数を指定してビルドした場合のテストです。開発バージョンである旨の注意書きと、最新リリースを見るリンクが表示されることを確認します。"""
    with given_step("開発版の環境変数がある"):
        site = {"PECOT_SITE_SIDE": "dev"}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, site=site)
    with then_step("注意書きに、リリース版へのリンクが表示される"):
        assert built.code == 0, built.warnings
        notice = notice_of(built)
        assert notice is not None
        assert text_of(notice) == "開発バージョンのドキュメントです 最新リリースを見る"


@allure.title("リリース版には、注意書きもビルドの値もフッターに表示しない")
def test_release_has_no_notice_and_no_footer_values(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """リリース版の環境変数を指定してビルドした場合のテストです。注意書きが存在せず、ページに `pecot-build` が含まれないことを確認します。"""
    with given_step("リリース版の環境変数がある"):
        site = {"PECOT_SITE_SIDE": "release"}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, site=site)
    with then_step("注意書きもビルドの値も表示されない"):
        assert built.code == 0, built.warnings
        assert notice_of(built) is None
        assert "pecot-build" not in built.html("index.html")


@allure.title("フッターには、ロゴ、リンク、著作権の表示を含める")
def test_footer_has_logo_links_and_copyright(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """フッターの HTML を読んだ場合のテストです。ロゴの画像、GitHub とライセンスへのリンク、著作権の文が含まれることを確認します。"""
    with given_step("コマンドと振る舞いの定義書を持つリポジトリの fixture がある"):
        root = FIXTURES / "repo"
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, root=root)
    with then_step("フッターにロゴ・リンク・著作権の表示が含まれる"):
        assert built.code == 0, built.warnings
        found = re.search(r"<footer[\s\S]*?</footer>", built.html("index.html"))
        assert found
        footer = found.group(0)
        assert "pecot-icon-light.svg" in footer
        assert links_of(footer) == {
            "": "#",  # ロゴは画像だけのリンクで、トップでは自分を指す
            "GitHub": "https://github.com/pecotcraft/pecot",
            "ライセンス": "https://github.com/pecotcraft/pecot/blob/main/LICENSE",
        }
        assert "© 2026-2027 pecotcraft" in text_of(footer)


# ---------------------------------------------------------------- テストレポートへのリンク


def footer_of(built: Built, page: str = "index.html") -> str:
    found = re.search(r"<footer[\s\S]*?</footer>", built.html(page))
    assert found
    return found.group(0)


def plain_of(part: str) -> str:
    """タグを除いた文字。タグの所に空白を入れないので、リンクとそのそばの文字がつながる。"""
    return " ".join(html.unescape(re.sub(r"<[^>]+>", "", part)).split())


def report_links(page: str) -> dict[str, str]:
    """機能要件の表の行の ID → その行の番号のリンクの先。"""
    rows = re.findall(r'<tr[^>]*id="([^"]+)"[^>]*>(.*?)</tr>', page, flags=re.S)
    return {
        row_id: href
        for row_id, body in rows
        if (href := links_of(body).get(requirement_label(row_id))) is not None
    }


def id_cells(page: str) -> dict[str, str]:
    """要件の表の行の ID → その行の ID の列の文字。"""
    rows = re.findall(
        r'<tr[^>]*id="((?:req-|DOCS_SITE-)[^"]+)"[^>]*>\s*<td[^>]*>(.*?)</td>', page, flags=re.S
    )
    return {row_id: text_of(cell) for row_id, cell in rows}


def requirement_heads(page: str) -> list[list[str]]:
    heads = re.findall(r"<thead>(.*?)</thead>", page, flags=re.S)
    return [re.findall(r"<th[^>]*><p>([^<]*)</p></th>", h) for h in heads if "要件" in h]


DEV = {"PECOT_SITE_SIDE": "dev"}


@allure.title("開発版では、フッターと各要件の行から、テストレポートへリンクする")
def test_dev_links_footer_and_each_requirement_to_the_report(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """開発版の環境変数を指定してビルドした場合のテストです。ローカル版にはない警告が出ず、フッターにテストレポートへのリンクがあり、要件の表の列が `ID` と `要件` だけになり、各行の番号のリンクがタグ付きの URL になることを確認します。"""
    with given_step(
        "開発版とローカル版のビルドのディレクトリと、`iface-defs` だけを使うページがある"
    ):
        (tmp_path / "dev").mkdir()
        (tmp_path / "local").mkdir()
        files = {"index.rst": DEFS_ONLY}
    with when_step("開発版と、比べる用のローカル版をビルドする"):
        built = build(tmp_path / "dev", capfd, files=files, site=DEV, requirements=REQUIREMENTS)
        local = build(tmp_path / "local", capfd, files=files, requirements=REQUIREMENTS)
    with then_step("開発版のビルドが成功する"):
        assert built.code == 0, built.warnings
    with then_step("ローカル版にない警告が出ず、フッターと各要件の行がテストレポートへリンクする"):
        # fixture がもともと出す警告のほかに、リンクの重複などの警告を出さない。
        assert built.warnings.replace("/dev/", "/") == local.warnings.replace("/local/", "/")
        assert links_of(footer_of(built))["テストレポート"] == REPORT
        assert "含みません" not in footer_of(built)
        page = built.html()
        assert requirement_heads(page) and all(
            head == ["ID", "要件"] for head in requirement_heads(page)
        )
        ids = requirements_of(built)
        assert ids == {"req-a-001", "req-a-002", "req-a-003", "req-a-004"}
        assert report_links(page) == {i: f"{REPORT}?tags=%40{i}" for i in ids}


@allure.title("ID の列には `REQ-` と番号だけを表示し、テストレポートへリンクする")
def test_id_column_shows_the_number_linked_to_the_report(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """開発版の環境変数を指定してビルドした場合のテストです。ID の列の文字が `REQ-` と識別子の末尾の番号だけになり、番号のリンクの先に識別子の全体が入ることを確認します。"""
    with given_step("開発版の環境変数と、`iface-defs` だけを使うページがある"):
        files = {"index.rst": DEFS_ONLY}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, site=DEV, requirements=REQUIREMENTS)
    with then_step("ID の列に `REQ-` と番号だけがあり、番号のリンクに識別子の全体が入る"):
        assert built.code == 0, built.warnings
        page = built.html()
        assert id_cells(page) == {
            "req-a-001": "REQ-001",
            "req-a-002": "REQ-002",
            "req-a-003": "REQ-003",
            "req-a-004": "REQ-004",
        }
        assert report_links(page)["req-a-003"] == f"{REPORT}?tags=%40req-a-003"


@allure.title("開発ツールの要件の ID の列には、識別子を省略せずに表示する")
def test_id_column_shows_the_whole_id_of_development_tool_requirements(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """開発ツールの要件の識別子がある場合のテストです。ID の列に識別子の全体を表示し、リンクの先のタグも同じ識別子になることを確認します。"""
    requirement_id = "DOCS_SITE-SCREEN-DOCS_SITE-001"
    with given_step("開発ツールの要件と、`iface-defs` だけを使うページがある"):
        files = {"index.rst": DEFS_ONLY}
        requirements = [_requirement(requirement_id, "開発ツールの要件", "item", "one run")]
    with when_step("開発版の環境変数を指定して、Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, site=DEV, requirements=requirements)
    with then_step("ID の列とリンクの先のタグに、識別子の全体がある"):
        assert built.code == 0, built.warnings
        page = built.html()
        assert id_cells(page) == {requirement_id: requirement_id}
        assert report_links(page) == {requirement_id: f"{REPORT}?tags=%40{requirement_id}"}


@allure.title("生成したページからテストレポートへのリンクは、側のルートを基準とする相対パスで表す")
def test_report_links_on_generated_pages_point_to_the_side_root(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """ページを生成して、開発版でビルドした場合のテストです。深いページのフッターと各要件の行のリンクが、`../../` で側のルートまで戻ってからテストレポートを指すことを確認します。"""
    with given_step("開発版の環境変数と、定義書ごとのページを生成する索引のページがある"):
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True, site=DEV, requirements=REQUIREMENTS)
    with then_step("生成したページのリンクが、側のルートまで戻ってテストレポートを指す"):
        assert built.code == 0, built.warnings
        page = "_generated/sample/one-run.html"
        assert links_of(footer_of(built, page))["テストレポート"] == f"../../{REPORT}"
        assert report_links(built.html(page)) == {"req-a-001": f"../../{REPORT}?tags=%40req-a-001"}


@allure.title("リリース版では、レポートに含むプラグインの要件の行から、テストレポートへリンクする")
def test_release_links_requirements_of_plugins_in_the_report(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """リリース版で、レポートに含むプラグインを一部に絞ってビルドした場合の、要件の行のテストです。含むプラグインの要件に、テストレポートへのリンクが付くことを確認します。"""
    with given_step("レポートに含むプラグインを一部に絞ったリリース版の環境変数がある"):
        site = {"PECOT_SITE_SIDE": "release", "PECOT_SITE_REPORT_PLUGINS": "sample"}
        files = {"index.rst": DEFS_ONLY}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(
            tmp_path,
            capfd,
            files=files,
            site=site,
            plugins=("other", "pecot-x", "sample"),
            requirements=REQUIREMENTS,
        )
    with then_step("含むプラグインの要件の行に、テストレポートへのリンクが付く"):
        assert built.code == 0, built.warnings
        ids = requirements_of(built)
        assert ids
        assert report_links(built.html()) == {i: f"{REPORT}?tags=%40{i}" for i in ids}


@allure.title("リリース版では、フッターに、レポートに含まないプラグインの名前を示す")
def test_release_footer_names_plugins_left_out_of_the_report(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """リリース版で、レポートに含むプラグインを一部に絞ってビルドした場合の、フッターのテストです。テストレポートへのリンクのそばに、含まないプラグインの名前が書かれることを確認します。"""
    with given_step("レポートに含むプラグインを一部に絞ったリリース版の環境変数がある"):
        site = {"PECOT_SITE_SIDE": "release", "PECOT_SITE_REPORT_PLUGINS": "sample"}
        files = {"index.rst": DEFS_ONLY}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(
            tmp_path,
            capfd,
            files=files,
            site=site,
            plugins=("other", "pecot-x", "sample"),
        )
    with then_step(
        "フッターのテストレポートへのリンクのそばに、含まないプラグインの名前が表示される"
    ):
        assert built.code == 0, built.warnings
        footer = footer_of(built)
        assert links_of(footer)["テストレポート"] == REPORT
        assert "テストレポート（other、pecot-x は含みません）" in plain_of(footer)


@allure.title("リリース版では、レポートに含まないプラグインの項目は、テストレポートへリンクしない")
def test_release_does_not_link_items_of_a_plugin_left_out_of_the_report(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """リリース版で、`sample` をレポートに含めない設定でビルドした場合のテストです。フッターに、含まない旨が書かれ、要件の行にリンクがなく、表の見出しが `ID` と `要件` だけになることを確認します。"""
    with given_step("`sample` をレポートに含めないリリース版の環境変数がある"):
        site = {"PECOT_SITE_SIDE": "release", "PECOT_SITE_REPORT_PLUGINS": "other"}
        files = {"index.rst": DEFS_ONLY}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(
            tmp_path,
            capfd,
            files=files,
            site=site,
            plugins=("other", "sample"),
            requirements=REQUIREMENTS,
        )
    with then_step(
        "含まないプラグインの要件の行にリンクが付かず、フッターに含まない旨が表示される"
    ):
        assert built.code == 0, built.warnings
        footer = footer_of(built)
        assert links_of(footer)["テストレポート"] == REPORT
        assert "テストレポート（sample は含みません）" in plain_of(footer)
        page = built.html()
        assert report_links(page) == {}
        assert all(head == ["ID", "要件"] for head in requirement_heads(page))


def _project_requirement(
    rid: str, project: str, feature: str, directory: str = "tools"
) -> dict[str, Any]:
    subject = {"kind": "project", "product": project, "name": project}
    file = f"{directory}/{project}/features/a.feature"
    return {
        "id": rid,
        "rule": f"{feature} の Rule",
        "feature": feature,
        "category": "functional",
        "file": file,
        "line": 3,
        "subject": subject,
    }


PROJECT_PAGES = {
    "index.rst": "Sample\n======\n\n.. toctree::\n   :glob:\n\n   _generated/developers/*\n"
}


@allure.title(
    "リリース版では、製品でない project のページに、Feature ごとの見出しとテストレポートへのリンクを表示する"
)
def test_release_project_page_has_headings_and_report_links(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """製品でない project の要件があるリリース版をビルドした場合のテストです。Feature の名前が project の名前と同じ要件にも見出しがあり、レポートに含むプラグインの一覧に project の名前が無くても、各行がテストレポートへリンクすることを確認します。"""
    with given_step("Feature の名前が違う、tool-a の 2 つの要件がある"):
        site = {"PECOT_SITE_SIDE": "release", "PECOT_SITE_REPORT_PLUGINS": "sample"}
        requirements = [
            _project_requirement("req-b-001", "tool-a", "tool-a"),
            _project_requirement("req-c-001", "tool-a", "文字の規則"),
        ]
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(
            tmp_path,
            capfd,
            files=PROJECT_PAGES,
            pages=True,
            site=site,
            requirements=requirements,
        )
    with then_step("2 つの見出しがあり、2 つの要件の行がテストレポートへリンクする"):
        assert built.code == 0, built.warnings
        page = built.html("_generated/developers/tool-a.html")
        assert re.findall(r"<h3[^>]*>([^<]*)", page) == ["tool-a", "文字の規則"]
        assert report_links(page) == {
            i: f"../../{REPORT}?tags=%40{i}" for i in ("req-b-001", "req-c-001")
        }


@allure.title("要件の無くなった project のページは、次のビルドで削除する")
def test_pages_of_projects_without_requirements_are_removed(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """製品でない project の要件が無くなった場合のテストです。tool-b の要件だけを残すと tool-b のページだけが残り、すべての要件を無くすと、ページを置くディレクトリも無くなることを確認します。"""
    pages = tmp_path / "src" / "_generated" / "developers"
    with given_step("tool-a と tool-b の要件からページを作っている"):
        tool_a = _project_requirement("req-b-001", "tool-a", "文字の規則")
        tool_b = _project_requirement("req-c-001", "tool-b", "文字の規則")
        build(tmp_path, capfd, pages=True, requirements=[tool_a, tool_b])
        assert {p.stem for p in pages.glob("*.rst")} == {"tool-a", "tool-b"}
    with when_step("tool-a の要件を無くした後と、すべての要件を無くした後にビルドする"):
        build(tmp_path, capfd, pages=True, requirements=[tool_b])
        remaining = {p.stem for p in pages.glob("*.rst")}
        build(tmp_path, capfd, pages=True, requirements=[])
    with then_step("tool-b のページだけが残り、最後はディレクトリが無くなる"):
        assert remaining == {"tool-b"}
        assert not pages.exists()


@allure.title("開発ツール・開発スキル・ライブラリの project のページは、別のディレクトリに書く")
def test_project_pages_are_written_to_a_directory_per_kind(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """tools/・.claude/skills/・libs/ の project に要件がある場合のテストです。ページを別のディレクトリに書き、開発スキルの project の題だけを「開発スキル」にすることを確認します。"""
    with given_step("tools/ の tool-a、.claude/skills/、libs/ の lib-a に要件がある"):
        requirements = [
            _project_requirement("req-b-001", "tool-a", "文字の規則"),
            {
                **_project_requirement("req-d-001", "dev-skills", "release スキル"),
                "file": ".claude/skills/features/dev-skills-skill-release.feature",
            },
            _project_requirement("req-c-001", "lib-a", "文字の規則", "libs"),
        ]
    with when_step("Sphinx でドキュメントをビルドする"):
        build(tmp_path, capfd, pages=True, requirements=requirements)
    with then_step("種類ごとのディレクトリに、それぞれのページがある"):
        generated = tmp_path / "src" / "_generated"
        titles = {
            str(page.relative_to(generated)): page.read_text(encoding="utf-8").split("\n", 1)[0]
            for directory in ("developers", "developer-skills", "libraries")
            for page in (generated / directory).glob("*.rst")
        }
        assert titles == {
            "developers/tool-a.rst": "tool-a",
            "developer-skills/dev-skills.rst": "開発スキル",
            "libraries/lib-a.rst": "lib-a",
        }


@allure.title(
    "レポートのない側（{param_id}）では、フッターにも要件の行にも、テストレポートへのリンクを表示しない"
)
@pytest.mark.parametrize(
    "site",
    [
        {"PECOT_SITE_SIDE": "release", "PECOT_SITE_REPORT_PLUGINS": ""},
        {"PECOT_SITE_SIDE": "release"},
        PR_ENV,
        {},
    ],
    ids=["release-empty", "release-unset", "pr", "local"],
)
def test_sides_without_report_show_neither_link(
    tmp_path: Path, capfd: pytest.CaptureFixture[str], site: dict[str, str]
) -> None:
    """リリース版でレポートに含むプラグインが空の場合、未指定の場合、PR 版、ローカル版の場合のテストです。フッターと要件の表にテストレポートに関する表示がなく、ページに `test-report` が含まれないことを確認します。"""
    with given_step("レポートのない側の環境変数と、`iface-defs` だけを使うページがある"):
        files = {"index.rst": DEFS_ONLY}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, site=site, requirements=REQUIREMENTS)
    with then_step("フッターにも要件の行にも、テストレポートへのリンクが表示されない"):
        assert built.code == 0, built.warnings
        footer = footer_of(built)
        assert "テストレポート" not in footer
        assert "含みません" not in footer
        page = built.html()
        assert report_links(page) == {}
        assert "test-report" not in page
        assert "data-requirements-url" not in page
        assert id_cells(page)["req-a-001"] == "REQ-001"
        assert requirement_heads(page)
        assert all(head == ["ID", "要件"] for head in requirement_heads(page))


@allure.title("要件の番号のリンクと結果の欄は、{docname} から側のルートへ戻るパスでレポートを指す")
@pytest.mark.parametrize(
    ("docname", "up"),
    [
        ("index", ""),
        ("reference/tools/sample-common", "../../"),
        ("_generated/sample/one-run", "../../"),
    ],
)
def test_requirement_html_points_to_the_side_root(docname: str, up: str) -> None:
    """`requirement_link` と `requirement_result` に、ページの階層の違う `docname` を渡した場合のテストです。テストレポートの要件の絞り込みと `requirements.json` が、ページの階層に応じた相対パスで書かれることを確認します。"""
    with given_step("テストレポートの URL がある"):
        report = REPORT
    with when_step("ページの名前と要件の ID から、番号のリンクと結果の欄の HTML を作る"):
        link = requirement_link(docname, report, "req-a-001")
        result = requirement_result(docname, report, "req-a-001")
    with then_step("ページからの相対パスで、要件の絞り込みと結果の数のファイルを指す"):
        assert links_of(link) == {"REQ-001": f"{up}{REPORT}?tags=%40req-a-001"}
        assert f'data-requirements-url="{up}test-report/requirements.json"' in result
        assert 'data-requirement-id="req-a-001"' in result


_COMMON = {
    "kind": {"type": "string"},
    "detail": {"type": "string"},
    "log": {"type": "string"},
    "warnings": {"type": "array"},
}


def _mcp_entry(
    fields: dict[str, Any], mcp_output: dict[str, Any] | None = None, *, closed: bool = True
) -> dict[str, Any]:
    output: dict[str, Any] = {"type": "object", "properties": {**fields, **_COMMON}}
    if closed:
        output["additionalProperties"] = False
    entry: dict[str, Any] = {
        "surfaces": {"mcp": {"tool": "sample_tool"}},
        "output": {"format": "none"},
        "mcp": {"output": output},
    }
    if mcp_output is not None:
        entry["mcp_output"] = mcp_output
    return entry


def _output_section(entry: dict[str, Any]) -> str:
    return "\n".join(dict(render_sections(entry))["出力"])


def _fields_entry() -> dict[str, Any]:
    """手書きの説明を持つ項目と、持たない項目を含む MCP の項目。"""
    fields = {
        "branch": {"type": "string", "description": "Branch created"},
        "stackedOn": {
            "anyOf": [{"type": "integer"}, {"type": "null"}],
            "description": "Stacked",
        },
        "dryRun": {"type": "boolean", "const": True},
    }
    return _mcp_entry(fields, {"fields": {"branch": "作ったブランチ"}})


@allure.title("MCP の項目の表は、手書きの説明があれば、スキーマの説明の代わりに使う")
def test_mcp_fields_table_uses_authored_text() -> None:
    """手書きの説明を持つ項目を含む MCP の出力を、`render_sections` で変換した場合のテストです。手書きの説明が使われ、スキーマの `description` が含まれないことを確認します。"""
    with given_step("手書きの説明を持つ項目と持たない項目を含む、MCP の出力の定義がある"):
        entry = _fields_entry()
    with when_step("出力の節を描く"):
        text = _output_section(entry)
    with then_step("手書きの説明が使われ、スキーマの説明は表示されない"):
        assert "作ったブランチ" in text
        assert "Branch created" not in text


@allure.title("MCP の項目の表は、複数の型を 1 つの欄にまとめ、定数の値を表示する")
def test_mcp_fields_table_joins_types_and_shows_constants() -> None:
    """`integer` か `null` になる項目と、定数を持つ項目を含む MCP の出力を変換した場合のテストです。型が 1 つの欄にまとめて表示され、定数の値が表示されることを確認します。"""
    with given_step("手書きの説明を持つ項目と持たない項目を含む、MCP の出力の定義がある"):
        entry = _fields_entry()
    with when_step("出力の節を描く"):
        text = _output_section(entry)
    with then_step("複数の型が 1 つの欄にまとまり、定数の値が表示される"):
        assert "integer \\| null" in text
        assert "     - true" in text


@allure.title("MCP の項目の表は、共通の項目と共通の出力の見出しを省略する")
def test_mcp_fields_table_skips_common_fields() -> None:
    """共通の項目を持つ MCP の出力を、`render_sections` で変換した場合のテストです。共通の項目と共通の出力の見出しが含まれないことを確認します。"""
    with given_step("手書きの説明を持つ項目と持たない項目を含む、MCP の出力の定義がある"):
        entry = _fields_entry()
    with when_step("出力の節を描く"):
        text = _output_section(entry)
    with then_step("共通の項目も共通の出力の見出しも表示されない"):
        for name in ("kind", "detail", "log", "warnings", "artifacts"):
            assert f"``{name}``" not in text
        assert COMMON_OUTPUT_TITLE not in text


@allure.title("ツールごとの項目がない MCP は、項目がない旨の文を表示する")
def test_mcp_without_tool_fields_says_there_is_nothing() -> None:
    """ツールごとの項目を持たない MCP の出力を、`render_sections` で変換した場合のテストです。「ツールごとに返す項目はありません。」の文が表示され、項目名の見出しが含まれないことを確認します。"""
    with given_step("ツールごとの項目を持たない MCP の出力の定義がある"):
        entry = _mcp_entry({})
    with when_step("出力の節を描く"):
        text = _output_section(entry)
    with then_step("項目がない旨の文が表示され、項目名の見出しは表示されない"):
        assert MCP_FIELDS_EMPTY == "ツールごとに返す項目はありません。"
        assert MCP_FIELDS_EMPTY in text
        assert "項目名" not in text


def _tool_entry() -> dict[str, Any]:
    """引数・エラー・使用例を持つ MCP の項目。"""
    return {
        **_mcp_entry({"branch": {"type": "string"}}),
        "input": {
            "type": "object",
            "properties": {"target": {"type": "string"}, "force": {"type": "boolean"}},
            "required": ["target"],
        },
        "exit_status": [{"kind": "target-missing", "when": "対象がありません。"}],
        "examples": [{"arguments": {"target": "x", "force": True}, "note": "x を動かします。"}],
    }


@allure.title("MCP の項目の出力には、標準出力の文を表示しない")
def test_stdout_sentence_is_not_in_the_output_of_mcp_entries() -> None:
    """MCP の項目の出力を変換した場合のテストです。引数やエラーの有無にかかわらず、出力の節に標準出力に関する文が含まれないことを確認します。"""
    with given_step("引数とエラーを持たない MCP の項目と、持つ MCP の項目がある"):
        entry = _mcp_entry({"branch": {"type": "string"}})
        tool = _tool_entry()
    with when_step("2 つの項目の出力の節を描く"):
        plain = _output_section(entry)
        full = _output_section(tool)
    with then_step("どちらの出力の節にも標準出力の文が含まれない"):
        assert "標準出力" not in plain
        assert "標準出力" not in full


@allure.title("MCP の引数は `mcparg` で表す")
def test_mcp_arguments_use_mcparg() -> None:
    """MCP の項目を `render_sections` で変換した場合の、引数の節のテストです。引数の節に `mcparg` が使われ、`option` が使われないことを確認します。"""
    with given_step("引数と使用例を持つ MCP の項目がある"):
        entry = _tool_entry()
    with when_step("項目の節を描く"):
        sections = dict(render_sections(entry))
    with then_step("引数が `mcparg` で表される"):
        arguments = "\n".join(sections["引数"])
        assert ".. mcparg:: target" in arguments and ".. mcparg:: force" in arguments
        assert ".. option::" not in arguments


@allure.title("MCP の使用例は、`tools/call` の引数の JSON にする")
def test_mcp_examples_are_tools_call_params() -> None:
    """MCP の項目を `render_sections` で変換した場合の、使用例の節のテストです。使用例が `name` と `arguments` を持つ JSON になることを確認します。"""
    with given_step("引数と使用例を持つ MCP の項目がある"):
        entry = _tool_entry()
    with when_step("項目の節を描く"):
        sections = dict(render_sections(entry))
    with then_step("使用例が `tools/call` の引数の JSON になる"):
        examples = "\n".join(sections["使用例"])
        assert ".. code-block:: json" in examples
        body = examples.split(".. code-block:: json", 1)[1]
        assert json.loads(body) == {
            "name": "sample_tool",
            "arguments": {"target": "x", "force": True},
        }


@allure.title("エラーの表は、エラー名と説明の 2 つの列を持ち、項目の最後の節になる")
def test_failures_table_has_two_columns_and_is_the_last_section() -> None:
    """エラーを持つ MCP の項目を変換した場合のテストです。エラーの表がエラー名と説明の列だけを持ち、エラーの節が最後に表示されることを確認します。"""
    with given_step("エラーを持つ MCP の項目がある"):
        entry = _tool_entry()
    with when_step("項目の節を描く"):
        sections = render_sections(entry)
    with then_step("エラーの表がエラー名と説明の列だけを持ち、最後の節になる"):
        failures = "\n".join(dict(sections)["エラー"])
        assert "エラー名" in failures and "target-missing" in failures
        assert "終了コード" not in failures
        assert [title for title, _ in sections][-1] == "エラー"


def _action_entry(**extra: Any) -> dict[str, Any]:
    """action の面だけを持つ項目。extra に action の outputs などを足す。"""
    return {
        "surfaces": {"action": {"path": "packages/pecot-actions/sample-run"}},
        "input": {
            "type": "object",
            "properties": {"token": {"type": "string"}, "dry-run": {"type": "string"}},
            "required": ["token"],
        },
        "output": {"format": "text", "description": "動かした結果を、ログに 1 行ずつ出します。"},
        "exit_status": [{"kind": "github-auth", "when": "トークンがありません。"}],
        "examples": [{"arguments": {"token": "${{ secrets.T }}"}, "note": "動かします。"}],
        **extra,
    }


@allure.title("action の入力は `actioninput` で書く")
def test_action_inputs_use_actioninput() -> None:
    """action の面だけを持つ項目を変換した場合の、入力の節のテストです。入力を `actioninput` の項目で書き、引数の節を持たないことを確認します。"""
    with given_step("action の面だけを持つ項目がある"):
        entry = _action_entry()
    with when_step("項目の節を描く"):
        sections = dict(render_sections(entry))
    with then_step("入力が `actioninput` で表され、引数の節は表示されない"):
        assert "引数" not in sections
        inputs = "\n".join(sections["入力"])
        assert ".. actioninput:: token" in inputs and ".. actioninput:: dry-run" in inputs
        assert ".. option::" not in inputs and ".. mcparg::" not in inputs


@allure.title("action の使用例は、ワークフローの step の形で書く")
def test_action_examples_are_workflow_steps() -> None:
    """action の面だけを持つ項目を変換した場合の、使用例の節のテストです。使用例を `uses:` と `with:` を持つ YAML の step で表示することを確認します。"""
    with given_step("action の面だけを持つ項目がある"):
        entry = _action_entry()
    with when_step("項目の節を描く"):
        sections = dict(render_sections(entry))
    with then_step("使用例がワークフローの step の YAML になる"):
        examples = "\n".join(sections["使用例"])
        assert ".. code-block:: yaml" in examples
        assert "- uses: pecotcraft/pecot/packages/pecot-actions/sample-run@<ref>" in examples
        assert "token: ${{ secrets.T }}" in examples


@allure.title("action の出力は、ログの説明と action の outputs の表を表示する")
def test_action_output_has_the_log_and_the_outputs() -> None:
    """`outputs` を持つ action の項目を変換した場合の、出力の節のテストです。ログの説明と `action の outputs` の表を表示することを確認します。"""
    with given_step("`outputs` を持つ action の項目がある"):
        entry = _action_entry(action={"outputs": {"proceed": "Whether to go on"}})
    with when_step("項目の節を描く"):
        sections = dict(render_sections(entry))
    with then_step("出力の節にログの説明と action の outputs が表示される"):
        output = "\n".join(sections["出力"])
        assert "動かした結果を、ログに 1 行ずつ出します。" in output
        assert "action の outputs" in output and "``proceed``" in output


@allure.title("action のエラーの節には、終了コードを表示しない")
def test_action_failures_have_no_exit_code() -> None:
    """`outputs` を持つ action の項目を変換した場合の、エラーの節のテストです。終了コードを表示しないことを確認します。"""
    with given_step("`outputs` を持つ action の項目がある"):
        entry = _action_entry(action={"outputs": {"proceed": "Whether to go on"}})
    with when_step("項目の節を描く"):
        sections = dict(render_sections(entry))
    with then_step("エラーの節に終了コードが表示されない"):
        assert "終了コード" not in "\n".join(sections["エラー"])


def _targets_repo(root: Path) -> None:
    """`targets.json` で root を持つ `acts` と、持たない `p` の定義書を作る。"""
    (root / "tools" / "docs-site").mkdir(parents=True)
    (root / "tools" / "docs-site" / "targets.json").write_text(
        json.dumps({"format": 1, "plugins": {"acts": {"root": "acts"}, "p": {}}}),
        encoding="utf-8",
    )
    for directory in ("acts/interface", "plugins/p/interface"):
        (root / directory).mkdir(parents=True)
        (root / directory / "generated.json").write_text("{}", encoding="utf-8")


@allure.title("定義書の場所は、targets.json に root があれば、その下を指す")
def test_interface_dir_follows_the_root_in_targets_json(tmp_path: Path) -> None:
    """`targets.json` で `root` を持つ項目について `interface_dir` を呼んだ場合のテストです。`root` の下の `interface` を返すことを確認します。"""
    with given_step("`targets.json` で root を持つ定義書と、plugins の下の定義書がある"):
        _targets_repo(tmp_path)
    with when_step("root を持つ項目の定義書の場所を求める"):
        acts = interface_dir(tmp_path, "acts")
    with then_step("root の下の interface を指す"):
        assert acts == tmp_path / "acts" / "interface"


@allure.title("定義書の場所は、targets.json に root が無ければ、plugins の下を指す")
def test_interface_dir_falls_back_to_plugins(tmp_path: Path) -> None:
    """`targets.json` で `root` を持たない項目について `interface_dir` を呼んだ場合のテストです。`plugins/<名前>/interface` を返すことを確認します。"""
    with given_step("`targets.json` で root を持つ定義書と、plugins の下の定義書がある"):
        _targets_repo(tmp_path)
    with when_step("root を持たない項目の定義書の場所を求める"):
        plugin = interface_dir(tmp_path, "p")
    with then_step("plugins の下の interface を指す"):
        assert plugin == tmp_path / "plugins" / "p" / "interface"


@allure.title("サイトに載せるプラグインには、root を持つ項目も plugins の下の項目も含める")
def test_interface_plugins_include_both_kinds_of_root(tmp_path: Path) -> None:
    """`targets.json` で `root` を持つ項目と持たない項目について `interface_plugins` を呼んだ場合のテストです。両方の名前を並べて返すことを確認します。"""
    with given_step("`targets.json` で root を持つ定義書と、plugins の下の定義書がある"):
        _targets_repo(tmp_path)
    with when_step("サイトに載せるプラグインを求める"):
        plugins = interface_plugins(tmp_path)
    with then_step("両方のプラグインの名前が返る"):
        assert plugins == ["acts", "p"]


@allure.title("MCP の出力は、プラグインの共通の項目の節へのリンクを表示する")
def test_mcp_output_links_to_common_fields_of_the_plugin() -> None:
    """プラグインの名前を持つ MCP の項目を変換した場合のテストです。共通の出力の節への `ref` が含まれ、型を閉じていない旨の文が含まれないことを確認します。"""
    with given_step("プラグインの名前を持つ MCP の項目がある"):
        entry = {**_mcp_entry({"branch": {"type": "string"}}), PLUGIN_KEY: "sample"}
    with when_step("出力の節を描く"):
        text = _output_section(entry)
    with then_step("共通の出力の節へのリンクが表示される"):
        assert f":ref:`{COMMON_OUTPUT_TITLE} <{common_output_label('sample')}>`" in text
        assert "型を閉じていません" not in text


COMMON_PAGE = """\
.. _iface-common-output-sample:

出力
====

.. iface-common-output:: sample
"""


@allure.title("共通の出力のページには、共通の項目の名前と説明を表示する")
def test_common_output_page_has_fields(tmp_path: Path, capfd: pytest.CaptureFixture[str]) -> None:
    """`iface-common-output` を含むページを追加してビルドした場合の、共通のページのテストです。4 つの項目の名前と説明が表示されることを確認します。"""
    with given_step("`iface-common-output` を含むページがある"):
        files = {
            "index.rst": PAGES_INDEX + "\n.. toctree::\n\n   common\n",
            "common.rst": COMMON_PAGE,
        }
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True)
    with then_step("共通のページに 4 つの項目の名前と説明が表示される"):
        assert built.code == 0, built.warnings
        section = text_of(built.html("common.html"))
        for name, text in {
            "kind": "失敗の種別です。",
            "detail": "失敗の文です。",
            "log": "子プロセスの出力です。",
            "warnings": "警告の文です。",
        }.items():
            assert name in section
            assert text in section


@allure.title("ツールのページは、共通の出力のページへリンクし、共通の項目の名前を表示しない")
def test_tool_page_links_to_common_output_page(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """`iface-common-output` を含むページを追加してビルドした場合の、ツールのページのテストです。共通のページへのリンクがあり、共通の項目の名前を重複して表示しないことを確認します。"""
    with given_step("`iface-common-output` を含むページがある"):
        files = {
            "index.rst": PAGES_INDEX + "\n.. toctree::\n\n   common\n",
            "common.rst": COMMON_PAGE,
        }
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True)
    with then_step("ツールのページに共通のページへのリンクがあり、共通の項目の名前は表示されない"):
        assert built.code == 0, built.warnings
        page = built.html("_generated/sample/sample_two.html")
        assert f'href="../../common.html#{common_output_label("sample")}"' in page
        assert (
            '<code class="docutils literal notranslate"><span class="pre">kind</span></code>'
            not in page
        )


@allure.title("リソースの表は、`summary` があればそれを、なければ `description` を説明の列に使う")
def test_resources_table_uses_summary_or_description(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """`iface-resources` を含むページをビルドした場合のテストです。表の見出しが URI・名前・説明・MIME タイプになり、各行の説明が `summary` か `description` から作られることを確認します。"""
    with given_step("`iface-resources` を含むページがある"):
        files = {
            "index.rst": PAGES_INDEX + "\n.. toctree::\n\n   resources\n",
            "resources.rst": "Resources\n=========\n\n.. iface-resources:: sample\n",
        }
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True)
    with then_step("リソースの表の説明の列が `summary` か `description` から作られる"):
        assert built.code == 0, built.warnings
        page = built.html("resources.html")
        headers = re.findall(r'<th class="head"><p>(.*?)</p></th>', page)
        assert headers == ["URI", "名前", "説明", "MIME タイプ"]
        rows = [
            [text_of(cell) for cell in re.findall(r"<td><p>(.*?)</p></td>", row, re.S)]
            for row in re.findall(r"<tr class=\"row-(?:odd|even)\">(.*?)</tr>", page, re.S)
            if "<td>" in row
        ]
        assert rows == [
            ["sample://note/one", "note-one", "1 つ目のメモです。", "text/markdown"],
            ["sample://note/two", "note-two", "The second note.", "text/markdown"],
        ]


# ---------------------------------------------------------------- サイトに載せるプラグイン

REPO = DOCS.parents[2]


@allure.title("サイトに載せるプラグインは、`targets.json` のプラグインと一致する")
def test_interface_plugins_are_the_plugins_in_targets_json() -> None:
    """実際のリポジトリで `interface_plugins` を呼んだ場合のテストです。返り値が、`targets.json` の `plugins` を並べ替えた一覧と一致することを確認します。"""
    with given_step("リポジトリの `targets.json` がある"):
        targets = json.loads((DOCS.parent / "targets.json").read_text(encoding="utf-8"))
    with when_step("リポジトリからサイトに載せるプラグインを求める"):
        plugins = interface_plugins(REPO)
    with then_step("プラグインの一覧が `targets.json` のプラグインと一致する"):
        assert plugins == sorted(targets["plugins"])


@allure.title(
    "`conf.py` は、サイトのレポートに含むプラグインとして、載せるプラグインのすべてを設定する"
)
def test_conf_lists_the_plugins_on_the_site(monkeypatch: pytest.MonkeyPatch) -> None:
    """開発版の環境変数を指定して `conf.py` を実行した場合のテストです。サイトの値の `report_plugins` が、`site_plugins` の返り値と一致することを確認します。"""
    with given_step("開発版の環境変数がある"):
        monkeypatch.setenv("PECOT_SITE_SIDE", "dev")
    with when_step("`conf.py` を実行する"):
        conf = runpy.run_path(str(DOCS / "conf.py"))
    with then_step("レポートに含むプラグインが、サイトに載せるプラグインのすべてになる"):
        assert conf["_site"]["report_plugins"] == site_plugins(REPO)


@allure.title("ツールのページの題は表示名にして、ツール名はその下に表示する")
def test_tool_page_title_is_the_display_name_with_the_tool_name_below(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """表示名を持つ項目のページを生成してビルドした場合のテストです。題が表示名になり、ツール名が添えられることを確認します。"""
    with given_step("定義書ごとのページを生成する索引のページがある"):
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True)
    with then_step("ページの題が表示名になり、ツール名がその下に表示される"):
        assert built.code == 0
        page = built.html("_generated/sample/sample_two.html")
        assert re.search(r"<h1>Sample two<a ", page)
        assert re.search(r'<p class="iface-tool-name">.*sample_two', page)


@allure.title("表示名の無い action の項目のページは、`name` を題にして、ツール名を添えない")
def test_action_page_title_is_the_name_without_the_tool_name(
    tmp_path: Path, capfd: pytest.CaptureFixture[str]
) -> None:
    """表示名を持たない action の項目のページを生成してビルドした場合のテストです。`name` が題になり、添え書きが含まれないことを確認します。"""
    with given_step("定義書ごとのページを生成する索引のページがある"):
        files = {"index.rst": PAGES_INDEX}
    with when_step("Sphinx でドキュメントをビルドする"):
        built = build(tmp_path, capfd, files=files, pages=True)
    with then_step("ページの題が name になり、ツール名の添え書きは表示されない"):
        assert built.code == 0
        one = built.html("_generated/sample/one-run.html")
        assert re.search(r"<h1>one run<a ", one)
        assert "iface-tool-name" not in one
