"""リリース版の材料（ReleaseSources）を、リリース版の単位ごとの最新のタグから決める。

単位は libs/interface-spec/targets.json の plugins の各キーで、タグの形は nx.json の同じ名前のグループから読む。
標準出力に tags・commits・skeleton の JSON を出す。--record に release-sources.json を書く。
--report release のときは、リリース版のテストレポートの材料（ReportSources）と matrix を出す。
ci_only のテストスイートは main で実行せず、--repo の CI の run が上げた結果を dev_sources.py で拾う。
開発版の材料は .githooks/scripts/test_report/dev_sources.py が決める。
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path
from types import ModuleType
from typing import cast

REPORT_LANES = ".githooks/scripts/test_report/report-lanes.json"
TARGETS = "libs/interface-spec/targets.json"
NX_JSON = "nx.json"
_SHA = re.compile(r"[0-9a-f]{40}")
_SEMVER = r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"


def _load_module(name: str, file: str) -> ModuleType:
    # test_report のディレクトリは sys.path に無いので、generate.py と同じくパスで読む
    path = Path(__file__).resolve().parents[1] / "test_report" / file
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise ImportError(f"{path} を読めません")
    module = importlib.util.module_from_spec(spec)
    # dataclass は定義の中で sys.modules から自分のモジュールを引く。
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


report_matrix = cast(
    "Callable[[object], list[dict[str, str]]]",
    _load_module("test_report_lanes", "lanes.py").matrix,
)
dev_sources = _load_module("test_report_dev_sources", "dev_sources.py")

# コミットと、その単位の ci_only のテストスイートの report-lanes.json の項目から、拾った CI の結果（LaneLatest）を返す。
FindLatest = Callable[[str, list[dict[str, object]]], list[dict[str, object]]]


class ReleaseSourcesError(ValueError):
    pass


@dataclass(frozen=True)
class Unit:
    """リリース版の単位。tag は nx.json の releaseTag.pattern を補った形で、{version} を残す。"""

    name: str
    root: str
    tag: str

    def version_of(self, tag: str) -> tuple[int, int, int] | None:
        # fullmatch なので、プレリリースの接尾辞のあるタグと、名前が前方一致する別の単位のタグは外れる。
        head, tail = self.tag.split("{version}")
        match = re.fullmatch(re.escape(head) + _SEMVER + re.escape(tail), tag)
        if match is None:
            return None
        return (int(match[1]), int(match[2]), int(match[3]))


@dataclass(frozen=True)
class ReleaseSources:
    tags: dict[str, str]
    commits: dict[str, str]
    skeleton: str

    def record(self) -> dict[str, object]:
        return {"tags": self.tags, "commits": self.commits, "skeleton": self.skeleton}

    def to_json(self) -> dict[str, object]:
        return self.record()


@dataclass(frozen=True)
class ReportSources:
    side: str
    runs: list[dict[str, object]]
    missing: list[str]
    jobs: list[dict[str, str]]
    latest: list[dict[str, object]]

    def record(self) -> dict[str, object]:
        """report-sources.json の形。"""
        return {
            "side": self.side,
            "runs": self.runs,
            "missing": self.missing,
            "latest": self.latest,
        }

    def to_json(self) -> dict[str, object]:
        return {"sources": self.record(), "matrix": self.jobs}


def _str_map(data: dict[str, object], key: str) -> dict[str, str]:
    value = data.get(key)
    if not isinstance(value, dict):
        raise ReleaseSourcesError(f"{key} がオブジェクトではありません")
    items = cast("dict[object, object]", value)
    if not all(isinstance(k, str) and isinstance(v, str) for k, v in items.items()):
        raise ReleaseSourcesError(f"{key} の値が文字列ではありません")
    return cast("dict[str, str]", items)


def from_json(data: object) -> ReleaseSources:
    """release_sources.py の標準出力の JSON を読み戻す。"""
    if not isinstance(data, dict):
        raise ReleaseSourcesError("ReleaseSources がオブジェクトではありません")
    obj = cast("dict[str, object]", data)
    skeleton = obj.get("skeleton")
    if not isinstance(skeleton, str):
        raise ReleaseSourcesError("skeleton が文字列ではありません")
    sources = ReleaseSources(
        tags=_str_map(obj, "tags"),
        commits=_str_map(obj, "commits"),
        skeleton=skeleton,
    )
    if set(sources.tags) != set(sources.commits) or not sources.tags:
        raise ReleaseSourcesError("tags と commits の単位がそろいません")
    return sources


def _object(value: object, where: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ReleaseSourcesError(f"{where} がオブジェクトではありません")
    return cast("dict[str, object]", value)


def _read_object(path: Path) -> dict[str, object]:
    try:
        data: object = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ReleaseSourcesError(f"{path} を読めません: {error}") from error
    return _object(data, str(path))


def _unit(name: str, entry: object, groups: dict[str, object]) -> Unit:
    target = _object(entry, f"{TARGETS} の plugins.{name}")
    root = target.get("root", f"plugins/{name}")
    if not isinstance(root, str) or not root:
        raise ReleaseSourcesError(f"{TARGETS} の plugins.{name}.root が文字列ではありません")
    if name not in groups:
        raise ReleaseSourcesError(
            f"{NX_JSON} に、{TARGETS} の {name} と同じ名前のリリースのグループがありません"
        )
    group = _object(groups[name], f"{NX_JSON} の release.groups.{name}")
    if group.get("projects") != [name]:
        raise ReleaseSourcesError(
            f"{NX_JSON} のグループ {name} の projects が {json.dumps([name])} ではありません:"
            f" {json.dumps(group.get('projects'), ensure_ascii=False)}"
        )
    release_tag = _object(group.get("releaseTag", {}), f"{NX_JSON} のグループ {name} の releaseTag")
    pattern = release_tag.get("pattern")
    if not isinstance(pattern, str):
        raise ReleaseSourcesError(
            f"{NX_JSON} のグループ {name} に releaseTag.pattern がありません（nx の既定の形は読みません）"
        )
    # fixed のグループのタグは、nx が {version} と {releaseGroupName} だけを補って打つ（createGitTagValues）。
    tag = pattern.replace("{releaseGroupName}", name)
    if tag not in (f"{name}-v{{version}}", f"{name}/v{{version}}"):
        raise ReleaseSourcesError(
            f"{NX_JSON} のグループ {name} の releaseTag.pattern（{pattern}）を補った形が"
            f" {name}-v{{version}} でも {name}/v{{version}} でもありません"
            "（fixed のグループでは、nx は {projectName} を補わずにタグを打ちます）"
        )
    return Unit(name=name, root=root, tag=tag)


def units(root: Path) -> dict[str, Unit]:
    """リリース版の単位を、targets.json の plugins の各キーと nx.json の同じ名前のグループから決める。"""
    plugins = _object(_read_object(root / TARGETS).get("plugins"), f"{TARGETS} の plugins")
    release = _object(_read_object(root / NX_JSON).get("release"), f"{NX_JSON} の release")
    groups = _object(release.get("groups"), f"{NX_JSON} の release.groups")
    if not plugins:
        raise ReleaseSourcesError(f"{TARGETS} の plugins が空です")
    return {name: _unit(name, plugins[name], groups) for name in sorted(plugins)}


def latest_tags(tag_names: Iterable[str], units: Iterable[Unit]) -> dict[str, str]:
    names = list(tag_names)
    result: dict[str, str] = {}
    for unit in sorted(units, key=lambda u: u.name):
        versions = [(v, tag) for tag in names if (v := unit.version_of(tag)) is not None]
        if not versions:
            form = unit.tag.replace("{version}", "<semver>")
            raise ReleaseSourcesError(f"{unit.name} のリリースのタグ（{form}）がありません")
        result[unit.name] = max(versions)[1]
    return result


def resolve_tags(
    tag_names: Iterable[str],
    units: Iterable[Unit],
    *,
    commit_of: Callable[[str], str],
    is_ancestor: Callable[[str, str], bool],
    main: str,
) -> tuple[dict[str, str], dict[str, str], str]:
    """単位ごとのタグとそのコミット、骨組みのコミットを決める。"""
    tags = latest_tags(tag_names, units)
    commits: dict[str, str] = {}
    for plugin, tag in tags.items():
        commit = commit_of(tag)
        if not _SHA.fullmatch(commit):
            raise ReleaseSourcesError(f"{tag} のコミットが 40 桁の SHA ではありません: {commit}")
        if not is_ancestor(commit, main):
            raise ReleaseSourcesError(f"{tag}（{commit}）が {main} の祖先ではありません")
        commits[plugin] = commit

    unique = list(dict.fromkeys(commits.values()))
    skeleton = next(
        (c for c in unique if all(is_ancestor(other, c) for other in unique)),
        None,
    )
    if skeleton is None:
        listed = ", ".join(f"{tags[p]}（{c[:7]}）" for p, c in commits.items())
        raise ReleaseSourcesError(
            f"ほかのすべてのタグのコミットを祖先に持つタグがありません: {listed}"
        )
    return tags, commits, skeleton


def resolve(
    tag_names: Iterable[str],
    units: Iterable[Unit],
    *,
    commit_of: Callable[[str], str],
    is_ancestor: Callable[[str, str], bool],
    main: str,
) -> ReleaseSources:
    tags, commits, skeleton = resolve_tags(
        tag_names, units, commit_of=commit_of, is_ancestor=is_ancestor, main=main
    )
    return ReleaseSources(tags=tags, commits=commits, skeleton=skeleton)


def _owned_by(plugin: str | None) -> Callable[[dict[str, object]], bool]:
    """その単位のテストスイートか。None は単位に属さないテストスイート（libs と .githooks）。"""
    return lambda entry: entry.get("plugin") == plugin


def _report_jobs(
    data: object,
    where: str,
    commit: str,
    keep: Callable[[dict[str, object]], bool],
    find_latest: FindLatest,
) -> tuple[list[dict[str, str]], list[dict[str, object]]]:
    """report-lanes.json のうち keep に当たるテストスイートの、matrix と拾った CI の結果。

    ci_only のテストスイートは、テスト環境の鍵を持つ CI だけで実行するので、main で実行し直さず、
    commit から遡って CI の結果を拾う。
    """
    try:
        report_matrix(data)
        kept = [e for e in cast("list[dict[str, object]]", data) if keep(e) and "results" in e]
        ci_only = [e for e in kept if e.get("ci_only") is True]
        jobs = [
            {**job, "commit": commit}
            for job in report_matrix([e for e in kept if e.get("ci_only") is not True])
        ]
        latest = find_latest(commit, ci_only) if ci_only else []
    except ValueError as error:
        raise ReleaseSourcesError(f"{where}: {error}") from error
    return jobs, latest


def _report_sources(
    side: str,
    groups: list[list[dict[str, str]]],
    missing: list[str],
    latest: list[dict[str, object]],
) -> ReportSources:
    runs: list[dict[str, object]] = [
        {"commit": jobs[0]["commit"], "lanes": [job["lane"] for job in jobs]} for jobs in groups
    ]
    jobs = sorted((job for group in groups for job in group), key=lambda job: job["lane"])
    seen: dict[str, str] = {}
    for job in jobs:
        if job["slug"] in seen:
            raise ReleaseSourcesError(
                f"slug {job['slug']} が {seen[job['slug']]} と {job['lane']} で重なります"
            )
        seen[job["slug"]] = job["lane"]
    latest = sorted(latest, key=lambda entry: str(entry["lane"]))
    return ReportSources(side=side, runs=runs, missing=missing, jobs=jobs, latest=latest)


def report_release(
    tag_names: Iterable[str],
    units: Iterable[Unit],
    *,
    commit_of: Callable[[str], str],
    is_ancestor: Callable[[str, str], bool],
    read_lanes: Callable[[str], object | None],
    main: str,
    find_latest: FindLatest,
) -> ReportSources:
    """リリース版の ReportSources。read_lanes はコミットの report-lanes.json を読み、無ければ None。"""
    tags, commits, skeleton = resolve_tags(
        tag_names, units, commit_of=commit_of, is_ancestor=is_ancestor, main=main
    )
    groups: list[list[dict[str, str]]] = []
    latest: list[dict[str, object]] = []
    missing: list[str] = []
    for plugin, tag in tags.items():
        data = read_lanes(commits[plugin])
        where = f"{tag}:{REPORT_LANES}"
        jobs, found = (
            ([], [])
            if data is None
            else _report_jobs(data, where, commits[plugin], _owned_by(plugin), find_latest)
        )
        if jobs:
            groups.append(jobs)
        latest += found
        if not jobs and not found:
            missing.append(plugin)
    # 結果を出せる単位が無ければ、単位に属さないテストスイートだけのレポートは作らない。
    shared = read_lanes(skeleton) if groups or latest else None
    if shared is not None:
        where = f"{skeleton[:7]}:{REPORT_LANES}"
        jobs, found = _report_jobs(shared, where, skeleton, _owned_by(None), find_latest)
        if jobs:
            groups.append(jobs)
        latest += found
    return _report_sources("release", groups, missing, latest)


def _no_lanes(_commit: str) -> list[str]:
    return []


def _git(root: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, check=False)


def _git_out(root: Path, *args: str) -> str:
    result = _git(root, *args)
    if result.returncode != 0:
        raise ReleaseSourcesError(f"git {' '.join(args)} が失敗しました: {result.stderr.strip()}")
    return result.stdout


def _git_ancestor(root: Path) -> Callable[[str, str], bool]:
    def is_ancestor(a: str, b: str) -> bool:
        result = _git(root, "merge-base", "--is-ancestor", a, b)
        if result.returncode not in (0, 1):
            raise ReleaseSourcesError(
                f"git merge-base --is-ancestor {a} {b} が失敗しました: {result.stderr.strip()}"
            )
        return result.returncode == 0

    return is_ancestor


def _git_reader(root: Path, path: str) -> Callable[[str], object | None]:
    """コミットの path を JSON で読む。ファイルが無ければ None。"""

    def read(commit: str) -> object | None:
        # blob の無い clone では show が blob を取りに行くので、パスの有無は tree だけで引く。
        if _git(root, "rev-parse", "--verify", "--quiet", f"{commit}:{path}").returncode != 0:
            return None
        text = _git_out(root, "show", f"{commit}:{path}")
        try:
            return json.loads(text)
        except json.JSONDecodeError as error:
            raise ReleaseSourcesError(
                f"{commit[:7]}:{path} を JSON として読めません: {error}"
            ) from error

    return read


def _git_commit_of(root: Path) -> Callable[[str], str]:
    return lambda tag: _git_out(root, "rev-parse", f"{tag}^{{commit}}").strip()


def resolve_git(root: Path, main: str) -> ReleaseSources:
    return resolve(
        _git_out(root, "tag", "-l").split(),
        units(root).values(),
        commit_of=_git_commit_of(root),
        is_ancestor=_git_ancestor(root),
        main=main,
    )


def _log(line: str) -> None:
    print(line, file=sys.stderr)


def git_find_latest(root: Path, repo: str | None) -> FindLatest:
    """dev_sources.py の resolve で、コミットから first-parent で遡って CI の結果を拾う。

    前の開発版の run は読まない。リリースの land と同時に動く開発版の run があっても、
    verify.py が求め直す材料を変えないためだ。
    """

    def find(commit: str, entries: list[dict[str, object]]) -> list[dict[str, object]]:
        if repo is None:
            raise ReleaseSourcesError(
                "ci_only のテストスイートの CI の結果を拾うには、--repo が要ります"
            )
        max_commits = dev_sources.DEFAULT_MAX_COMMITS
        commits = _git_out(
            root, "rev-list", "--first-parent", f"--max-count={max_commits + 1}", commit
        ).split()
        work = Path(tempfile.mkdtemp(prefix="release-sources-", dir=dev_sources.work_dir(root)))
        try:
            gh = dev_sources.GitHub(
                repo, dev_sources.gh_api(root), dev_sources.gh_download(root, repo), work
            )
            report = dev_sources.resolve(
                commit,
                commits,
                entries,
                gh,
                list_lanes=_no_lanes,
                is_ancestor=dev_sources.git_ancestor(root),
                max_commits=max_commits,
                use_prev_runs=False,
                log=_log,
            )
        finally:
            shutil.rmtree(work, ignore_errors=True)
        if report.on_main:
            raise ReleaseSourcesError(f"ci_only でないテストスイートを拾いました: {report.on_main}")
        return [entry.to_json() for entry in report.latest]

    return find


def resolve_report_git(root: Path, *, main: str, repo: str | None = None) -> ReportSources:
    return report_release(
        _git_out(root, "tag", "-l").split(),
        units(root).values(),
        commit_of=_git_commit_of(root),
        is_ancestor=_git_ancestor(root),
        read_lanes=_git_reader(root, REPORT_LANES),
        main=main,
        find_latest=git_find_latest(root, repo),
    )


def _write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--main", default="origin/main")
    parser.add_argument("--root", type=Path, default=Path("."))
    parser.add_argument("--record", type=Path)
    parser.add_argument(
        "--report", choices=["release"], help="リリース版のテストレポートの材料と matrix を出す"
    )
    parser.add_argument(
        "--repo", help="--report で、ci_only のテストスイートの CI の結果を拾うリポ（owner/repo）"
    )
    args = parser.parse_args(argv[1:])
    if args.report is not None and args.record is not None:
        parser.error("--report は --record と一緒に使えません")
    if args.repo is not None and args.report is None:
        parser.error("--repo は --report と一緒に使います")
    try:
        if args.report is not None:
            report = resolve_report_git(args.root, main=args.main, repo=args.repo)
            print(json.dumps(report.to_json(), ensure_ascii=False, separators=(",", ":")))
            return 0
        sources = resolve_git(args.root, args.main)
    except ReleaseSourcesError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    if args.record is not None:
        _write_json(args.record, sources.record())
    print(json.dumps(sources.to_json(), ensure_ascii=False, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
