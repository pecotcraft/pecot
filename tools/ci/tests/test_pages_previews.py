"""pages_site/previews.py のテスト。公開した PR 版のコミットのうち、付いていないものにだけ commit status を付けること。"""

from __future__ import annotations

import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/pages_site"))

from previews import CONTEXT, parse_previews, update  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-DOCS_SITE"), pytest.mark.component]

REPO = "pecotcraft/pecot"
A = "a" * 40
B = "b" * 40
C = "c" * 40


class FakeApi:
    """コミットごとの commit status を持つ GitHub の代わり。broken のコミットは、読むと失敗する。"""

    def __init__(self, statuses: dict[str, list[dict[str, str]]], broken: str = "") -> None:
        self.statuses = statuses
        self.broken = broken
        self.posted: list[list[str]] = []

    def __call__(self, args: list[str]) -> object:
        if args[0] == "--method":
            self.posted.append(args)
            return {}
        sha = args[0].split("/")[4]
        if sha == self.broken:
            raise RuntimeError("gh api: HTTP 502")
        return {"statuses": self.statuses.get(sha, [])}


def _posted_shas(api: FakeApi) -> list[str]:
    return [args[2].rsplit("/", 1)[1] for args in api.posted]


@allure.title("3 件の PR 版を 1 回で公開すると、3 件すべてのコミットに成功のステータスを付ける")
def test_sets_the_status_on_every_published_preview() -> None:
    """`update` に、ステータスの付いていない 3 件の PR 版を渡すテストです。3 件すべてのコミットに、その PR のプレビューの URL を指す `pages / preview` の成功を送信することを確認します。"""
    with given_step("3 件の PR のコミットに、ステータスが付いていない"):
        api = FakeApi({})
    with when_step("3 件の PR 版を渡して実行する"):
        ok = update({3: C, 1: A, 2: B}, REPO, api, log=lambda _: None)
    with then_step("3 件のコミットに、PR ごとの URL を指すステータスを送信する"):
        assert ok
        assert _posted_shas(api) == [A, B, C]
        for number, args in enumerate(api.posted, start=1):
            assert args[:2] == ["--method", "POST"]
            assert "state=success" in args
            assert f"context={CONTEXT}" in args
            assert f"target_url=https://pecotcraft.github.io/pecot/pr/{number}/" in args


@allure.title("成功のステータスが付いているコミットには、送信しない")
def test_skips_commits_that_already_have_the_status() -> None:
    """`update` に、付いているコミットと付いていないコミットを渡すテストです。`pages / preview` が成功のコミットだけを省き、別の context だけのコミットと、成功でないコミットには送信することを確認します。"""
    with given_step("成功済み・別の context だけ・成功でない、の 3 つのコミットがある"):
        api = FakeApi(
            {
                A: [{"context": CONTEXT, "state": "success"}],
                B: [{"context": "ci-result", "state": "success"}],
                C: [{"context": CONTEXT, "state": "failure"}],
            }
        )
    with when_step("3 件の PR 版を渡して実行する"):
        ok = update({1: A, 2: B, 3: C}, REPO, api, log=lambda _: None)
    with then_step("成功済みのコミットだけを省く"):
        assert ok
        assert _posted_shas(api) == [B, C]


@allure.title("1 件のコミットで API が失敗しても、残りのコミットへの設定を続けて、失敗を返す")
def test_continues_after_a_failure_and_reports_it() -> None:
    """`update` の途中で GitHub の API が失敗する場合のテストです。失敗の後もステータスの送信を続け、偽を返して、失敗した PR の番号を出力することを確認します。"""
    with given_step("1 件目のコミットの読み出しが失敗する"):
        api = FakeApi({}, broken=A)
        lines: list[str] = []
    with when_step("2 件の PR 版を渡して実行する"):
        ok = update({1: A, 2: B}, REPO, api, log=lines.append)
    with then_step("2 件目に送信し、偽を返して、失敗した PR を示す"):
        assert not ok
        assert _posted_shas(api) == [B]
        assert lines[0].startswith("PR #1 ")
        assert "HTTP 502" in lines[0]


@allure.title("PR の番号とコミットの SHA の JSON を、番号ごとの SHA として読む")
def test_parses_numbers_and_shas() -> None:
    """`parse_previews` に正しい形の JSON を渡すテストです。キーを整数の番号にして返し、空のオブジェクトでは空を返すことを確認します。"""
    with given_step("PR 版が 2 件の JSON と、1 件も無い JSON がある"):
        two = f'{{"1540":"{A}","7":"{B}"}}'
        empty = "{}"
    with when_step("それぞれを読む"):
        result = (parse_previews(two), parse_previews(empty))
    with then_step("番号ごとの SHA と、空を返す"):
        assert result == ({1540: A, 7: B}, {})


@allure.title("{raw} は形が違うので、エラーで止める")
@pytest.mark.parametrize("raw", ["[]", '{"../x":"' + A + '"}', '{"1":"main"}', '{"1":null}'])
def test_rejects_malformed_previews(raw: str) -> None:
    """`parse_previews` に、オブジェクトでない JSON、番号でないキー、SHA でない値を渡すテストです。API を呼ぶ前に `ValueError` で止まることを確認します。"""
    with given_step("形の違う JSON がある"):
        value = raw
    with when_step("読む"):
        with pytest.raises(ValueError) as caught:
            parse_previews(value)
    with then_step("ValueError になる"):
        assert "--previews" in str(caught.value) or "SHA" in str(caught.value)
