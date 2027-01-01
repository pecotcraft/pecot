"""pages-publish.yml の deploy の job。公開した PR 版のコミットに、commit status `pages / preview` を付ける。

待っている公開は、新しい公開に置き換わって取り消される。その run の PR にも付くように、公開した PR 版のすべてを見る。
決まりは specs/028-pages-site/contracts/pages.md の「commit status」。
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from collections.abc import Callable
from typing import cast

CONTEXT = "pages / preview"
SITE_URL = "https://pecotcraft.github.io/pecot"

Api = Callable[[list[str]], object]


def gh_api(args: list[str]) -> object:
    """gh api の JSON。失敗は RuntimeError にする。"""
    done = subprocess.run(["gh", "api", *args], capture_output=True, text=True, check=False)
    if done.returncode != 0:
        raise RuntimeError(f"gh api {' '.join(args)}: {done.stderr.strip()}")
    return json.loads(done.stdout)


def parse_previews(raw: str) -> dict[int, str]:
    """`{"<PR の番号>": "<コミットの SHA>"}` の JSON を読む。"""
    loaded = json.loads(raw)
    if not isinstance(loaded, dict):
        raise ValueError("--previews は JSON のオブジェクトです")
    previews: dict[int, str] = {}
    for number, sha in cast("dict[str, object]", loaded).items():
        if not re.fullmatch(r"[1-9][0-9]*", number):
            raise ValueError(f"--previews のキーが PR の番号ではありません: {number}")
        if not isinstance(sha, str) or not re.fullmatch(r"[0-9a-f]{40}", sha):
            raise ValueError(f"PR #{number} の値がコミットの SHA ではありません: {json.dumps(sha)}")
        previews[int(number)] = sha
    return previews


def has_status(api: Api, repo: str, sha: str) -> bool:
    """コミットに、成功の `pages / preview` が付いているか。"""
    combined = cast("dict[str, object]", api([f"repos/{repo}/commits/{sha}/status?per_page=100"]))
    statuses = cast("list[dict[str, object]]", combined["statuses"])
    return any(s["context"] == CONTEXT and s["state"] == "success" for s in statuses)


def set_status(api: Api, repo: str, number: int, sha: str) -> None:
    api(
        [
            "--method",
            "POST",
            f"repos/{repo}/statuses/{sha}",
            "-f",
            "state=success",
            "-f",
            f"context={CONTEXT}",
            "-f",
            f"target_url={SITE_URL}/pr/{number}/",
            "-f",
            "description=PR preview is published",
        ]
    )


def update(
    previews: dict[int, str], repo: str, api: Api = gh_api, log: Callable[[str], None] = print
) -> bool:
    """付いていないコミットにだけ付ける。1 つの PR で失敗しても、残りの PR に付ける。すべて済めば真。"""
    ok = True
    for number, sha in sorted(previews.items()):
        try:
            if has_status(api, repo, sha):
                log(f"PR #{number} {sha}: 設定済み")
                continue
            set_status(api, repo, number, sha)
            log(f"PR #{number} {sha}: 設定した")
        except RuntimeError as error:
            log(f"PR #{number} {sha}: 失敗（{error}）")
            ok = False
    return ok


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        description="公開した PR 版のコミットに commit status を付ける"
    )
    parser.add_argument("--repo", required=True)
    parser.add_argument("--previews", required=True, help="PR の番号とコミットの SHA の JSON")
    args = parser.parse_args(argv)
    return 0 if update(parse_previews(args.previews), args.repo) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
