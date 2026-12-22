"""check-pytest-scenarios.py と check-bats-scenarios.py が共有する、Given・When・Then の並びの判定。

決まりは .claude/rules/test-steps.md の「Given・When・Then」。
"""

from __future__ import annotations

CONVENTION = '(see "Given・When・Then" in .claude/rules/test-steps.md)'
HELPERS = {"given_step": "Given", "when_step": "When", "then_step": "Then"}
ORDER = ["Given", "When", "Then"]


def _joined(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def problem(kinds: list[str], unreadable: list[str]) -> str | None:
    """続けて並ぶ同じ種類を 1 つにまとめ、Given・When・Then でなければ英語の文言を返す。"""
    collapsed = [kind for index, kind in enumerate(kinds) if index == 0 or kinds[index - 1] != kind]
    if collapsed == ORDER:
        return None
    missing = [kind for kind in ORDER if kind not in collapsed]
    if not missing:
        return f"steps out of order: {', '.join(collapsed)}; expected {', '.join(ORDER)}"
    found = f"missing {_joined(missing)} step{'s' if len(missing) > 1 else ''}"
    if unreadable:
        noun = "function" if len(unreadable) == 1 else "functions"
        quoted = ", ".join(f"'{name}'" for name in unreadable)
        found += f"; cannot read {noun} {quoted} in this file"
    return found
