"""pages_site/store.py のテスト。側の確かめ（SideCheck）と、保管ブランチの組み立て・push（StoreLayout）。"""

from __future__ import annotations

import importlib.util
import io
import json
import os
import subprocess
import sys
import tarfile
from collections.abc import Callable
from pathlib import Path
from types import ModuleType

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output, run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

_REPO = Path(__file__).resolve().parents[3]
_STORE = _REPO / "libs/ci/src/pages_site/store.py"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("pages_store", _STORE)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["pages_store"] = module
    spec.loader.exec_module(module)
    return module


store = _load()


# --- SideCheck -------------------------------------------------------------


def _add_file(tar: tarfile.TarFile, name: str, body: str = "") -> None:
    data = body.encode()
    info = tarfile.TarInfo(name)
    info.size = len(data)
    tar.addfile(info, io.BytesIO(data))


def _add(tar: tarfile.TarFile, name: str, kind: bytes, linkname: str = "") -> None:
    info = tarfile.TarInfo(name)
    info.type = kind
    info.linkname = linkname
    tar.addfile(info)


def _tar(tmp_path: Path, build: Callable[[tarfile.TarFile], None]) -> Path:
    path = tmp_path / "side.tar"
    with tarfile.open(path, "w") as tar:
        build(tar)
    return path


def _page(*links: str) -> str:
    anchors = "".join(f'<a href="{link}">x</a>' for link in links)
    return f"<html><head></head><body>{anchors}</body></html>"


def _sphinx_like(tar: tarfile.TarFile) -> None:
    _add(tar, ".", tarfile.DIRTYPE)
    _add(tar, "./guides", tarfile.DIRTYPE)
    _add_file(
        tar,
        "./index.html",
        '<html><head><link rel="stylesheet" href="_static/pygments.css?v=e72c8e07">'
        '<script src="_static/doc.js"></script></head><body>'
        '<a href="#content">skip</a><a href="guides/">guides</a>'
        '<a href="guides/a.html#sec">a</a><a href="_sources/index.rst.txt">source</a>'
        '<a href="https://github.com/pecotcraft/pecot">gh</a><a href="//cdn.example/x.js">cdn</a>'
        '<a href="mailto:a@example.com">mail</a><a href="/pecot/dev/">dev</a>'
        '<a href="/pecot/pr/9/">pr</a><a href="?q=1">self</a><a href="">empty</a></body></html>',
    )
    _add_file(tar, "./_static/pygments.css", "")
    _add_file(tar, "./_static/doc.js", "")
    _add_file(tar, "./_sources/index.rst.txt", "")
    _add_file(tar, "./guides/index.html", _page("../index.html", "a.html", "../_static/doc.js"))
    _add_file(tar, "./guides/a.html", _page("./", "../", "index.html#top", "%61.html"))


@allure.title(
    "Sphinx が出力する形の側は、`./` 始まりのリンクや外部 URL を含んでいても、問題なしと判定する"
)
def test_side_check_passes_sphinx_like_tree(tmp_path: Path) -> None:
    """`side_check` に Sphinx の出力に似た tar を渡した場合のテストです。`./` で始まるリンク、クエリ、断片、ディレクトリへのリンク、外部の URL、`/pecot/` 内の行き来があっても、指摘が 1 件も返らないことを確認します。"""
    with given_step("Sphinx の出力に似た tar を用意する"):
        tar = _tar(tmp_path, _sphinx_like)
    with when_step("側の確認する"):
        problems = store.side_check(tar)
    with then_step("指摘が 1 件も返らない"):
        # `./` 始まり・クエリ・断片・ディレクトリへのリンク・外の URL・/pecot/ の行き来はどれも問題にしない。
        # Sphinx は _sources を出す（html_copy_source の既定）。実物の _build でも切れたリンクは無かった。
        assert problems == []


@allure.title("側の tar に {member} のような危険なメンバーがあると、理由を示して指摘する")
@pytest.mark.parametrize(
    ("member", "kind", "linkname", "expected"),
    [
        ("/etc/passwd", tarfile.REGTYPE, "", "`/etc/passwd`: 絶対パスです"),
        ("./a/../../x", tarfile.REGTYPE, "", "`./a/../../x`: `..` を含みます"),
        ("./link", tarfile.SYMTYPE, "/etc/passwd", "`./link`: シンボリックリンクです"),
        ("./hard", tarfile.LNKTYPE, "index.html", "`./hard`: ハードリンクです"),
        (
            "./fifo",
            tarfile.FIFOTYPE,
            "",
            "`./fifo`: 通常のファイルとディレクトリのどちらでもありません",
        ),
        (
            "./dev0",
            tarfile.CHRTYPE,
            "",
            "`./dev0`: 通常のファイルとディレクトリのどちらでもありません",
        ),
        (
            "./blk",
            tarfile.BLKTYPE,
            "",
            "`./blk`: 通常のファイルとディレクトリのどちらでもありません",
        ),
    ],
)
def test_side_check_rejects_unsafe_members(
    tmp_path: Path, member: str, kind: bytes, linkname: str, expected: str
) -> None:
    """`side_check` に、絶対パス、`..` を含むパス、シンボリックリンク、ハードリンク、特殊ファイルを含む tar を渡した場合のテストです。それぞれのメンバーについて、期待する理由を示した指摘が 1 件だけ返ることを確認します。"""
    with given_step("危険なメンバーを含む tar を用意する"):

        def build(tar: tarfile.TarFile) -> None:
            _add_file(tar, "./index.html", _page())
            if kind == tarfile.REGTYPE:
                _add_file(tar, member, "x")
            else:
                _add(tar, member, kind, linkname)

        tar = _tar(tmp_path, build)
    with when_step("側の確認する"):
        problems = store.side_check(tar)
    with then_step("期待する理由を示した指摘が 1 件だけ返る"):
        assert problems == [expected]


@allure.title("側の中のリンクの先が存在しない場合は、リンクごとに指摘する")
def test_side_check_rejects_broken_internal_links(tmp_path: Path) -> None:
    """存在しないファイルやディレクトリ、側の外、サイトの外の絶対パスを指すリンクを含む tar を `side_check` に渡した場合のテストです。ページとリンクの組ごとに、先がない旨か、側の外を指す旨の指摘が返ることを確認します。"""
    with given_step("切れた内部リンクを持つ tar を用意する"):

        def build(tar: tarfile.TarFile) -> None:
            _add_file(
                tar,
                "./index.html",
                _page(
                    "missing.html", "nodir/", "../outside.html", "/other/x.html", "/pecot/nowhere/"
                ),
            )
            _add_file(tar, "./sub/page.html", '<img src="../img/none.png">')

        tar = _tar(tmp_path, build)
    with when_step("側の確認する"):
        problems = store.side_check(tar)
    with then_step("リンクごとに、先がない旨か側の外を指す旨の指摘が返る"):
        assert problems == [
            "`index.html`: `missing.html` の先がありません",
            "`index.html`: `nodir/` の先がありません",
            "`index.html`: `../outside.html` は側の外を指します",
            "`index.html`: `/other/x.html` はサイトの外の絶対パスです",
            "`sub/page.html`: `../img/none.png` の先がありません",
        ]


_REPORT_LINKS = (
    "test-report/index.html",
    "test-report/index.html?tags=PW-A-01",
    "test-report/",
    "./test-report/index.html#x",
)


def _with_report_links(tar: tarfile.TarFile) -> None:
    _add_file(tar, "./index.html", _page(*_REPORT_LINKS))
    # _generated の下のページは、側のルートまで戻ってからレポートを指す。
    _add_file(tar, "./_generated/p/tool.html", _page("../../test-report/index.html?tags=PW-B-02"))


@allure.title(
    "テストレポートへのリンクは、`report_links` を指定した場合だけ許可し、指定しなければ指摘する"
)
def test_side_check_lets_report_links_through_only_when_asked(tmp_path: Path) -> None:
    """`test-report/` への相対リンクを含む tar を `side_check` に渡した場合のテストです。`report_links=True` では指摘がなく、指定しない場合は、すべてのリンクについて先がない旨の指摘が返ることを確認します。"""
    with given_step("レポートへのリンクを持つ tar を用意する"):
        tar = _tar(tmp_path, _with_report_links)
    with when_step("リンクの許可を変えて側の確認する"):
        allowed = store.side_check(tar, report_links=True)
        refused = store.side_check(tar)
    with then_step("許可したときだけレポートへのリンクが通る"):
        assert allowed == []
        assert refused == [
            "`_generated/p/tool.html`: `../../test-report/index.html?tags=PW-B-02` の先がありません",
            *(f"`index.html`: `{link}` の先がありません" for link in _REPORT_LINKS),
        ]


@allure.title("`report_links` を指定しても、テストレポート以外へのリンクは引き続き確認する")
def test_side_check_report_links_still_check_other_links(tmp_path: Path) -> None:
    """`report_links=True` で、`test-reports/` のようにレポートに似た別の名前のリンクを含む tar を渡した場合のテストです。そのリンクについて、先がない旨の指摘が返ることを確認します。"""
    with given_step("レポートに似た別の名前へのリンクだけを持つ tar を用意する"):
        tar = _tar(tmp_path, lambda t: _add_file(t, "./index.html", _page("test-reports/x.html")))
    with when_step("レポートへのリンクを許可して側の確認する"):
        problems = store.side_check(tar, report_links=True)
    with then_step("そのリンクについて先がない旨の指摘が返る"):
        assert problems == ["`index.html`: `test-reports/x.html` の先がありません"]


@allure.title("`report_links` を指定した場合は、側の中に `test-report/` があると指摘する")
def test_side_check_with_report_links_refuses_a_test_report_dir(tmp_path: Path) -> None:
    """側の中に `test-report/` のディレクトリがある tar を渡した場合のテストです。保管がレポートを置く場所なので、`report_links=True` では指摘が返り、指定しない PR 版では指摘が返らないことを確認します。"""
    with given_step("test-report ディレクトリを持つ tar を用意する"):

        def build(tar: tarfile.TarFile) -> None:
            _add_file(tar, "./index.html", _page("test-report/index.html"))
            _add(tar, "./test-report", tarfile.DIRTYPE)
            _add_file(tar, "./test-report/index.html", "own")
            _add_file(tar, "./test-report/history.jsonl", "")

        tar = _tar(tmp_path, build)
    with when_step("リンクの許可を変えて側の確認する"):
        refused = store.side_check(tar, report_links=True)
        # PR 版は保管でレポートを置かないので、側の中身として扱う。
        passed = store.side_check(tar)
    with then_step("許可したときだけ test-report ディレクトリが指摘される"):
        assert refused == ["`./test-report`: `test-report/` は保管でレポートを置く所です"]
        assert passed == []


def _report_tree(tar: tarfile.TarFile, history: str | None = None) -> None:
    """レポートの木。history を渡すと、保管に置かない `history.jsonl` を直下に足す。"""
    _add(tar, ".", tarfile.DIRTYPE)
    _add_file(tar, "./index.html", '<html><script src="app.js"></script></html>')
    _add_file(tar, "./app.js", "")
    _add(tar, "./data", tarfile.DIRTYPE)
    _add_file(tar, "./data/a.json", "{}")
    if history is not None:
        _add_file(tar, "./history.jsonl", history)


@allure.title("履歴を持たない {side} のレポートの tar は、問題なしと判定する")
@pytest.mark.parametrize("side", ["release", "dev"])
def test_report_check_passes_a_report_tree(tmp_path: Path, side: str) -> None:
    """`index.html` とデータのファイルを含み、`history.jsonl` を含まないレポートの tar を `report_check` に渡した場合のテストです。開発版とリリース版のどちらでも、指摘が 1 件も返らないことを確認します。"""
    with given_step("履歴の無いレポートの tar を用意する"):
        tar = _tar(tmp_path, _report_tree)
    with when_step("レポートの確認する"):
        problems = store.report_check(tar, side)
    with then_step("指摘が 1 件も返らない"):
        assert problems == []


@allure.title(
    "{side} のレポートの tar の直下に履歴（{param_id}）があると、保管に置かない旨を指摘する"
)
@pytest.mark.parametrize("side", ["release", "dev"])
@pytest.mark.parametrize(
    "history", ['{"uuid":"a"}\n', "", "NaN\n"], ids=["readable", "empty", "unreadable"]
)
def test_report_check_refuses_history_in_the_tar(tmp_path: Path, side: str, history: str) -> None:
    """読める・空・読めない `history.jsonl` を直下に含むレポートの tar を `report_check` に渡した場合のテストです。側と中身によらず、`history.jsonl` は保管に置かない旨の指摘が 1 件だけ返ることを確認します。"""
    with given_step("履歴を持つレポートの tar を用意する"):
        tar = _tar(tmp_path, lambda t: _report_tree(t, history))
    with when_step("レポートの確認する"):
        problems = store.report_check(tar, side)
    with then_step("保管に置かない旨の指摘が 1 件だけ返る"):
        assert problems == ["`history.jsonl` は保管に置きません"]


@allure.title("レポートの tar の下のディレクトリにある `history.jsonl` は、指摘しない")
def test_report_check_ignores_history_below_the_root(tmp_path: Path) -> None:
    """`data/history.jsonl` を含むリリース版のレポートの tar を `report_check` に渡した場合のテストです。直下の `history.jsonl` だけを保管の履歴として扱い、指摘が 1 件も返らないことを確認します。"""
    with given_step("下のディレクトリに履歴と同じ名前のファイルを持つ tar を用意する"):

        def build(tar: tarfile.TarFile) -> None:
            _report_tree(tar)
            _add_file(tar, "./data/history.jsonl", "{}\n")

        tar = _tar(tmp_path, build)
    with when_step("レポートの確認する"):
        problems = store.report_check(tar, "release")
    with then_step("指摘が 1 件も返らない"):
        assert problems == []


@allure.title("{side} のレポートの tar に `index.html` が存在しないと、存在しない旨を指摘する")
@pytest.mark.parametrize("side", ["release", "dev"])
def test_report_check_needs_index(tmp_path: Path, side: str) -> None:
    """`index.html` を含まないレポートの tar を `report_check` に渡した場合のテストです。開発版とリリース版のどちらでも、`index.html` が存在しない旨の指摘が 1 件だけ返ることを確認します。"""
    with given_step("index.html の無いレポートの tar を用意する"):
        tar = _tar(tmp_path, lambda t: _add_file(t, "./a.js"))
    with when_step("レポートの確認する"):
        problems = store.report_check(tar, side)
    with then_step("index.html が存在しない旨の指摘が 1 件だけ返る"):
        assert problems == ["`index.html` がありません"]


@allure.title("レポートの確認に PR 版の側を渡すと、例外が発生する")
def test_report_check_refuses_other_sides(tmp_path: Path) -> None:
    """`report_check` に、開発版とリリース版のどちらでもない `pr` の側を渡した場合のテストです。側が不正である旨の `ValueError` が発生することを確認します。"""
    with given_step("レポートの tar を用意する"):
        tar = _tar(tmp_path, _report_tree)
    with when_step("PR 版の側を指定してレポートの確認する"):
        with pytest.raises(ValueError, match="レポートの側") as stopped:
            store.report_check(tar, "pr")
    with then_step("側が不正である旨の例外が発生する"):
        assert isinstance(stopped.value, ValueError)


@allure.title("レポートの確認でも、側の確認と同じ危険なメンバーを指摘する")
def test_report_check_also_runs_side_check(tmp_path: Path) -> None:
    """シンボリックリンクを含むレポートの tar を `report_check` に渡した場合のテストです。側の確認と同じ、シンボリックリンクである旨の指摘が返ることを確認します。"""
    with given_step("シンボリックリンクを含むレポートの tar を用意する"):

        def build(tar: tarfile.TarFile) -> None:
            _report_tree(tar)
            _add(tar, "./link", tarfile.SYMTYPE, "/etc/passwd")

        tar = _tar(tmp_path, build)
    with when_step("レポートの確認する"):
        problems = store.report_check(tar, "release")
    with then_step("側の確認と同じ、シンボリックリンクである旨の指摘が返る"):
        assert problems == ["`./link`: シンボリックリンクです"]


_ATTACHED_PAGE = '<html><script src="/@fs/x/main.ts"></script><a href="none.html">x</a></html>'


@allure.title("{side} のレポートの確認では、テストの添付ファイルの HTML のリンクを検査しない")
@pytest.mark.parametrize("side", ["release", "dev"])
def test_report_check_skips_links_in_attachments(tmp_path: Path, side: str) -> None:
    """サイトの外の絶対パスと、存在しないファイルへのリンクを含む HTML を `data/attachments/` に置いたレポートの tar を、`report_check` に渡した場合のテストです。開発版とリリース版のどちらでも、指摘が 1 件も返らないことを確認します。"""
    with given_step("切れたリンクを含む HTML を添付したレポートの tar を用意する"):

        def build(tar: tarfile.TarFile) -> None:
            _report_tree(tar)
            _add_file(tar, "./data/attachments/a.html", _ATTACHED_PAGE)

        tar = _tar(tmp_path, build)
    with when_step("レポートを確認する"):
        problems = store.report_check(tar, side)
    with then_step("指摘が 1 件も返らない"):
        assert problems == []


@allure.title("レポートの確認では、添付ファイルの外の HTML のリンクを検査する")
def test_report_check_still_checks_links_outside_attachments(tmp_path: Path) -> None:
    """`data/attachments/` と名前の先頭が同じ別のディレクトリの HTML に、切れたリンクがあるレポートの tar を `report_check` に渡した場合のテストです。その HTML のリンクが指摘されることを確認します。"""
    with given_step("添付ファイルの外の HTML に切れたリンクがあるレポートの tar を用意する"):

        def build(tar: tarfile.TarFile) -> None:
            _report_tree(tar)
            _add_file(tar, "./data/attachments-x/a.html", _ATTACHED_PAGE)

        tar = _tar(tmp_path, build)
    with when_step("レポートを確認する"):
        problems = store.report_check(tar, "dev")
    with then_step("HTML の 2 つのリンクを指摘する"):
        assert problems == [
            "`data/attachments-x/a.html`: `/@fs/x/main.ts` はサイトの外の絶対パスです",
            "`data/attachments-x/a.html`: `none.html` の先がありません",
        ]


@allure.title("レポートの確認では、添付ファイルのディレクトリにある危険なメンバーを指摘する")
def test_report_check_still_refuses_unsafe_attachments(tmp_path: Path) -> None:
    """`data/attachments/` にシンボリックリンクを含むレポートの tar を `report_check` に渡した場合のテストです。シンボリックリンクである旨の指摘が返ることを確認します。"""
    with given_step("添付ファイルのディレクトリにシンボリックリンクを含む tar を用意する"):

        def build(tar: tarfile.TarFile) -> None:
            _report_tree(tar)
            _add(tar, "./data/attachments/a.html", tarfile.SYMTYPE, "/etc/passwd")

        tar = _tar(tmp_path, build)
    with when_step("レポートを確認する"):
        problems = store.report_check(tar, "dev")
    with then_step("シンボリックリンクである旨の指摘が返る"):
        assert problems == ["`./data/attachments/a.html`: シンボリックリンクです"]


@allure.title("定義書の確認では、`data/attachments/` にある HTML のリンクも検査する")
def test_side_check_checks_links_in_a_data_attachments_dir(tmp_path: Path) -> None:
    """`data/attachments/` に、切れたリンクを含む HTML を置いた定義書の tar を `side_check` に渡した場合のテストです。リンクを検査しないのはレポートだけなので、リンクが指摘されることを確認します。"""
    with given_step("data/attachments/ の HTML に切れたリンクがある定義書の tar を用意する"):

        def build(tar: tarfile.TarFile) -> None:
            _sphinx_like(tar)
            _add_file(tar, "./data/attachments/a.html", _page("none.html"))

        tar = _tar(tmp_path, build)
    with when_step("側を確認する"):
        problems = store.side_check(tar, report_links=True)
    with then_step("リンクの先がない旨の指摘が返る"):
        assert problems == ["`data/attachments/a.html`: `none.html` の先がありません"]


@allure.title(
    "`check` コマンドは、指摘を Markdown の箇条書きで標準出力に表示し、終了コード 1 で終了する"
)
def test_check_cli_prints_markdown_and_fails(tmp_path: Path) -> None:
    """リンク切れのある tar に対して `store.py check` を実行した場合のテストです。終了コードが 1 になり、標準出力に指摘が箇条書きの 1 行で表示されることを確認します。"""
    with given_step("リンク切れのある tar を用意する"):
        tar = _tar(tmp_path, lambda t: _add_file(t, "./index.html", _page("gone.html")))
    with when_step("`check` コマンドを実行する"):
        result = run_attached(
            [sys.executable, str(_STORE), "check", str(tar)], capture_output=True, text=True
        )
    with then_step("終了コード 1 と、箇条書きの指摘が得られる"):
        assert (result.returncode, result.stdout) == (
            1,
            "- `index.html`: `gone.html` の先がありません\n",
        )


@allure.title(
    "`check` コマンドに {args} を指定すると、種類と側に応じて確認し、終了コード {code} で終了する"
)
@pytest.mark.parametrize(
    ("args", "code"),
    [
        ((), 1),
        (("--side", "pr"), 1),
        (("--side", "dev"), 0),
        (("--kind", "site", "--side", "release"), 0),
    ],
)
def test_check_cli_chooses_the_check_by_kind_and_side(
    tmp_path: Path, args: tuple[str, ...], code: int
) -> None:
    """テストレポートへのリンクを含む tar に対して、`--kind` と `--side` の組み合わせを変えて `store.py check` を実行した場合のテストです。指定なしと PR 版では終了コード 1、開発版とリリース版では 0 になることを確認します。"""
    with given_step("レポートへのリンクを持つ tar を用意する"):
        tar = _tar(tmp_path, _with_report_links)
    with when_step("種類と側を指定して `check` コマンドを実行する"):
        result = run_attached(
            [sys.executable, str(_STORE), "check", *args, str(tar)], capture_output=True, text=True
        )
    with then_step("種類と側に応じた終了コードが得られる"):
        assert result.returncode == code, result.stdout + result.stderr


@allure.title(
    "`check --kind report --side {side}` は、レポートの確認を使い、履歴を含む tar では終了コード 1 で終了する"
)
@pytest.mark.parametrize("side", ["release", "dev"])
def test_check_cli_report_uses_report_check(tmp_path: Path, side: str) -> None:
    """履歴を含まないレポートの tar と、`history.jsonl` も含む tar に対して、`--kind report` と側を指定して `store.py check` を実行した場合のテストです。前者は通り、後者は保管に置かない旨を表示して終了コード 1 になることを確認します。"""
    with given_step("履歴の無い tar と履歴を含む tar を用意する"):
        plain = tmp_path / "plain"
        plain.mkdir()
        index_only = _tar(plain, _report_tree)
        with_history = _tar(tmp_path, lambda t: _report_tree(t, ""))
        command = [sys.executable, str(_STORE), "check", "--kind", "report", "--side", side]
    with when_step("それぞれの tar に `check` コマンドを実行する"):
        passed = run_attached([*command, str(index_only)], capture_output=True, text=True)
        refused = run_attached([*command, str(with_history)], capture_output=True, text=True)
    with then_step("履歴の有無に応じた出力と終了コードが得られる"):
        assert (passed.returncode, passed.stdout) == (0, "")
        assert (refused.returncode, refused.stdout) == (
            1,
            "- `history.jsonl` は保管に置きません\n",
        )


@allure.title("`check --kind report` に {param_id} の側を渡すと、終了コード 2 で終了する")
@pytest.mark.parametrize("args", [(), ("--side", "pr")], ids=["no-side", "pr"])
def test_check_cli_report_needs_a_report_side(tmp_path: Path, args: tuple[str, ...]) -> None:
    """`--kind report` に、側を指定しない場合と PR 版を指定した場合の `store.py check` のテストです。引数の誤りとして終了コード 2 で終了し、標準エラー出力に `--side` の指定を求める旨が表示されることを確認します。"""
    with given_step("レポートの tar を用意する"):
        tar = _tar(tmp_path, _report_tree)
    with when_step("側を決めずに `check` コマンドを実行する"):
        result = run_attached(
            [sys.executable, str(_STORE), "check", "--kind", "report", *args, str(tar)],
            capture_output=True,
            text=True,
        )
    with then_step("終了コード 2 と、側を求める出力が得られる"):
        assert result.returncode == 2
        assert "--side dev か release" in result.stderr


@allure.title("`checker` は、種類と側に応じた確認の関数を返す")
def test_checker_follows_kind_and_side(tmp_path: Path) -> None:
    """`store.checker` に、種類と側の組み合わせを渡した場合のテストです。サイトではリンクの扱いが側で変わり、レポートではどちらの側も履歴を含む tar を断り、PR 版では例外が発生することを確認します。"""
    with given_step("レポートへのリンクを持つ tar と、履歴を持つレポートの tar を用意する"):
        links = _tar(tmp_path, _with_report_links)
        report = tmp_path / "report"
        report.mkdir()
        with_history = _tar(report, lambda t: _report_tree(t, '{"uuid":"a"}\n'))
    with when_step("種類と側を変えて確認の関数を選び、tar に適用する"):
        site_dev = store.checker("site", "dev")(links)
        site_release = store.checker("site", "release")(links)
        site_pr = store.checker("site", "pr")(links)
        report_problems = {
            side: store.checker("report", side)(with_history) for side in ("release", "dev")
        }
        with pytest.raises(ValueError, match="レポートの側") as stopped:
            store.checker("report", "pr")
    with then_step("サイトの確認は側でリンクの扱いを変え、レポートの確認は履歴を断る"):
        assert site_dev == []
        assert site_release == []
        assert site_pr != []
        for side in ("release", "dev"):
            assert report_problems[side] == ["`history.jsonl` は保管に置きません"], side
        assert isinstance(stopped.value, ValueError)


@allure.title("`extract` は、渡された確認の関数を使い、指摘があれば展開しない")
def test_extract_uses_the_given_check(tmp_path: Path) -> None:
    """テストレポートへのリンクを含む tar を `extract` に渡した場合のテストです。PR 版の確認では例外が発生して展開先が作られず、開発版の確認では展開が成功することを確認します。"""
    with given_step("レポートへのリンクを持つ tar を用意する"):
        tar = _tar(tmp_path, _with_report_links)
    with when_step("PR 版の確認と開発版の確認のそれぞれで tar を展開する"):
        with pytest.raises(ValueError, match="test-report/index.html") as stopped:
            store.extract(tar, tmp_path / "pr", check=store.side_check)
        store.extract(tar, tmp_path / "dev", check=store.checker("site", "dev"))
    with then_step("PR 版では展開が断られ、開発版では展開が成功する"):
        assert isinstance(stopped.value, ValueError)
        assert not (tmp_path / "pr").exists()
        assert (tmp_path / "dev" / "_generated/p/tool.html").is_file()


@allure.title("確認に通った tar は、中のファイルをすべて展開先に書き出す")
def test_extract_writes_checked_tree(tmp_path: Path) -> None:
    """Sphinx の出力に似た tar を `extract` に渡した場合のテストです。展開先にファイルがすべて書き出され、`index.html` などの内容が読めることを確認します。"""
    with given_step("Sphinx の出力に似た tar を用意する"):
        tar = _tar(tmp_path, _sphinx_like)
        dest = tmp_path / "out"
    with when_step("確認付きで tar を展開する"):
        store.extract(tar, dest, check=store.side_check)
    with then_step("展開先にファイルがすべて書き出される"):
        assert (dest / "guides/a.html").read_text(encoding="utf-8").startswith("<html>")
        assert sorted(p.relative_to(dest).as_posix() for p in dest.rglob("*") if p.is_file()) == [
            "_sources/index.rst.txt",
            "_static/doc.js",
            "_static/pygments.css",
            "guides/a.html",
            "guides/index.html",
            "index.html",
        ]


@allure.title("危険なメンバーを含む tar は、例外を発生させて展開先を作らない")
def test_extract_refuses_unsafe_tar(tmp_path: Path) -> None:
    """シンボリックリンクを含む tar を `extract` に渡した場合のテストです。シンボリックリンクに関する例外が発生し、展開先のディレクトリが作られないことを確認します。"""
    with given_step("シンボリックリンクを含む tar を用意する"):
        tar = _tar(tmp_path, lambda t: _add(t, "./link", tarfile.SYMTYPE, "/etc/passwd"))
    with when_step("tar を展開する"):
        with pytest.raises(ValueError, match="シンボリックリンク") as stopped:
            store.extract(tar, tmp_path / "out", check=store.side_check)
    with then_step("展開が断られ、展開先が作られない"):
        assert isinstance(stopped.value, ValueError)
        assert not (tmp_path / "out").exists()


# --- StoreLayout -----------------------------------------------------------


def _tree(base: Path, name: str, links: tuple[str, ...] = ()) -> Path:
    tree = base / name
    (tree / "sub").mkdir(parents=True)
    (tree / "index.html").write_text(_page(*links), encoding="utf-8")
    (tree / "sub" / "page.html").write_text(name, encoding="utf-8")
    return tree


def _rec(sha: str) -> dict[str, object]:
    return {"sha": sha, "run_id": "1", "stored_at": "2026-11-18T00:00:00Z"}


def _files(root: Path) -> dict[str, str]:
    return {
        p.relative_to(root).as_posix(): p.read_text(encoding="utf-8")
        for p in sorted(root.rglob("*"))
        if p.is_file() and ".git" not in p.relative_to(root).parts
    }


def _meta(root: Path) -> dict[str, object]:
    return json.loads((root / ".pecot-store.json").read_text(encoding="utf-8"))


_BAND = ("/pecot/", "/pecot/dev/")


@allure.title("空の保管には、リンクを含まない案内のページを作る")
def test_empty_store_gets_guide_pages_without_links(tmp_path: Path) -> None:
    """何も保管していない状態で `apply` を実行した場合のテストです。トップ・開発版・テストレポートの案内のページが作られ、まだ公開していない旨が書かれ、リンクを含まず、記録が空になることを確認します。"""
    with given_step("空の保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
    with when_step("側を指定せずに保管する"):
        store.apply(root, side="none", pr=None, tree=None, record=None, open_prs=[])
        files = _files(root)
    with then_step("案内のページだけが作られ、リンクを含まない"):
        assert sorted(files) == [
            ".pecot-store.json",
            "dev/index.html",
            "dev/test-report/index.html",
            "index.html",
            "test-report/index.html",
        ]
        assert _meta(root) == {"release": None, "dev": None, "pr": {}, "reports": {}}
        for page in ("index.html", "dev/index.html", "test-report/index.html"):
            assert '<html lang="ja">' in files[page]
            assert "公開している版はまだありません。" in files[page]
            assert "href" not in files[page] and "src=" not in files[page]
        assert files["dev/test-report/index.html"] == files["test-report/index.html"]
        assert "<h1>テストレポートはまだありません</h1>" in files["test-report/index.html"]
        assert store.check_cross_links(root) == []


@allure.title("開発版だけがある場合は、リリース版の案内のページから開発版へ誘導する")
def test_dev_only_guides_release_to_dev(tmp_path: Path) -> None:
    """開発版だけを保管した場合のテストです。トップとテストレポートの案内のページに、リリース版がない旨と開発版へのリンクが表示され、記録の `dev` に保管した内容が入ることを確認します。"""
    with given_step("開発版の木を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        tree = _tree(tmp_path, "dev-tree", _BAND)
    with when_step("開発版を保管する"):
        store.apply(root, side="dev", pr=None, tree=tree, record=_rec("d1"), open_prs=[])
        files = _files(root)
    with then_step("リリース版の案内から開発版へのリンクが作られ、記録に開発版が入る"):
        assert sorted(files) == [
            ".pecot-store.json",
            "dev/index.html",
            "dev/sub/page.html",
            "dev/test-report/index.html",
            "index.html",
            "test-report/index.html",
        ]
        assert "<h1>リリース版はまだありません</h1>" in files["index.html"]
        assert '<a href="/pecot/dev/">開発版</a>' in files["index.html"]
        assert '<a href="/pecot/">' not in files["index.html"]
        for page in ("test-report/index.html", "dev/test-report/index.html"):
            assert '<a href="/pecot/dev/">開発版</a>' in files[page]
            assert '<a href="/pecot/">' not in files[page]
        assert _meta(root) == {"release": None, "dev": _rec("d1"), "pr": {}, "reports": {}}
        assert store.check_cross_links(root) == []


@allure.title("リリース版だけがある場合は、開発版の案内のページからリリース版へ誘導する")
def test_release_only_guides_dev_to_release(tmp_path: Path) -> None:
    """リリース版だけを保管した場合のテストです。開発版の案内のページに、開発版がない旨とリリース版へのリンクが表示され、記録の `release` に保管した内容が入ることを確認します。"""
    with given_step("リリース版の木と記録を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        tree = _tree(tmp_path, "rel-tree", _BAND)
        record = {**_rec("r1"), "sources": {"skeleton": "s"}}
    with when_step("リリース版を保管する"):
        store.apply(root, side="release", pr=None, tree=tree, record=record, open_prs=[])
        files = _files(root)
    with then_step("開発版の案内からリリース版へのリンクが作られ、記録にリリース版が入る"):
        assert "<h1>開発版はまだありません</h1>" in files["dev/index.html"]
        assert '<a href="/pecot/">リリース版</a>' in files["dev/index.html"]
        assert files["sub/page.html"] == "rel-tree"
        assert _meta(root)["release"] == record
        assert store.check_cross_links(root) == []


@allure.title("リリース版を書き換えても、開発版と PR 版は残し、古いファイルは消す")
def test_release_rewrite_keeps_dev_and_pr(tmp_path: Path) -> None:
    """開発版・PR 版・リリース版を保管した後で、リリース版を書き換えた場合のテストです。リリース版の古いファイルだけが消え、開発版と PR 版の内容と記録が変わらないことを確認します。"""
    with given_step("開発版・PR 版・リリース版と古いファイルがある保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        store.apply(
            root,
            side="dev",
            pr=None,
            tree=_tree(tmp_path, "dev1"),
            record=_rec("d1"),
            open_prs=None,
        )
        store.apply(
            root, side="pr", pr=7, tree=_tree(tmp_path, "pr7"), record=_rec("p7"), open_prs=None
        )
        store.apply(
            root,
            side="release",
            pr=None,
            tree=_tree(tmp_path, "rel1"),
            record=_rec("r1"),
            open_prs=None,
        )
        (root / "stale.html").write_text("old", encoding="utf-8")
    with when_step("リリース版を書き換える"):
        store.apply(
            root,
            side="release",
            pr=None,
            tree=_tree(tmp_path, "rel2"),
            record=_rec("r2"),
            open_prs=None,
        )
        files = _files(root)
    with then_step("古いファイルだけが消え、開発版と PR 版は変わらない"):
        assert sorted(files) == [
            ".pecot-store.json",
            "dev/index.html",
            "dev/sub/page.html",
            "dev/test-report/index.html",
            "index.html",
            "pr/7/index.html",
            "pr/7/sub/page.html",
            "sub/page.html",
            "test-report/index.html",
        ]
        assert (
            files["sub/page.html"],
            files["dev/sub/page.html"],
            files["pr/7/sub/page.html"],
        ) == (
            "rel2",
            "dev1",
            "pr7",
        )
        assert _meta(root) == {
            "release": _rec("r2"),
            "dev": _rec("d1"),
            "pr": {"7": _rec("p7")},
            "reports": {},
        }


@allure.title("開発版を書き換えても、`dev/` と記録だけを変える")
def test_dev_rewrite_touches_only_dev_and_record(tmp_path: Path) -> None:
    """リリース版と開発版を保管した後で、開発版を書き換えた場合のテストです。`dev/` の古いファイルが消え、`dev/` の外のファイルは変わらず、記録の `dev` だけが更新されることを確認します。"""
    with given_step("リリース版と、古いファイルのある開発版を保管した保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        store.apply(
            root,
            side="release",
            pr=None,
            tree=_tree(tmp_path, "rel1"),
            record=_rec("r1"),
            open_prs=None,
        )
        store.apply(
            root,
            side="dev",
            pr=None,
            tree=_tree(tmp_path, "dev1"),
            record=_rec("d1"),
            open_prs=None,
        )
        (root / "dev" / "stale.html").write_text("old", encoding="utf-8")
        before = {k: v for k, v in _files(root).items() if not k.startswith("dev/") and k[0] != "."}
    with when_step("開発版を書き換える"):
        store.apply(
            root,
            side="dev",
            pr=None,
            tree=_tree(tmp_path, "dev2"),
            record=_rec("d2"),
            open_prs=None,
        )
        after = _files(root)
    with then_step("`dev/` と記録の `dev` だけが変わる"):
        assert {
            k: v for k, v in after.items() if not k.startswith("dev/") and k[0] != "."
        } == before
        assert sorted(k for k in after if k.startswith("dev/")) == [
            "dev/index.html",
            "dev/sub/page.html",
            "dev/test-report/index.html",
        ]
        assert after["dev/sub/page.html"] == "dev2"
        assert _meta(root) == {"release": _rec("r1"), "dev": _rec("d2"), "pr": {}, "reports": {}}


# --- レポートの置き場所 -------------------------------------------------------


def _report(base: Path, name: str, data: str | None = None) -> Path:
    tree = base / name
    (tree / "data").mkdir(parents=True)
    (tree / "index.html").write_text(f"<html>{name}</html>", encoding="utf-8")
    (tree / "data" / "a.json").write_text(name if data is None else data, encoding="utf-8")
    return tree


def _sites(root: Path, tmp_path: Path) -> None:
    for side, pr in (("release", None), ("dev", None), ("pr", 7)):
        store.apply(
            root,
            side=side,
            pr=pr,
            tree=_tree(tmp_path, f"{side}-site", _BAND),
            record=_rec(f"{side[0]}1"),
            open_prs=None,
        )


@allure.title("{side} のレポートを保管すると、その側のテストレポートと記録だけが変わる")
@pytest.mark.parametrize(("side", "prefix"), [("dev", "dev/"), ("release", "")])
def test_report_changes_only_its_test_report_and_record(
    tmp_path: Path, side: str, prefix: str
) -> None:
    """リリース版・開発版・PR 版の定義書を保管した後で、開発版またはリリース版のレポートを保管した場合のテストです。その側の `test-report/` と記録の `reports` だけが変わり、PR 版にはレポートが作られないことを確認します。"""
    with given_step("各側の定義書を保管した保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        _sites(root, tmp_path)
        before = _files(root)
        meta_before = _meta(root)
    with when_step("レポートを保管する"):
        record = _rec("t1")
        store.apply(
            root,
            side=side,
            pr=None,
            tree=_report(tmp_path, "rep1"),
            record=record,
            open_prs=None,
            kind="report",
        )
        after = _files(root)
        place = f"{prefix}test-report/"
        unchanged = {
            k: v for k, v in after.items() if not k.startswith(place) and k != ".pecot-store.json"
        }
    with then_step("その側のテストレポートと記録の `reports` だけが変わる"):
        assert unchanged == {
            k: v for k, v in before.items() if not k.startswith(place) and k != ".pecot-store.json"
        }
        assert sorted(k for k in after if k.startswith(place)) == [
            f"{place}data/a.json",
            f"{place}index.html",
        ]
        meta = _meta(root)
        assert meta == {**meta_before, "reports": {side: record}}
        assert not any(k.startswith("pr/7/test-report") for k in after)
        assert store.check_cross_links(root) == []


@allure.title("同じ側のレポートを保管し直すと、前のレポートを置き換える")
def test_report_replaces_the_previous_report(tmp_path: Path) -> None:
    """開発版のレポートを 2 回保管した場合のテストです。1 回目だけにあるファイルが消え、`index.html` が 2 回目の内容になり、記録も 2 回目のものになることを確認します。"""
    with given_step("空の保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
    with when_step("レポートを 2 回保管する"):
        for name in ("rep1", "rep2"):
            tree = _report(tmp_path, name)
            if name == "rep1":
                (tree / "data" / "old.json").write_text("old", encoding="utf-8")
            store.apply(
                root,
                side="dev",
                pr=None,
                tree=tree,
                record=_rec(name),
                open_prs=None,
                kind="report",
            )
        files = _files(root)
    with then_step("前のレポートが新しいレポートに置き換わる"):
        assert sorted(k for k in files if k.startswith("dev/test-report/")) == [
            "dev/test-report/data/a.json",
            "dev/test-report/index.html",
        ]
        assert files["dev/test-report/index.html"] == "<html>rep2</html>"
        assert _meta(root)["reports"] == {"dev": _rec("rep2")}


@allure.title("{side} のレポートを保管すると、前の保管に残る `history.jsonl` を消す")
@pytest.mark.parametrize(("side", "prefix"), [("dev", "dev/"), ("release", "")])
def test_report_removes_the_stored_history(tmp_path: Path, side: str, prefix: str) -> None:
    """履歴を S3 に移す前の形で `history.jsonl` を持つレポートを保管した後で、履歴を持たないレポートを保管した場合のテストです。その側の `test-report/history.jsonl` が保管先から消えることを確認します。"""
    with given_step("空の保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
    with when_step("履歴を持つレポートと、履歴を持たないレポートを順に保管する"):
        for name in ("rep1", "rep2"):
            tree = _report(tmp_path, name)
            if name == "rep1":
                (tree / "history.jsonl").write_text('{"uuid":"a"}\n', encoding="utf-8")
            store.apply(
                root,
                side=side,
                pr=None,
                tree=tree,
                record=_rec(name),
                open_prs=None,
                kind="report",
            )
        files = _files(root)
    with then_step("保管済みの履歴が消える"):
        assert f"{prefix}test-report/history.jsonl" not in files
        assert files[f"{prefix}test-report/index.html"] == "<html>rep2</html>"


@allure.title("{side} の定義書を書き換えても、保管済みのレポートは残す")
@pytest.mark.parametrize(("side", "prefix"), [("dev", "dev/"), ("release", "")])
def test_site_rewrite_keeps_the_report(tmp_path: Path, side: str, prefix: str) -> None:
    """レポートを保管した後で、同じ側の定義書を 2 回書き換えた場合のテストです。レポートの `index.html` とデータのファイルが変わらず、定義書のファイルだけが新しくなり、記録の `reports` も残ることを確認します。"""
    with given_step("レポートを保管した保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        store.apply(
            root,
            side=side,
            pr=None,
            tree=_report(tmp_path, "rep1", '{"uuid":"a"}'),
            record=_rec("t1"),
            open_prs=None,
            kind="report",
        )
    with when_step("同じ側の定義書を 2 回書き換える"):
        for name in ("site1", "site2"):
            store.apply(
                root,
                side=side,
                pr=None,
                tree=_tree(tmp_path, name, _BAND),
                record=_rec(name),
                open_prs=None,
            )
        files = _files(root)
    with then_step("レポートが残り、定義書だけが新しくなる"):
        assert files[f"{prefix}test-report/data/a.json"] == '{"uuid":"a"}'
        assert files[f"{prefix}test-report/index.html"] == "<html>rep1</html>"
        assert files[f"{prefix}sub/page.html"] == "site2"
        assert _meta(root)["reports"] == {side: _rec("t1")}


@allure.title("開発版の定義書が案内のページである間も、開発版のレポートは残す")
def test_dev_report_survives_while_dev_site_is_a_guide(tmp_path: Path) -> None:
    """開発版のレポートだけを保管した後で、側を指定しない `apply` を実行した場合のテストです。`dev/` が案内のページで作り直されても、`dev/test-report/` のレポートは残ることを確認します。"""
    with given_step("開発版のレポートを保管した保管先を用意する"):
        # 定義書の開発版がまだ無い間は、毎回 dev/ を案内のページで作り直す。そのときもレポートは残す。
        root = tmp_path / "store"
        root.mkdir()
        store.apply(
            root,
            side="dev",
            pr=None,
            tree=_report(tmp_path, "rep1"),
            record=_rec("t1"),
            open_prs=None,
            kind="report",
        )
    with when_step("側を指定せずに保管する"):
        store.apply(root, side="none", pr=None, tree=None, record=None, open_prs=[])
        files = _files(root)
    with then_step("開発版のレポートが残る"):
        assert "<h1>開発版はまだありません</h1>" in files["dev/index.html"]
        assert files["dev/test-report/index.html"] == "<html>rep1</html>"
        assert "<h1>テストレポートはまだありません</h1>" in files["test-report/index.html"]


@allure.title("レポートを保管すると、その側のテストレポートの案内のページがレポートに置き換わる")
def test_report_guide_is_replaced_by_the_report(tmp_path: Path) -> None:
    """案内のページだけの状態で、リリース版のレポートを保管した場合のテストです。リリース版のテストレポートがレポートに置き換わり、開発版のテストレポートは案内のページのままであることを確認します。"""
    with given_step("テストレポートの案内のページだけがある保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        store.apply(root, side="none", pr=None, tree=None, record=None, open_prs=[])
        guide = _files(root)["test-report/index.html"]
    with when_step("リリース版のレポートを保管する"):
        store.apply(
            root,
            side="release",
            pr=None,
            tree=_report(tmp_path, "rep1"),
            record=_rec("t1"),
            open_prs=None,
            kind="report",
        )
        files = _files(root)
    with then_step("リリース版の案内がレポートに置き換わり、開発版の案内は変わらない"):
        assert "テストレポートはまだありません" in guide
        assert files["test-report/index.html"] == "<html>rep1</html>"
        assert "テストレポートはまだありません" in files["dev/test-report/index.html"]


@allure.title("レポートを {side} の側で保管しようとすると、例外が発生する")
@pytest.mark.parametrize("side", ["pr", "none"])
def test_report_refuses_pr_and_none(tmp_path: Path, side: str) -> None:
    """`kind=report` で、PR 版の側と、側を指定しない場合を `apply` に渡したテストです。どちらも `report` に関する例外が発生し、`pr/` のディレクトリが作られないことを確認します。"""
    with given_step("空の保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
    with when_step("PR 版か側なしを指定してレポートを保管する"):
        with pytest.raises(ValueError, match="report") as stopped:
            store.apply(
                root,
                side=side,
                pr=7 if side == "pr" else None,
                tree=_report(tmp_path, "rep1") if side == "pr" else None,
                record=_rec("t1") if side == "pr" else None,
                open_prs=None,
                kind="report",
            )
    with then_step("保管が断られ、`pr/` のディレクトリが作られない"):
        assert isinstance(stopped.value, ValueError)
        assert not (root / "pr").exists()


@allure.title(
    "記録の `reports` が {reports} のようにオブジェクトでない場合は、空のオブジェクトに直して読む"
)
@pytest.mark.parametrize("reports", [None, [], "x"])
def test_read_meta_fixes_reports_that_are_not_an_object(tmp_path: Path, reports: object) -> None:
    """`reports` がない場合、リスト、文字列の場合の記録を `read_meta` で読んだテストです。いずれの場合も、`reports` が空のオブジェクトとして返ることを確認します。"""
    with given_step("オブジェクトでない reports を持つ記録を書く"):
        root = tmp_path / "store"
        root.mkdir()
        meta: dict[str, object] = {"release": None, "dev": None, "pr": {}}
        if reports is not None:
            meta["reports"] = reports
        (root / ".pecot-store.json").write_text(json.dumps(meta), encoding="utf-8")
    with when_step("記録を読む"):
        loaded = store.read_meta(root)
    with then_step("reports が空のオブジェクトに直る"):
        assert loaded["reports"] == {}


@allure.title("保管の大きさには、レポートの大きさも含める")
def test_size_counts_the_reports(tmp_path: Path) -> None:
    """大きなデータのファイルを持つレポートを、開発版とリリース版の両方に保管した場合のテストです。レポートの外のファイルは上限に届かず、`store_size` の合計は上限を超え、`size_warning` が警告を返すことを確認します。"""
    with given_step("大きなデータを持つレポートの木を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        tree = _report(tmp_path, "rep1", "x" * 3000)
    with when_step("開発版とリリース版にレポートを保管し、大きさを求める"):
        store.apply(
            root, side="dev", pr=None, tree=tree, record=_rec("t1"), open_prs=None, kind="report"
        )
        store.apply(
            root,
            side="release",
            pr=None,
            tree=tree,
            record=_rec("t1"),
            open_prs=None,
            kind="report",
        )
        # レポートの外（案内のページと .pecot-store.json）は 6000 バイトに届かない。
        outside = sum(
            p.stat().st_size
            for p in root.rglob("*")
            if p.is_file() and "test-report" not in p.parts
        )
        total = store.store_size(root)
        warning = store.size_warning(root, limit=6000)
    with then_step("保管先の大きさにレポートが数えられ、上限を超えて警告が返る"):
        assert outside < 6000
        assert total > 6000
        assert warning is not None


@allure.title("開いていない PR の側は、`apply` で削除し、記録からも消す")
def test_closed_prs_are_removed(tmp_path: Path) -> None:
    """3 つの PR の側を保管した後で、開いている PR を絞って `apply` を実行した場合のテストです。`closed_prs` が閉じた PR を返し、その `pr/N/` と記録が消え、開いている PR がなければ `pr/` ごと消えることを確認します。"""
    with given_step("複数の PR 版を保管した保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        for n in (3, 5, 8):
            store.apply(
                root,
                side="pr",
                pr=n,
                tree=_tree(tmp_path, f"pr{n}"),
                record=_rec(f"p{n}"),
                open_prs=None,
            )
    with when_step("開いている PR を絞って保管する"):
        closed = store.closed_prs(root, [5])
        store.apply(root, side="none", pr=None, tree=None, record=None, open_prs=[5])
        dirs_after_one = sorted(p.name for p in (root / "pr").iterdir())
        meta_after_one = _meta(root)["pr"]
        store.apply(root, side="none", pr=None, tree=None, record=None, open_prs=[])
        pr_dir_remains = (root / "pr").exists()
        meta_after_none = _meta(root)["pr"]
    with then_step(
        "閉じた PR のディレクトリと記録が消え、開いている PR が無ければ `pr/` ごと消える"
    ):
        assert closed == [3, 8]
        assert dirs_after_one == ["5"]
        assert meta_after_one == {"5": _rec("p5")}
        assert not pr_dir_remains
        assert meta_after_none == {}


@allure.title("側の間のリンクの先が存在しない場合は、リンクごとにページの数と例を示して指摘する")
def test_check_cross_links_reports_missing_targets(tmp_path: Path) -> None:
    """`/pecot/pr/4/` のように、まだ保管していない側を指すリンクを含む保管に対して `check_cross_links` を実行した場合のテストです。先がない旨と、該当するページの数、例のページの名前を示した指摘が返ることを確認します。"""
    with given_step("切れたリンクのある保管先を用意する"):
        root = tmp_path / "store"
        root.mkdir()
        tree = _tree(tmp_path, "dev-tree", ("/pecot/", "/pecot/dev/sub/page.html", "/pecot/pr/4/"))
        store.apply(root, side="dev", pr=None, tree=tree, record=_rec("d1"), open_prs=[])
        (root / "dev" / "sub" / "x.html").write_text(_page("/pecot/pr/4/#a"), encoding="utf-8")
    with when_step("側の間のリンクを確認する"):
        problems = store.check_cross_links(root)
    with then_step("先がない旨と、ページの数と例を示した指摘が返る"):
        assert problems == [
            "`/pecot/pr/4/` の先がありません（1 ページ。例: `dev/index.html`）",
            "`/pecot/pr/4/#a` の先がありません（1 ページ。例: `dev/sub/x.html`）",
        ]


@allure.title("側の間のリンクの確認では、レポートの添付ファイルの HTML のリンクを検査しない")
def test_check_cross_links_skips_report_attachments(tmp_path: Path) -> None:
    """開発版とリリース版のレポートの添付ファイルと、レポートのほかのページに、`/pecot/` で始まる切れたリンクを含む HTML を置いた場合のテストです。添付ファイルのリンクは指摘されず、ほかのページのリンクだけが指摘されることを確認します。"""
    with given_step("添付ファイルと、レポートのページに切れたリンクがある保管先を用意する"):
        root = tmp_path / "store"
        for path, link in (
            ("test-report/data/attachments/a.html", "/pecot/none-1/"),
            ("dev/test-report/data/attachments/a.html", "/pecot/none-2/"),
            ("dev/test-report/index.html", "/pecot/none-3/"),
            ("pr/7/test-report/data/attachments/a.html", "/pecot/none-4/"),
        ):
            page = root / path
            page.parent.mkdir(parents=True, exist_ok=True)
            page.write_text(_page(link), encoding="utf-8")
    with when_step("側の間のリンクを確認する"):
        problems = store.check_cross_links(root)
    with then_step("開発版とリリース版のレポートの添付ファイルの外のリンクだけを指摘する"):
        assert problems == [
            "`/pecot/none-3/` の先がありません（1 ページ。例: `dev/test-report/index.html`）",
            "`/pecot/none-4/` の先がありません（1 ページ。例: `pr/7/test-report/data/attachments/a.html`）",
        ]


@allure.title("側の間のリンクの確認では、`.git` の中のファイルは対象にしない")
def test_check_cross_links_ignores_git_dir(tmp_path: Path) -> None:
    """`.git` の中に、リンクを含む HTML があり、トップのページが `.git` の中を指す場合のテストです。`.git` の中のページは確認されず、トップのページのリンクだけが指摘されることを確認します。"""
    with given_step(".git の中にリンクを含む HTML がある保管先を用意する"):
        root = tmp_path / "store"
        (root / ".git").mkdir(parents=True)
        (root / ".git" / "x.html").write_text(_page("/pecot/none/"), encoding="utf-8")
        (root / "index.html").write_text(_page("/pecot/.git/x.html"), encoding="utf-8")
    with when_step("側の間のリンクを確認する"):
        problems = store.check_cross_links(root)
    with then_step("トップのページのリンクだけが指摘される"):
        assert problems == ["`/pecot/.git/x.html` の先がありません（1 ページ。例: `index.html`）"]


@allure.title("保管の大きさが上限を超えると、警告を返す")
def test_size_warning(tmp_path: Path) -> None:
    """`.git` の中を除いたファイルの合計が、上限ちょうどの場合と、1 バイト超える場合のテストです。上限を超えるまでは `None` が返り、超えると大きさと上限を示した警告が返り、既定の上限では `None` が返ることを確認します。"""
    with given_step(".git の中のファイルと通常のファイルを持つ保管先を用意する"):
        root = tmp_path / "store"
        (root / ".git").mkdir(parents=True)
        (root / ".git" / "pack").write_bytes(b"x" * 5000)
        (root / "a.html").write_bytes(b"x" * 1000)
    with when_step("上限ちょうどと 1 バイト超過の場合に警告を求める"):
        at_limit = store.size_warning(root, limit=1000)
        (root / "b.html").write_bytes(b"x")
        over_limit = store.size_warning(root, limit=1000)
        by_default = store.size_warning(root)
    with then_step("上限を超えたときだけ警告が返り、既定の上限では返らない"):
        assert at_limit is None
        assert over_limit == (
            "pages-store の大きさが 0.0 MB で、0.0 MB を超えました（GitHub Pages の上限は 1 GB）"
        )
        assert by_default is None


@allure.title("`dev_is_newer` は、保管済みの開発版が祖先でなければ新しいと判定しない")
def test_dev_is_newer() -> None:
    """保管済みの開発版が、存在しない・同じ・古い・新しいのそれぞれの場合の判定のテストです。新しいと判定されるのは前の 3 つの場合だけで、祖先の確認は必要な組に限って呼ばれることを確認します。"""
    with given_step("祖先の判定を記録する関数を用意する"):
        calls: list[tuple[str, str]] = []

        def is_ancestor(older: str, newer: str) -> bool:
            calls.append((older, newer))
            return older == "old"

    with when_step("保管済みの開発版が存在しない・同じ・古い・新しいそれぞれの場合を判定する"):
        verdicts = [
            store.dev_is_newer({"dev": None}, "head", is_ancestor),
            store.dev_is_newer({}, "head", is_ancestor),
            store.dev_is_newer({"dev": {"sha": "head"}}, "head", is_ancestor),
            store.dev_is_newer({"dev": {"sha": "old"}}, "head", is_ancestor),
            store.dev_is_newer({"dev": {"sha": "newer"}}, "head", is_ancestor),
        ]
    with then_step("新しいと判定されるのは前の 4 つで、祖先の確認は必要な組に限って呼ばれる"):
        assert verdicts == [True, True, True, True, False]
        assert calls == [("old", "head"), ("newer", "head")]


# --- publish ---------------------------------------------------------------

_BOT = "github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>"


def _run_git(cwd: Path, *args: str) -> str:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(
        GIT_AUTHOR_NAME="someone",
        GIT_AUTHOR_EMAIL="someone@example.com",
        GIT_COMMITTER_NAME="someone",
        GIT_COMMITTER_EMAIL="someone@example.com",
        GIT_CONFIG_GLOBAL=os.devnull,
        GIT_CONFIG_NOSYSTEM="1",
    )
    return run_attached(
        ["git", *args], cwd=cwd, env=env, capture_output=True, text=True, check=True
    ).stdout.strip()


@pytest.fixture()
def scene(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, Path | str]:
    # 作者が env に左右されないことも確かめるため、別人の GIT_AUTHOR_* を置いておく。
    monkeypatch.setenv("GIT_AUTHOR_NAME", "someone")
    monkeypatch.setenv("GIT_AUTHOR_EMAIL", "someone@example.com")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", os.devnull)
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    remote = tmp_path / "remote.git"
    remote.mkdir()
    _run_git(remote, "init", "-q", "--bare")
    history = tmp_path / "history"
    history.mkdir()
    _run_git(history, "init", "-q", "-b", "main")
    shas: list[str] = []
    for i in range(3):
        _run_git(history, "commit", "-q", "--allow-empty", "-m", f"c{i}")
        shas.append(_run_git(history, "rev-parse", "HEAD"))
    return {
        "remote": remote,
        "history": history,
        "c0": shas[0],
        "c1": shas[1],
        "c2": shas[2],
        "tmp": tmp_path,
    }


def _opts(scene: dict[str, Path | str], **over: object) -> object:
    tmp = Path(scene["tmp"])
    work = tmp / f"work-{len(list(tmp.glob('work-*')))}"
    work.mkdir()
    values: dict[str, object] = {
        "remote_url": str(scene["remote"]),
        "side": "dev",
        "pr": None,
        "tree": _tree(work, "tree", _BAND),
        "sha": scene["c1"],
        "run_id": "100",
        "sources": None,
        "open_prs": [],
        "main_ref": "main",
        "history": Path(scene["history"]),
        "workdir": work,
    }
    values.update(over)
    return store.PublishOptions(**values)


def _remote_files(scene: dict[str, Path | str]) -> dict[str, str]:
    out = Path(scene["tmp"]) / f"check-{len(list(Path(scene['tmp']).glob('check-*')))}"
    _run_git(Path(scene["tmp"]), "clone", "-q", "-b", "pages-store", str(scene["remote"]), str(out))
    return _files(out)


def _remote_log(scene: dict[str, Path | str]) -> list[str]:
    log = _run_git(Path(scene["remote"]), "log", "--format=%an <%ae>|%cn <%ce>", "pages-store")
    return log.splitlines()


@allure.title("初めての保管では、親のない commit を作って push し、結果の概要を返す")
def test_publish_first_time_creates_orphan_commit(scene: dict[str, Path | str]) -> None:
    """リモートにブランチがない状態で `publish` を実行した場合のテストです。ブランチに必要なファイルと記録が揃い、commit の作者が bot の 1 件だけで、概要に側・採否・push の回数が表示され、警告が含まれないことを確認します。"""
    with given_step("公開の設定を用意する"):
        opts = _opts(scene)
    with when_step("初めて公開する"):
        code, summary, changed = store.publish(opts)
    with then_step("孤立した commit が作られ、ファイルと記録と概要が得られる"):
        assert (code, changed) == (0, True)
        files = _remote_files(scene)
        assert sorted(files) == [
            ".pecot-store.json",
            "dev/index.html",
            "dev/sub/page.html",
            "dev/test-report/index.html",
            "index.html",
            "test-report/index.html",
        ]
        meta = json.loads(files[".pecot-store.json"])
        assert meta["dev"]["sha"] == scene["c1"] and meta["dev"]["run_id"] == "100"
        assert meta["release"] is None and meta["pr"] == {}
        assert _remote_log(scene) == [f"{_BOT}|{_BOT}"]
        assert "- 側: 開発版" in summary
        assert "- 採否: 保管した" in summary
        assert "- 消した PR の側: なし" in summary
        assert "（1 回目の push）" in summary
        assert "[!WARNING]" not in summary


@allure.title("保管を繰り返しても、ブランチの commit は 1 つのままで、中身を置き換える")
def test_publish_replaces_and_stays_single_commit(scene: dict[str, Path | str]) -> None:
    """PR 版と開発版を保管した後で、開いていない PR を除いて開発版を保管した場合のテストです。ブランチの commit が 1 つのままで、PR 版が消え、記録が新しい開発版になり、概要に消した PR が表示されることを確認します。"""
    with given_step("PR 版と開発版を公開した保管先を用意する"):
        assert (
            store.publish(_opts(scene, side="pr", pr=12, sha=scene["c1"], open_prs=[12, 13])).code
            == 0
        )
        assert store.publish(_opts(scene, side="dev", sha=scene["c1"], open_prs=[12, 13])).code == 0
    with when_step("開いていない PR を除いて開発版を公開する"):
        code, summary, changed = store.publish(
            _opts(scene, side="dev", sha=scene["c2"], open_prs=[13])
        )
    with then_step("commit は 1 つのままで、PR 版が消え、記録が新しい開発版になる"):
        assert code == 0
        files = _remote_files(scene)
        assert sorted(files) == [
            ".pecot-store.json",
            "dev/index.html",
            "dev/sub/page.html",
            "dev/test-report/index.html",
            "index.html",
            "test-report/index.html",
        ]
        meta = json.loads(files[".pecot-store.json"])
        assert meta["dev"]["sha"] == scene["c2"] and meta["pr"] == {}
        assert len(_remote_log(scene)) == 1
        assert "- 消した PR の側: #12" in summary


@allure.title("push の前に別の保管が書き込まれた場合は、取り込み直して再び push する")
def test_publish_retries_when_lease_is_stale(scene: dict[str, Path | str]) -> None:
    """push の直前に、別のクローンが `pr/9/` を追加して push した場合のテストです。2 回目の push で成功し、概要に回数が表示され、追加された `pr/9/` と新しい開発版の両方が残り、commit は 1 つのままであることを確認します。"""
    with given_step("別のクローンから書き込める状態の保管先を用意する"):
        assert store.publish(_opts(scene, sha=scene["c0"])).code == 0
        intruder = Path(scene["tmp"]) / "intruder"
        _run_git(
            Path(scene["tmp"]),
            "clone",
            "-q",
            "-b",
            "pages-store",
            str(scene["remote"]),
            str(intruder),
        )
        pushes: list[int] = []

        def push_first() -> None:
            if pushes:
                return
            pushes.append(1)
            (intruder / "pr").mkdir()
            (intruder / "pr" / "9").mkdir()
            (intruder / "pr" / "9" / "index.html").write_text("pr9", encoding="utf-8")
            _run_git(intruder, "add", "-A")
            _run_git(intruder, "commit", "-q", "-m", "other store")
            _run_git(intruder, "push", "-q", "origin", "HEAD:pages-store")

    with when_step("push の直前に別の書き込みを起こして公開する"):
        code, summary, changed = store.publish(
            _opts(scene, sha=scene["c1"], open_prs=[9]), before_push=push_first
        )
    with then_step("再試行で push が通り、別の書き込みと新しい開発版が残る"):
        assert code == 0
        assert "（2 回目の push）" in summary
        files = _remote_files(scene)
        assert files["pr/9/index.html"] == "pr9"
        assert json.loads(files[".pecot-store.json"])["dev"]["sha"] == scene["c1"]
        assert len(_remote_log(scene)) == 1


@allure.title("保管済みより古い開発版は、保管せずに終了コード 0 で終了する")
def test_publish_skips_older_dev(scene: dict[str, Path | str]) -> None:
    """新しい開発版を保管した後で、古い SHA の開発版を `publish` に渡した場合のテストです。終了コードは 0 で、変更はなく、概要に保管しない理由と push しない旨が表示され、リモートの中身が変わらないことを確認します。"""
    with given_step("新しい開発版を公開した保管先を用意する"):
        assert store.publish(_opts(scene, sha=scene["c2"])).code == 0
        before = _remote_files(scene)
    with when_step("古い開発版を公開する"):
        code, summary, changed = store.publish(_opts(scene, sha=scene["c1"]))
    with then_step("保管されず、リモートの中身が変わらない"):
        assert (code, changed) == (0, False)
        assert "- 採否: 保管しない（新しい開発版が先に保管されています）" in summary
        assert "- pages-store: 書き換えが無いので push しません" in summary
        assert _remote_files(scene) == before


@allure.title("開発版の SHA が `main` の祖先でない場合は、終了コード 1 で終了し、push しない")
def test_publish_refuses_dev_outside_main(scene: dict[str, Path | str]) -> None:
    """`main` から分かれたブランチの commit を開発版として `publish` に渡した場合のテストです。終了コード 1 で終了し、概要へ祖先ではない旨を表示し、リモートにブランチを作成しないことを確認します。"""
    with given_step("main の外の commit を用意する"):
        history = Path(scene["history"])
        _run_git(history, "checkout", "-q", "-b", "topic")
        _run_git(history, "commit", "-q", "--allow-empty", "-m", "topic")
        topic = _run_git(history, "rev-parse", "HEAD")
    with when_step("その commit を開発版として公開する"):
        code, summary, changed = store.publish(_opts(scene, sha=topic))
    with then_step("公開が断られ、何も push されない"):
        assert (code, changed) == (1, False)
        assert "が `main` の祖先ではありません" in summary
        assert _run_git(Path(scene["remote"]), "branch", "--list") == ""


@allure.title("側の間のリンクの先が存在しない場合は、終了コード 1 で終了し、push しない")
def test_publish_refuses_broken_cross_links(scene: dict[str, Path | str]) -> None:
    """まだ保管していない PR 版へのリンクを含む開発版を `publish` に渡した場合のテストです。終了コード 1 で終了し、概要へ切れたリンクの指摘を表示し、リモートにブランチを作成しないことを確認します。"""
    with given_step("側の間のリンクが切れた木を用意する"):
        tree = _tree(Path(scene["tmp"]), "broken", ("/pecot/pr/77/",))
    with when_step("その木を公開する"):
        code, summary, changed = store.publish(_opts(scene, tree=tree))
    with then_step("公開が断られ、何も push されない"):
        assert (code, changed) == (1, False)
        assert "- 側の間のリンクが切れているので push しません" in summary
        assert "`/pecot/pr/77/` の先がありません" in summary
        assert _run_git(Path(scene["remote"]), "branch", "--list") == ""


@allure.title(
    "`publish` コマンドでリリース版を渡すと、`sources` を記録に書き、存在しない作業ディレクトリも作る"
)
def test_publish_cli_release_with_sources(scene: dict[str, Path | str]) -> None:
    """`--sources` を指定してリリース版を `store.py publish` で保管した場合のテストです。終了コードが 0 になり、記録の `release` に `sources` と `run_id` が入り、開発版の案内のページが作られることを確認します。"""
    with given_step("リリース版の元の記録と木を用意する"):
        tmp = Path(scene["tmp"])
        sources = tmp / "release-sources.json"
        sources.write_text(json.dumps({"skeleton": scene["c2"]}), encoding="utf-8")
        tree = _tree(tmp, "rel", _BAND)
    with when_step("`publish` コマンドを実行する"):
        result = run_attached(
            [
                sys.executable,
                str(_STORE),
                "publish",
                "--remote-url",
                str(scene["remote"]),
                "--side",
                "release",
                "--tree",
                str(tree),
                "--sha",
                str(scene["c2"]),
                "--run-id",
                "55",
                "--sources",
                str(sources),
                "--open-prs",
                "[]",
                "--history",
                str(scene["history"]),
                "--workdir",
                # pages-deploy.yml は、まだ無いディレクトリを渡す。
                str(tmp / "not-yet" / "work"),
            ],
            capture_output=True,
            text=True,
        )
    with then_step("終了コードと出力と保管先の記録が得られる"):
        assert result.returncode == 0, result.stderr
        assert "- 側: リリース版" in result.stdout
        files = _remote_files(scene)
        meta = json.loads(files[".pecot-store.json"])
        assert meta["release"]["sources"] == {"skeleton": scene["c2"]}
        assert meta["release"]["run_id"] == "55"
        assert "<h1>開発版はまだありません</h1>" in files["dev/index.html"]


@allure.title(
    "側を受けない `publish` は、変更がなければ push せず、閉じた PR があれば消して push する"
)
def test_publish_none_without_changes_does_not_push(scene: dict[str, Path | str]) -> None:
    """PR 版を保管した後で、側を指定せずに `publish` を 2 回実行した場合のテストです。1 回目は変更がなく push されず、2 回目は PR が閉じたので `pr/4/` が消え、変更ありになることを確認します。"""
    with given_step("PR 版を公開した保管先を用意する"):
        assert store.publish(_opts(scene, side="pr", pr=4, open_prs=[4])).code == 0
        head = _run_git(Path(scene["remote"]), "rev-parse", "pages-store")
    with when_step("側を指定せずに、PR が開いている場合と閉じた場合の公開を順に実行する"):
        kept = store.publish(_opts(scene, side="none", tree=None, open_prs=[4]))
        head_after_kept = _run_git(Path(scene["remote"]), "rev-parse", "pages-store")
        dropped = store.publish(_opts(scene, side="none", tree=None, open_prs=[]))
        files = _remote_files(scene)
    with then_step("変更が無ければ push されず、PR が閉じていれば消して push される"):
        assert (kept.code, kept.changed) == (0, False)
        assert "- 採否: 掃除だけ（側は受けていません）" in kept.summary
        assert "- pages-store: 書き換えが無いので push しません" in kept.summary
        assert head_after_kept == head
        assert (dropped.code, dropped.changed) == (0, True)
        assert "- 消した PR の側: #4" in dropped.summary
        assert "pr/4/index.html" not in files


def _cli(scene: dict[str, Path | str], *args: str) -> tuple[subprocess.CompletedProcess[str], str]:
    tmp = Path(scene["tmp"])
    output = tmp / f"output-{len(list(tmp.glob('output-*')))}"
    output.write_text("", encoding="utf-8")
    result = run_attached(
        [
            sys.executable,
            str(_STORE),
            "publish",
            "--remote-url",
            str(scene["remote"]),
            "--open-prs",
            "[]",
            "--main-ref",
            "main",
            "--history",
            str(scene["history"]),
            "--workdir",
            str(tmp),
            *args,
        ],
        capture_output=True,
        text=True,
        env={**os.environ, "GITHUB_OUTPUT": str(output)},
    )
    return result, read_output(output)


@allure.title("`publish` コマンドは、tar を受け取り、変更の有無を `GITHUB_OUTPUT` に書く")
def test_publish_cli_takes_tar_and_writes_changed(scene: dict[str, Path | str]) -> None:
    """`--tar` を指定して `store.py publish` を 2 回実行した場合のテストです。新しい開発版では `changed=true` が書かれてファイルと記録が保管され、古い開発版では `changed=false` が書かれ、保管しない理由が表示されることを確認します。"""
    with given_step("定義書の tar と公開の指定を用意する"):
        tmp = Path(scene["tmp"])
        tar = tmp / "site.tar"
        with tarfile.open(tar, "w") as t:
            _add(t, ".", tarfile.DIRTYPE)
            _add_file(t, "./index.html", _page("sub/a.html", "/pecot/"))
            _add_file(t, "./sub/a.html", "a")
        args = ("--side", "dev", "--tar", str(tar), "--sha", str(scene["c1"]), "--run-id", "7")
    with when_step("新しい開発版と古い開発版の順に `publish` コマンドを実行する"):
        result, output = _cli(scene, *args)
        files = _remote_files(scene)
        older, older_output = _cli(
            scene, "--side", "dev", "--tar", str(tar), "--sha", str(scene["c0"])
        )
    with then_step("新しい開発版だけが保管され、changed の出力が変更の有無を示す"):
        assert result.returncode == 0, result.stderr
        assert output == "changed=true\n"
        assert (
            files["dev/sub/a.html"],
            json.loads(files[".pecot-store.json"])["dev"]["run_id"],
        ) == (
            "a",
            "7",
        )
        assert older.returncode == 0, older.stderr
        assert older_output == "changed=false\n"
        assert "新しい開発版が先に保管されています" in older.stdout


@allure.title("`publish` コマンドは、危険なメンバーを含む tar を拒否し、push しない")
def test_publish_cli_refuses_unsafe_tar(scene: dict[str, Path | str]) -> None:
    """シンボリックリンクを含む tar を `--tar` に指定して `store.py publish` を実行した場合のテストです。終了コードが 1 になり、`changed=false` が書かれ、標準出力に指摘が表示されて、リモートにブランチが作られないことを確認します。"""
    with given_step("危険なメンバーを含む tar を用意する"):
        tar = Path(scene["tmp"]) / "bad.tar"
        with tarfile.open(tar, "w") as t:
            _add_file(t, "./index.html", _page())
            _add(t, "./link", tarfile.SYMTYPE, "/etc/passwd")
    with when_step("`publish` コマンドを実行する"):
        result, output = _cli(scene, "--side", "dev", "--tar", str(tar), "--sha", str(scene["c1"]))
    with then_step("終了コード 1 と changed=false が得られ、何も push されない"):
        assert result.returncode == 1
        assert output == "changed=false\n"
        assert "  - `./link`: シンボリックリンクです" in result.stdout
        assert _run_git(Path(scene["remote"]), "branch", "--list") == ""


@allure.title(
    "PR 版の保管は、その PR のディレクトリと記録だけを変え、開いていない PR のディレクトリを消す"
)
def test_publish_pr_changes_only_its_dir_and_record_and_drops_closed_prs(
    scene: dict[str, Path | str],
) -> None:
    """開発版と PR #5 を保管した後で、PR #12 を保管し、開いている PR を 12 だけにした場合のテストです。`pr/` の外が変わらず、`pr/12/` だけが残り、記録の `pr` に 12 だけが入り、概要に消した PR が表示されることを確認します。"""
    with given_step("開発版と PR #5 を公開した保管先を用意する"):
        # T037: PR 版の保管は pr/N/ と記録だけを変え、開いていない PR の pr/N/ を消す。
        assert store.publish(_opts(scene, side="dev", sha=scene["c1"], open_prs=[5, 12])).code == 0
        assert (
            store.publish(_opts(scene, side="pr", pr=5, sha=scene["c0"], open_prs=[5, 12])).code
            == 0
        )
        before = _remote_files(scene)
        meta_before = json.loads(before[".pecot-store.json"])
        assert "pr/5/index.html" in before
    with when_step("PR #12 を、開いている PR をそれだけにして公開する"):
        code, summary, changed = store.publish(
            _opts(scene, side="pr", pr=12, sha=scene["c2"], run_id="300", open_prs=[12])
        )
    with then_step("`pr/` の外が変わらず、PR #12 だけが残る"):
        assert (code, changed) == (0, True)
        after = _remote_files(scene)
        outside_pr = {
            k: v for k, v in after.items() if not k.startswith("pr/") and k != ".pecot-store.json"
        }
        assert outside_pr == {
            k: v for k, v in before.items() if not k.startswith("pr/") and k != ".pecot-store.json"
        }
        assert sorted(k for k in after if k.startswith("pr/")) == [
            "pr/12/index.html",
            "pr/12/sub/page.html",
        ]
        meta = json.loads(after[".pecot-store.json"])
        assert (meta["release"], meta["dev"]) == (meta_before["release"], meta_before["dev"])
        assert list(meta["pr"]) == ["12"]
        assert (meta["pr"]["12"]["sha"], meta["pr"]["12"]["run_id"]) == (scene["c2"], "300")
        assert "- 側: PR #12" in summary
        assert "- 消した PR の側: #5" in summary


# --- publish（レポート） ----------------------------------------------------


def _site_tar(scene: dict[str, Path | str], name: str) -> Path:
    tar = Path(scene["tmp"]) / f"{name}.tar"
    with tarfile.open(tar, "w") as t:
        _add(t, ".", tarfile.DIRTYPE)
        # フッターのリンク（side のルートからの相対）と、_generated の下のページの項目のリンク。
        _add_file(t, "./index.html", _page("test-report/index.html", "/pecot/"))
        _add_file(t, "./_generated/p/tool.html", _page("../../test-report/index.html?tags=X-01"))
        _add_file(t, "./sub/page.html", name)
    return tar


def _report_tar(scene: dict[str, Path | str], name: str, history: str | None = None) -> Path:
    """レポートの tar。既定は履歴を持たない形。"""
    tar = Path(scene["tmp"]) / f"{name}.tar"
    with tarfile.open(tar, "w") as t:
        _report_tree(t, history)
        _add_file(t, "./name.txt", name)
    return tar


def _report_opts(scene: dict[str, Path | str], name: str, **over: object) -> object:
    values: dict[str, object] = {
        "kind": "report",
        "tree": None,
        "tar": _report_tar(scene, name),
        "run_id": "45627254351",
    }
    values.update(over)
    return _opts(scene, **values)


@allure.title("レポートへのリンクを含む開発版の定義書を保管した後で、開発版のレポートを保管できる")
def test_publish_dev_site_with_report_links_then_dev_report(scene: dict[str, Path | str]) -> None:
    """レポートへのリンクを含む定義書の tar を保管してから、開発版のレポートを保管し、定義書を置き直した場合のテストです。履歴を持たないレポートが保管されて記録が付き、概要に種類が表示され、定義書を置き直してもレポートが残ることを確認します。"""
    with given_step("レポートへのリンクを含む開発版の定義書の tar を用意する"):
        site = _site_tar(scene, "site1")
    with when_step("定義書、レポート、置き直した定義書を順に公開する"):
        site_code = store.publish(_opts(scene, tree=None, tar=site, sha=scene["c1"])).code
        site_files = _remote_files(scene)
        code, summary, changed = store.publish(_report_opts(scene, "rep1", sha=scene["c1"]))
        report_files = _remote_files(scene)
        report_log = _remote_log(scene)
        # 定義書を置き直しても、レポートは残る。
        rewrite_code = store.publish(
            _opts(scene, tree=None, tar=_site_tar(scene, "site2"), sha=scene["c2"])
        ).code
        rewritten_files = _remote_files(scene)
    with then_step("レポートが保管されて記録が付き、定義書を置き直してもレポートが残る"):
        assert site_code == 0
        assert (
            site_files["dev/_generated/p/tool.html"].count("test-report/index.html?tags=X-01") == 1
        )
        assert "テストレポートはまだありません" in site_files["dev/test-report/index.html"]
        assert (code, changed) == (0, True), summary
        assert report_files["dev/test-report/name.txt"] == "rep1"
        assert "dev/test-report/history.jsonl" not in report_files
        assert report_files["dev/sub/page.html"] == "site1"
        meta = json.loads(report_files[".pecot-store.json"])
        assert (meta["reports"]["dev"]["sha"], meta["reports"]["dev"]["run_id"]) == (
            scene["c1"],
            "45627254351",
        )
        assert "sources" not in meta["reports"]["dev"]
        assert meta["dev"]["run_id"] == "100"
        assert "- 側: 開発版" in summary
        assert "- 種類: レポート" in summary
        assert "- 採否: 保管した" in summary
        assert len(report_log) == 1
        assert rewrite_code == 0
        assert (
            rewritten_files["dev/sub/page.html"],
            rewritten_files["dev/test-report/name.txt"],
        ) == (
            "site2",
            "rep1",
        )
        assert (
            json.loads(rewritten_files[".pecot-store.json"])["reports"]["dev"]["sha"] == scene["c1"]
        )


@allure.title("定義書を保管した場合は、概要に種類として「定義書」を表示する")
def test_publish_summary_names_the_site_kind(scene: dict[str, Path | str]) -> None:
    """`kind` を指定せずに `publish` を実行した場合のテストです。概要に、種類が定義書である旨の行が表示されることを確認します。"""
    with given_step("定義書を公開する設定を用意する"):
        opts = _opts(scene)
    with when_step("種類を指定せずに公開する"):
        summary = store.publish(opts).summary
    with then_step("概要に種類が定義書である旨の行が表示される"):
        assert "- 種類: 定義書" in summary


@allure.title("リリース版のレポートを保管すると、`sources` をレポートの記録に書く")
def test_publish_release_report_writes_sources(scene: dict[str, Path | str]) -> None:
    """`--sources` を指定して、リリース版のレポートを `publish` に渡した場合のテストです。リリース版の `test-report/` にレポートが入り、記録の `reports` に `sources` が書かれ、`release` は空のままであることを確認します。"""
    with given_step("リリース版のレポートの元の記録とレポートの tar を用意する"):
        sources = Path(scene["tmp"]) / "report-sources.json"
        body = {"side": "release", "runs": [], "missing": ["pecot-tools"]}
        sources.write_text(json.dumps(body), encoding="utf-8")
        tar = _report_tar(scene, "rel-report")
    with when_step("リリース版のレポートを公開する"):
        code, summary, _ = store.publish(
            _report_opts(scene, "rel", side="release", sha=scene["c2"], sources=sources, tar=tar)
        )
    with then_step("終了コードとファイルと記録が得られる"):
        assert code == 0, summary
        files = _remote_files(scene)
        assert files["test-report/name.txt"] == "rel-report"
        assert "テストレポートはまだありません" in files["dev/test-report/index.html"]
        assert "<h1>リリース版はまだありません</h1>" in files["index.html"]
        meta = json.loads(files[".pecot-store.json"])
        assert meta["reports"]["release"]["sources"] == body
        assert meta["release"] is None
        assert "- 側: リリース版" in summary and "- 種類: レポート" in summary


@allure.title("保管済みより古い開発版のレポートは、保管せずに終了コード 0 で終了する")
def test_publish_skips_older_dev_report(scene: dict[str, Path | str]) -> None:
    """新しい開発版のレポートを保管した後で、古い SHA のレポートを `publish` に渡した場合のテストです。終了コード 0 で終了し、概要へ保管しない理由を表示し、リモートの内容を変更しないことを確認します。"""
    with given_step("新しい開発版のレポートを公開した保管先を用意する"):
        assert store.publish(_report_opts(scene, "rep2", sha=scene["c2"])).code == 0
        before = _remote_files(scene)
    with when_step("古い開発版のレポートを公開する"):
        code, summary, changed = store.publish(_report_opts(scene, "rep1", sha=scene["c1"]))
    with then_step("保管されず、リモートの中身が変わらない"):
        assert (code, changed) == (0, False)
        assert "- 採否: 保管しない（新しい開発版のレポートが先に保管されています）" in summary
        assert _remote_files(scene) == before


@allure.title(
    "開発版のレポートの新旧は、保管済みのレポートとだけ比べ、定義書の新旧とは関係なく扱う"
)
def test_publish_dev_report_is_compared_with_the_stored_report_only(
    scene: dict[str, Path | str],
) -> None:
    """定義書の開発版が新しい状態で、古い SHA のレポートを保管し、さらに古いレポートを保管した場合のテストです。最初のレポートは保管され、さらに古いレポートは保管されず、定義書とレポートの SHA がそれぞれ記録に残ることを確認します。"""
    with given_step("新しい開発版の定義書を公開した保管先を用意する"):
        # 定義書の開発版が新しくても、レポートの開発版が無ければ受ける。逆も同じ。
        assert store.publish(_opts(scene, sha=scene["c2"])).code == 0
    with when_step("古い SHA のレポートと、さらに古い SHA のレポートを順に公開する"):
        first = store.publish(_report_opts(scene, "rep1", sha=scene["c1"]))
        older = store.publish(_report_opts(scene, "rep0", sha=scene["c0"]))
        meta = json.loads(_remote_files(scene)[".pecot-store.json"])
    with then_step("最初のレポートは保管され、さらに古いレポートは保管されない"):
        assert (first.code, first.changed) == (0, True), first.summary
        assert older.changed is False
        assert (meta["dev"]["sha"], meta["reports"]["dev"]["sha"]) == (scene["c2"], scene["c1"])


@allure.title(
    "開発版のレポートの SHA が `main` の祖先でない場合は、終了コード 1 で終了し、push しない"
)
def test_publish_refuses_dev_report_outside_main(scene: dict[str, Path | str]) -> None:
    """`main` から分かれたブランチの commit を、開発版のレポートとして `publish` に渡した場合のテストです。終了コード 1 で終了し、概要へ祖先ではない旨を表示し、リモートにブランチを作成しないことを確認します。"""
    with given_step("main の外の commit を用意する"):
        history = Path(scene["history"])
        _run_git(history, "checkout", "-q", "-b", "topic")
        _run_git(history, "commit", "-q", "--allow-empty", "-m", "topic")
        topic = _run_git(history, "rev-parse", "HEAD")
    with when_step("その commit を開発版のレポートとして公開する"):
        code, summary, changed = store.publish(_report_opts(scene, "rep", sha=topic))
    with then_step("公開が断られ、何も push されない"):
        assert (code, changed) == (1, False)
        assert "が `main` の祖先ではありません" in summary
        assert _run_git(Path(scene["remote"]), "branch", "--list") == ""


@allure.title(
    "{side} のレポートの tar が `history.jsonl` を持つと、終了コード 1 で終了し、push しない"
)
@pytest.mark.parametrize("side", ["release", "dev"])
def test_publish_refuses_a_report_that_fails_report_check(
    scene: dict[str, Path | str], side: str
) -> None:
    """直下に `history.jsonl` を含むレポートの tar を、開発版とリリース版のそれぞれで `publish` に渡した場合のテストです。終了コード 1 で終了し、概要へ指摘と種類を表示し、リモートにブランチを作成しないことを確認します。"""
    with given_step("履歴を持つレポートの tar を用意する"):
        sources = Path(scene["tmp"]) / "report-sources.json"
        sources.write_text(json.dumps({"side": side, "runs": []}), encoding="utf-8")
        tar = _report_tar(scene, "bad", '{"u":1}\n')
    with when_step("そのレポートを公開する"):
        code, summary, changed = store.publish(
            _report_opts(scene, "unused", tar=tar, side=side, sources=sources)
        )
    with then_step("公開が断られ、理由が概要に表示される"):
        assert (code, changed) == (1, False)
        assert "  - `history.jsonl` は保管に置きません" in summary
        assert "- 種類: レポート" in summary
        assert _run_git(Path(scene["remote"]), "branch", "--list") == ""


@allure.title("PR 版は、テストレポートへのリンクを含む tar を拒否する")
def test_publish_refuses_pr_side_with_report_links(scene: dict[str, Path | str]) -> None:
    """テストレポートへのリンクを含む定義書の tar を、PR 版として `publish` に渡した場合のテストです。終了コードが 1 になり、概要にそのリンクの先がない旨の指摘が表示されることを確認します。"""
    with given_step("レポートへのリンクを含む定義書の tar を用意する"):
        tar = _site_tar(scene, "pr")
    with when_step("PR 版として公開する"):
        code, summary, _ = store.publish(
            _opts(scene, side="pr", pr=4, tree=None, tar=tar, open_prs=[4])
        )
    with then_step("公開が断られ、概要にリンクの先がない旨の指摘が表示される"):
        assert code == 1
        assert "`index.html`: `test-report/index.html` の先がありません" in summary


@allure.title("定義書の tar に `test-report/` が含まれる場合は、終了コード 1 で終了する")
def test_publish_refuses_a_site_tar_with_test_report(scene: dict[str, Path | str]) -> None:
    """`test-report/` のディレクトリを含む定義書の tar を `publish` に渡した場合のテストです。終了コードが 1 になり、概要に `test-report/` は保管がレポートを置く場所である旨が表示されることを確認します。"""
    with given_step("test-report を含む定義書の tar を用意する"):
        tar = Path(scene["tmp"]) / "own.tar"
        with tarfile.open(tar, "w") as t:
            _add_file(t, "./index.html", _page())
            _add_file(t, "./test-report/index.html", "own")
    with when_step("その tar を公開する"):
        code, summary, _ = store.publish(_opts(scene, tree=None, tar=tar))
    with then_step("公開が断られ、理由が概要に表示される"):
        assert code == 1
        assert "`./test-report/index.html`: `test-report/` は保管でレポートを置く所です" in summary


@allure.title(
    "レポートの `publish` に不正なオプション {over} を渡すと、{message} に関する例外が発生する"
)
@pytest.mark.parametrize(
    ("over", "message"),
    [
        ({"side": "pr", "pr": 4}, "--kind report"),
        ({"side": "none"}, "--kind report"),
        ({"tar": None}, "--tar"),
        ({"tar": None, "tree": Path(".")}, "--tar"),
        ({"kind": "other"}, "kind"),
        ({"side": "release"}, "--sources"),
    ],
)
def test_publish_report_option_errors(
    scene: dict[str, Path | str], over: dict[str, object], message: str
) -> None:
    """レポートの `publish` に、PR 版・側なし・tar なし・tree と tar の併用・不明な kind・`sources` のないリリース版を渡した場合のテストです。いずれも、該当するオプションを示す `ValueError` が発生することを確認します。"""
    with given_step("誤ったオプションを含むレポートの公開の設定を用意する"):
        opts = _report_opts(scene, "rep", **over)
    with when_step("レポートを公開する"):
        with pytest.raises(ValueError, match=message) as stopped:
            store.publish(opts)
    with then_step("該当するオプションを示す例外が発生する"):
        assert isinstance(stopped.value, ValueError)


@allure.title("`publish` コマンドでレポートの tar を渡すと、レポートとして保管し、変更ありと書く")
def test_publish_cli_report(scene: dict[str, Path | str]) -> None:
    """`--kind report` を指定して、レポートの tar を `store.py publish` で保管した場合のテストです。終了コードが 0 になり、`changed=true` が書かれ、`dev/test-report/` にレポートが入り、記録に `run_id` が入ることを確認します。"""
    with given_step("レポートの tar と公開の指定を用意する"):
        tar = _report_tar(scene, "cli")
        args = ("--kind", "report", "--side", "dev", "--tar", str(tar), "--sha", str(scene["c1"]))
    with when_step("`publish` コマンドを実行する"):
        result, output = _cli(scene, *args, "--run-id", "9")
    with then_step("終了コードと changed の出力と保管先のレポートが得られる"):
        assert result.returncode == 0, result.stderr
        assert output == "changed=true\n"
        files = _remote_files(scene)
        assert files["dev/test-report/name.txt"] == "cli"
        assert json.loads(files[".pecot-store.json"])["reports"]["dev"]["run_id"] == "9"
