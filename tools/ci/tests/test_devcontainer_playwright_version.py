"""devcontainer の playwright-deps の版が、pnpm-lock.yaml の playwright と一致することを pin する。

イメージに入れる Chromium の依存パッケージは、playwright-core の install-deps で決まる。
版がずれると、実行時に使う Chromium の依存と、イメージに入れたものが食い違う。
"""

from __future__ import annotations

import re
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("CI-ALL-RUNTIME_ENVIRONMENT"), pytest.mark.component]

_REPO_ROOT = Path(__file__).resolve().parents[3]


def _lock_playwright_versions() -> list[str]:
    text = (_REPO_ROOT / "pnpm-lock.yaml").read_text(encoding="utf-8")
    # sync-playwright-deps.mjs と同じ正規表現。
    return sorted(set(re.findall(r"^  playwright@(\d[^\s:]*):$", text, re.M)))


def _devcontainer_version() -> str:
    text = (_REPO_ROOT / ".devcontainer" / "devcontainer.json").read_text(encoding="utf-8")
    # JSONC なので json では読まず、該当の 1 行だけを取り出す。
    m = re.search(r'"\./features/playwright-deps"\s*:\s*\{\s*"version"\s*:\s*"([^"]*)"', text)
    assert m, "devcontainer.json に ./features/playwright-deps の version がない"
    return m.group(1)


@allure.title("devcontainer の playwright-deps の版は、pnpm-lock.yaml の playwright の版と一致する")
def test_playwright_deps_version_matches_lock() -> None:
    """`.devcontainer/devcontainer.json` の `playwright-deps` の `version` と、`pnpm-lock.yaml` の `playwright` のテストです。lock に `playwright` の版が 1 つだけ存在し、devcontainer の版がそれと一致していることを確認します。"""
    with given_step("pnpm-lock.yaml と devcontainer.json がある"):
        lock_path = _REPO_ROOT / "pnpm-lock.yaml"
        assert lock_path.exists()
    with when_step("pnpm-lock.yaml の playwright の版を読む"):
        locked = _lock_playwright_versions()
    with when_step("devcontainer.json の playwright-deps の版を読む"):
        actual = _devcontainer_version()
    with then_step("playwright の版が見つかり、devcontainer の版が lock と一致して、複数版でない"):
        assert locked, "pnpm-lock.yaml に playwright@X.Y.Z がない"
        assert actual in locked, (
            "devcontainer.json の playwright-deps の version を pnpm-lock.yaml の playwright にそろえる。"
            f" devcontainer.json: {actual}、pnpm-lock.yaml の playwright: {locked}"
            "（複数あるときは、Chromium を起動する playwright の版にそろえる）"
        )
        assert len(locked) == 1, (
            f"pnpm-lock.yaml に playwright が複数版ある: {locked}。"
            " どの版にそろえるかをこのテストで決め直す"
        )
