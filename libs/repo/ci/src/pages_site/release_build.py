"""リリース版の側を、dev container を立てたホストで作る（contracts/pages.md の「リリース版の build」）。

--sources に release_sources.py の標準出力、--out に側の artifact のディレクトリを渡す。
--report-sources には、release_sources.py --report release の標準出力の sources を渡す。
env の RUNNER_TEMP・GITHUB_WORKSPACE を使い、dev-container.sh up の後に呼ぶ。
"""

from __future__ import annotations

import argparse
import json
import os
import shlex
import shutil
import subprocess
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol, cast

from release_sources import ReleaseSources, ReleaseSourcesError, from_json, units

CONTAINER_ROOT = "/workspaces/base/pecot"
SITE_ENV = ("PECOT_SITE_SIDE", "PECOT_SITE_REPORT_PLUGINS")
# --update-remote-user-uid-default never のため、コンテナの vscode の UID は 1000（dev-container.sh の up と同じ前提）。


class Runner(Protocol):
    def __call__(self, argv: Sequence[str], *, env: Mapping[str, str]) -> int: ...


class BuildError(RuntimeError):
    pass


def report_missing(data: object) -> list[str]:
    """リリース版の ReportSources の sources（report-sources.json の形）から、レポートに入らない単位。"""
    if not isinstance(data, dict):
        raise ValueError("オブジェクトではありません")
    record = cast("dict[str, object]", data)
    if record.get("side") != "release":
        raise ValueError(f"side が release ではありません: {record.get('side')}")
    missing = record.get("missing")
    if not isinstance(missing, list):
        raise ValueError("missing が配列ではありません")
    names = cast("list[object]", missing)
    if not all(isinstance(name, str) for name in names):
        raise ValueError("missing に文字列でない値があります")
    return cast("list[str]", names)


@dataclass
class Build:
    sources: ReleaseSources
    # 単位の名前から、タグの中身で差し替える置き場所（release_sources.units の root）。
    roots: dict[str, str]
    # テストレポートに入らない単位（ReportSources の missing）。
    report_missing: list[str]
    workspace: Path
    temp: Path
    out: Path
    env: Mapping[str, str]
    run: Runner

    @property
    def tools(self) -> Path:
        return self.temp / "pages-release-tools"

    def _must(self, argv: Sequence[str], env: Mapping[str, str] | None = None) -> None:
        rc = self.run(argv, env=env or self.env)
        if rc != 0:
            raise BuildError(f"{shlex.join(argv)} が {rc} で終わりました")

    def _dc(self, *args: str) -> list[str]:
        return [str(self.tools / "dev-container.sh"), *args]

    def _exec(self, cmd: str) -> list[str]:
        return self._dc("exec", "--", f"cd {CONTAINER_ROOT} && {cmd}")

    def _restore_owner(self) -> None:
        self._must(self._dc("restore-owner"))

    def _checkout(self, commit: str) -> None:
        # restore-owner の後はランナーの持ち物なので、give-owner でコンテナの UID へ戻してから中で書かせる。
        self._restore_owner()
        self._must(["git", "-C", str(self.workspace), "checkout", "--force", commit])
        self._must(self._dc("give-owner"))
        self._must(self._exec("pnpm install --frozen-lockfile"))

    def _copy_tools(self) -> None:
        # checkout でタグの古い版に替わらないよう、呼ぶスクリプトを作業ツリーの外へ写してから使う。
        self.tools.mkdir(parents=True, exist_ok=True)
        shutil.copy2(
            self.workspace / "libs/repo/ci/bin/dev-container.sh", self.tools / "dev-container.sh"
        )

    def assemble(self) -> None:
        self._checkout(self.sources.skeleton)
        self._restore_owner()
        git = ["git", "-C", str(self.workspace)]
        for plugin, commit in sorted(self.sources.commits.items()):
            root = self.roots[plugin]
            self._must([*git, "rm", "-r", "-q", "--ignore-unmatch", root])
            self._must([*git, "checkout", commit, "--", root])

    def site_env(self) -> dict[str, str]:
        env = dict(self.env)
        env["PECOT_SITE_SIDE"] = "release"
        env["PECOT_SITE_REPORT_PLUGINS"] = ",".join(
            p for p in sorted(self.sources.tags) if p not in self.report_missing
        )
        names = dict.fromkeys([*env.get("DEVCONTAINER_ENV", "").split(), *SITE_ENV])
        env["DEVCONTAINER_ENV"] = "\n".join(names)
        return env

    def build_site(self) -> None:
        self._must(self._dc("give-owner"))
        self._must(
            self._exec("pnpm exec nx run docs-site:docs --skip-nx-cache"), env=self.site_env()
        )

    def pack(self) -> None:
        self._restore_owner()
        self.out.mkdir(parents=True, exist_ok=True)
        # #1933 より前のリリースのコミットを骨組みにすると、docs-site は libs/docs-site/ にある。
        found = [
            self.workspace / d / "docs/_build" for d in ("libs/repo/docs-site", "libs/docs-site")
        ]
        build_dir = next((d for d in found if d.is_dir()), found[0])
        self._must(["tar", "-C", str(build_dir), "-cf", str(self.out / "site.tar"), "."])
        (self.out / "release-sources.json").write_text(
            json.dumps(self.sources.record(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

    def all(self) -> None:
        self._copy_tools()
        self.assemble()
        self.build_site()
        self.pack()


def _subprocess_runner(cwd: Path) -> Runner:
    def run(argv: Sequence[str], *, env: Mapping[str, str]) -> int:
        sys.stdout.flush()
        return subprocess.run(list(argv), cwd=cwd, env=dict(env), check=False).returncode

    return run


def main(
    argv: list[str], env: Mapping[str, str] | None = None, runner: Runner | None = None
) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--report-sources", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv[1:])
    env = dict(os.environ if env is None else env)
    workspace, temp = env.get("GITHUB_WORKSPACE"), env.get("RUNNER_TEMP")
    if not workspace or not temp:
        print("ERROR: GITHUB_WORKSPACE と RUNNER_TEMP が要ります", file=sys.stderr)
        return 1
    try:
        sources = from_json(json.loads(args.sources.read_text(encoding="utf-8")))
    except (OSError, ValueError) as error:
        print(f"ERROR: {args.sources}: {error}", file=sys.stderr)
        return 1
    try:
        missing = report_missing(json.loads(args.report_sources.read_text(encoding="utf-8")))
    except (OSError, ValueError) as error:
        print(f"ERROR: {args.report_sources}: {error}", file=sys.stderr)
        return 1
    try:
        # 骨組みへ checkout すると古い targets.json に替わるので、その前に main の作業ツリーで読む。
        found = units(Path(workspace))
        if set(found) != set(sources.commits):
            raise ReleaseSourcesError(
                f"{args.sources} の単位（{', '.join(sorted(sources.commits))}）が、"
                f"作業ツリーの単位（{', '.join(found)}）とそろいません"
            )
        Build(
            sources=sources,
            roots={name: unit.root for name, unit in found.items()},
            report_missing=missing,
            workspace=Path(workspace),
            temp=Path(temp),
            out=args.out.resolve(),
            env=env,
            run=runner or _subprocess_runner(Path(workspace)),
        ).all()
    except (BuildError, ReleaseSourcesError, OSError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
