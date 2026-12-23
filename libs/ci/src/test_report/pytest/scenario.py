"""pytest のテストの本体を Given・When・Then の step に分ける補助。

決まりは .claude/rules/test-steps.md の「Given・When・Then」。`with given_step("…"):` の形で使う。
"""

from __future__ import annotations

from contextlib import AbstractContextManager

import allure


def given_step(name: str) -> AbstractContextManager[None]:
    """前提の状態を作る step。名前に `Given: ` を付ける。"""
    return allure.step(f"Given: {name}")


def when_step(name: str) -> AbstractContextManager[None]:
    """確かめる操作をする step。名前に `When: ` を付ける。"""
    return allure.step(f"When: {name}")


def then_step(name: str) -> AbstractContextManager[None]:
    """期待結果を確かめる step。名前に `Then: ` を付ける。"""
    return allure.step(f"Then: {name}")
