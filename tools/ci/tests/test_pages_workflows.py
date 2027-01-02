"""ドキュメントサイトの workflow（pages-build.yml・pages-deploy.yml・pages-publish.yml）の静的な確かめ。

ci.yml がサイトを作らないことと、ruleset も確かめる。

契機・権限・concurrency・artifact の決まりは specs/028-pages-site/contracts/pages.md にある。
pages-deploy.yml は workflow_run で main の定義だけが動き、マージの後でないと確かめられないため、形をここで固定する。
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

import allure
import pytest
import yaml
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/pages_site"))

import previews  # noqa: E402
import served  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-DOCS_SITE"), pytest.mark.component]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_BUILD = _REPO_ROOT / ".github/workflows/pages-build.yml"
_DEPLOY = _REPO_ROOT / ".github/workflows/pages-deploy.yml"
_PUBLISH = _REPO_ROOT / ".github/workflows/pages-publish.yml"
_REPORT = _REPO_ROOT / ".github/workflows/test-report.yml"
_CI = _REPO_ROOT / ".github/workflows/ci.yml"
_WORKFLOWS = _REPO_ROOT / ".github/workflows"
_ACTIONLINT = _REPO_ROOT / ".github/actionlint.yaml"
_RULESETS = _REPO_ROOT / ".github/rulesets"

# サイトのビルドが読む材料（定義書・要件の .feature とそのコード・Sphinx の設定・ロゴ）と、ビルドの手順と環境。
_SITE_PATHS = [
    "tools/docs-site/docs/**",
    "tools/docs-site/targets.json",
    "plugins/*/interface/**",
    "packages/pecot-actions/interface/**",
    "**/features/*.feature",
    "**/project.json",
    "plugins/*/skills/*/SKILL.md",
    "packages/pecot-actions/workflows/*.yml",
    "tools/docs-site/src/**",
    ".github/assets/**",
    ".github/workflows/pages-build.yml",
    "tools/ci/bin/dev-container.sh",
    ".devcontainer/**",
    "nx.json",
]
_PAGES_ACTIONS = {
    "actions/configure-pages": "v6.0.0",
    "actions/upload-pages-artifact": "v5.0.0",
    "actions/deploy-pages": "v5.0.1",
}


def _load(path: Path) -> dict[Any, Any]:
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def _job(path: Path, name: str) -> dict[str, Any]:
    return _load(path)["jobs"][name]


def _steps(path: Path, job: str) -> list[dict[str, Any]]:
    return _job(path, job)["steps"]


def _step(path: Path, job: str, name: str) -> dict[str, Any]:
    return next(s for s in _steps(path, job) if s.get("name") == name)


def _uses(path: Path, job: str, action: str) -> list[dict[str, Any]]:
    return [s for s in _steps(path, job) if s.get("uses", "").startswith(f"{action}@")]


def _path_filter_matches(file: str, pattern: str) -> bool:
    """Actions の paths の `*`（/ を含まない）と `**`（/ を含む）だけを読む。`/**/` は、間のディレクトリが無い場合にも当たる。"""
    regex = "".join(
        "/(?:.*/)?"
        if part == "/**/"
        else ".*"
        if part == "**"
        else "[^/]*"
        if part == "*"
        else re.escape(part)
        for part in re.split(r"(/\*\*/|\*\*|\*)", pattern)
    )
    return re.fullmatch(regex, file) is not None


def _all_steps(path: Path) -> list[dict[str, Any]]:
    return [step for job in _load(path)["jobs"].values() for step in job.get("steps", [])]


# ---------------------------------------------------------------- pages-build.yml


@allure.title(
    "pages-build は、main への push・PR の更新・手動の起動で動き、手動の起動では側を選べる"
)
def test_build_triggers() -> None:
    """`pages-build.yml` の契機のテストです。`push` は main だけ、`pull_request` はサイトの材料に触る PR の 4 種類のイベントで動くことを確認します。`workflow_dispatch` は、`release` と `dev` から選ぶ `side` だけを入力に持ちます。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("pages-build.yml の契機を読む"):
        on = _load(_BUILD)[True]
    with then_step(
        "push は main だけで、pull_request は 4 種類のイベントで動き、手動の起動は側だけを入力とする"
    ):
        assert on["push"] == {"branches": ["main"]}
        # closed の run は、閉じた PR の掃除を起こすためだけにある。
        assert on["pull_request"] == {
            "types": ["opened", "synchronize", "reopened", "closed"],
            "paths": _SITE_PATHS,
        }
        inputs = on["workflow_dispatch"]["inputs"]
        assert set(inputs) == {"side"}
        assert inputs["side"]["type"] == "choice"
        assert inputs["side"]["options"] == ["release", "dev"]
        assert set(on) == {"push", "pull_request", "workflow_dispatch"}


@allure.title("PR の pages-build の paths は、サイトが読むすべての定義書のディレクトリに当たる")
def test_build_paths_cover_every_interface_directory() -> None:
    """`pages-build.yml` の `pull_request` の `paths` のテストです。サイトのビルドが読む `plugins/*/interface` と `targets.json` の `root` の `interface` のどのファイルも、いずれかの `paths` に当たることを確認します。"""
    with given_step("pages-build.yml と、定義書の一覧の targets.json がある"):
        assert _BUILD.is_file()
    with when_step("サイトが読む定義書のディレクトリを集める"):
        roots = json.loads(
            (_REPO_ROOT / "tools/docs-site/targets.json").read_text(encoding="utf-8")
        )
        bases = {spec["root"] for spec in roots["plugins"].values() if "root" in spec}
        bases |= {
            f"plugins/{p.parent.parent.name}"
            for p in (_REPO_ROOT / "plugins").glob("*/interface/generated.json")
        }
        files = [f"{base}/interface/generated.json" for base in sorted(bases)]
        files += [f"{base}/interface/authored.yaml" for base in sorted(bases)]
        files += ["tools/docs-site/docs/conf.py", ".github/assets/pecot-icon-light.svg"]
    with then_step("どの定義書のファイルも paths のいずれかに当たる"):
        paths = _load(_BUILD)[True]["pull_request"]["paths"]
        assert "packages/pecot-actions/interface/generated.json" in files
        for file in files:
            assert any(_path_filter_matches(file, pattern) for pattern in paths), file


@allure.title("pages-build の PR の paths は、要件の材料に当たる")
def test_build_paths_cover_requirement_sources() -> None:
    """`pages-build.yml` の `pull_request` の `paths` のテストです。要件の材料のどれもが、いずれかの `paths` に当たることを確認します。材料は、すべての project の `.feature`・`project.json` と、スキルの `SKILL.md` です。`packages/pecot-actions/workflows/` のワークフローと、`interface-spec requirements` のコードも材料にします。"""
    with given_step(
        "pages-build.yml と、すべての project の .feature・project.json と、SKILL.md とワークフローがある"
    ):
        features = sorted(
            str(p.relative_to(_REPO_ROOT))
            for base in ("plugins", "libs", "packages", "tools")
            for p in (_REPO_ROOT / base).glob("**/features/*.feature")
            if "node_modules" not in p.parts
        )
        assert features
        projects = [".githooks/project.json"] + sorted(
            str(p.relative_to(_REPO_ROOT))
            for base in ("plugins", "libs", "packages", "tools")
            for p in (_REPO_ROOT / base).glob("*/project.json")
        )
    with when_step("要件の材料のファイルを集める"):
        skills = sorted(
            str(p.relative_to(_REPO_ROOT))
            for p in (_REPO_ROOT / "plugins").glob("*/skills/*/SKILL.md")
        )
        assert skills
        workflows = sorted(
            str(p.relative_to(_REPO_ROOT))
            for p in (_REPO_ROOT / "packages/pecot-actions/workflows").glob("*.yml")
        )
        assert workflows
        files = [
            *features,
            *projects,
            *skills,
            *workflows,
            "tools/docs-site/src/domain/requirements.ts",
            "tools/docs-site/src/infra/features.ts",
            "tools/docs-site/src/infra/subjects.ts",
        ]
    with then_step("どの材料のファイルも paths のいずれかに当たる"):
        paths = _load(_BUILD)[True]["pull_request"]["paths"]
        for file in files:
            assert any(_path_filter_matches(file, pattern) for pattern in paths), file


@allure.title("pages-build は、側を決める job の後に、ビルドの job を実行する")
def test_build_has_side_and_build_jobs() -> None:
    """`pages-build.yml` の job のテストです。`side` と `build` の 2 つがこの順に存在し、`build` が `side` の結果に応じて動くことを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("pages-build.yml の job を読む"):
        jobs = _load(_BUILD)["jobs"]
    with then_step("side と build の 2 つがこの順に並び、build は side の結果に応じて動く"):
        assert list(jobs) == ["side", "build"]
        assert jobs["build"]["needs"] == "side"
        assert jobs["build"]["if"] == "${{ needs.side.outputs.build == 'true' }}"


@allure.title("main 以外のブランチから手動で起動すると、最初の step で失敗する")
def test_dispatch_outside_main_fails_before_anything_else() -> None:
    """`pages-build.yml` の `side` の job の最初の step のテストです。`workflow_dispatch` かつ main 以外のブランチのときだけ動き、`exit 1` で終了することを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("side の job の最初の step を読む"):
        first = _steps(_BUILD, "side")[0]
    with then_step("main の外からの手動の起動を、最初の step で失敗させる"):
        assert first["if"] == (
            "${{ github.event_name == 'workflow_dispatch' && github.ref != 'refs/heads/main' }}"
        )
        assert "exit 1" in first["run"]


@allure.title("閉じた PR とフォークの PR では、サイトをビルドしない")
def test_side_builds_nothing_for_closed_and_fork_pull_requests() -> None:
    """`pages-build.yml` の `decide` の step のテストです。PR が閉じられたときとフォークからの PR のときに、`build=false` になることを確認します。あわせて、PR の情報が環境変数で渡され、sha が 40 桁の 16 進数であることを検証していることも確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("side を決める step の env と run を読む"):
        step = next(s for s in _steps(_BUILD, "side") if s.get("id") == "decide")
        env = step["env"]
    with then_step("閉じた PR と fork の PR では build せず、sha は 40 桁の 16 進数と検証する"):
        assert env["PR_HEAD_SHA"] == "${{ github.event.pull_request.head.sha }}"
        assert env["PR_ACTION"] == "${{ github.event.action }}"
        assert env["PR_HEAD_REPO"] == "${{ github.event.pull_request.head.repo.full_name }}"
        assert env["REPO"] == "${{ github.repository }}"
        # 手での起動の開発版は、起動した run のコミット（github.sha）で作る。
        assert env["PUSH_SHA"] == "${{ github.sha }}"
        assert env["INPUT_SIDE"] == "${{ inputs.side }}"
        pull_branch = step["run"].split('if [ "$EVENT_NAME" = "pull_request" ]; then', 1)[1]
        pull_branch = pull_branch.split("elif", 1)[0]
        assert (
            'if [ "$PR_ACTION" = "closed" ] || [ "$PR_HEAD_REPO" != "$REPO" ]; then\n    build=false\n'
        ) in pull_branch
        assert '[[ "$SHA" =~ ^[0-9a-f]{40}$ ]]' in step["run"]


@allure.title("リリース版は、全履歴を取得して材料を求める")
def test_release_resolves_sources_from_full_history() -> None:
    """リリース版の `side` の job のテストです。全履歴の checkout が行われ、`release_sources.py` が呼ばれ、`sha` と `sources` が job の出力に含まれることを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("side の job の checkout とリリースの材料を求める step を読む"):
        (checkout,) = _uses(_BUILD, "side", "actions/checkout")
    with then_step("全履歴を取得してリリースの材料を求め、sha と sources を出力する"):
        assert checkout["if"] == "steps.decide.outputs.side == 'release'"
        assert checkout["with"]["fetch-depth"] == 0
        resolve = _step(_BUILD, "side", "Resolve release sources")
        assert "release_sources.py --main origin/main" in resolve["run"]
        outputs = _job(_BUILD, "side")["outputs"]
        assert outputs["sha"] == "${{ steps.release.outputs.sha || steps.decide.outputs.sha }}"
        assert outputs["sources"] == "${{ steps.release.outputs.sources }}"


@allure.title("リリース版のビルドには、レポートの材料を渡す")
def test_release_passes_report_sources_to_release_build() -> None:
    """リリース版のレポートの材料のテストです。`release_sources.py --report release` の結果が、`build` の job を経て `--report-sources` の引数に渡されることを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("リリースの材料を求める step を読む"):
        resolve = _step(_BUILD, "side", "Resolve release sources")
    with then_step("レポートの材料を side から build へ渡し、リリース版のビルドの引数にする"):
        assert "release_sources.py --report release --main origin/main" in resolve["run"]
        assert "report_sources=$(printf '%s' \"$report\" | jq -c .sources)" in resolve["run"]
        outputs = _job(_BUILD, "side")["outputs"]
        assert outputs["report_sources"] == "${{ steps.release.outputs.report_sources }}"
        env = _job(_BUILD, "build")["env"]
        assert env["REPORT_SOURCES"] == "${{ needs.side.outputs.report_sources }}"
        release = _step(_BUILD, "build", "Build release side")
        assert '"$REPORT_SOURCES" > "$RUNNER_TEMP/report-sources.json"' in release["run"]
        assert '--report-sources "$RUNNER_TEMP/report-sources.json"' in release["run"]


@allure.title("ビルドの job は、テストを実行せずにサイトだけを作る")
def test_build_makes_the_site_without_running_tests() -> None:
    """`pages-build.yml` の `build` の job のテストです。step の並びが期待どおりで、実行する nx のコマンドが `docs-site:docs` だけであり、`run-pr-checks.sh` が呼ばれないことを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("build の job の step の名前を読む"):
        names = [s["name"] for s in _steps(_BUILD, "build")]
    with then_step("サイトを作る step だけが並び、テストは動かさない"):
        assert names == [
            "Checkout",
            "Start pulling dev container image",
            "Start dev container",
            "Build site",
            "Build release side",
            "Restore workspace owner",
            "Pack site",
            "Upload side",
        ]
        runs = "\n".join(s.get("run", "") for s in _all_steps(_BUILD))
        assert re.findall(r"nx run \S+", runs) == ["nx run docs-site:docs"]
        assert "run-pr-checks.sh" not in runs
        release = _step(_BUILD, "build", "Build release side")
        assert release["if"] == "env.SIDE == 'release'"
        assert "release_build.py" in release["run"]


@allure.title("サイトの側と PR 番号を、開発用のコンテナに渡す")
def test_build_passes_site_env_into_container() -> None:
    """`build` の job の環境変数のテストです。`PECOT_SITE_SIDE` と `PECOT_SITE_PR` が `side` の出力から設定され、`DEVCONTAINER_ENV` にこの 2 つが並ぶことを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("build の job の env を読む"):
        env = _job(_BUILD, "build")["env"]
    with then_step("サイトの側と PR 番号を、開発用のコンテナへ渡す"):
        assert env["PECOT_SITE_SIDE"] == "${{ needs.side.outputs.side }}"
        assert env["PECOT_SITE_PR"] == "${{ needs.side.outputs.pr }}"
        assert env["DEVCONTAINER_ENV"].split() == ["PECOT_SITE_SIDE", "PECOT_SITE_PR"]


@allure.title("pages-build の権限は、contents の読み取りだけに限る")
def test_build_permissions_are_contents_read_only() -> None:
    """`pages-build.yml` の権限のテストです。workflow に `contents: read` だけが指定され、job ごとの権限の指定が存在しないことを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("workflow と job の権限の指定を読む"):
        workflow = _load(_BUILD)
    with then_step("workflow は contents の読み取りだけを指定し、job ごとの権限の指定は無い"):
        assert workflow["permissions"] == {"contents": "read"}
        for name, job in workflow["jobs"].items():
            assert "permissions" not in job, name


@allure.title("pages-build は、側ごとに最新の run だけを残す")
def test_build_concurrency_keeps_only_the_latest_per_side() -> None:
    """`pages-build.yml` の `concurrency` のテストです。グループが側と PR 番号またはブランチで決まり、`cancel-in-progress` が `true` であることを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("concurrency の設定を読む"):
        concurrency = _load(_BUILD)["concurrency"]
    with then_step("側ごとに最新の 1 つだけを残す"):
        assert concurrency["group"] == (
            "pages-build-${{ github.event_name == 'pull_request' && 'pr' || inputs.side || 'dev' }}"
            "-${{ github.event.pull_request.number || github.ref }}"
        )
        assert concurrency["cancel-in-progress"] is True


@allure.title("ビルドの job は、1 つの側を artifact として 7 日間保存する")
def test_build_uploads_one_side_for_seven_days() -> None:
    """`pages-build.yml` の artifact のアップロードのテストです。`upload-artifact` が 1 つだけで、名前・パス・保存期間 7 日・上書きの許可・ファイルが存在しないときのエラーが期待どおりであることを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("artifact をアップロードする step を集める"):
        uploads = [
            s
            for s in _all_steps(_BUILD)
            if s.get("uses", "").startswith("actions/upload-artifact@")
        ]
    with then_step("1 つの側を 7 日間アップロードする"):
        assert len(uploads) == 1
        (upload,) = uploads
        assert upload["with"]["name"] == "${{ needs.side.outputs.artifact }}"
        assert upload["with"]["path"] == "${{ runner.temp }}/pages-side/"
        assert upload["with"]["retention-days"] == 7
        # PR 版は、同じ run をやり直しても上げられる。
        assert upload["with"]["overwrite"] is True
        assert upload["with"]["if-no-files-found"] == "error"


@allure.title("checkout の参照は、step の出力ではなく github のコンテキストから取得する")
def test_checkout_refs_come_from_github_not_step_outputs() -> None:
    """`pages-build.yml` の `actions/checkout` の `ref` のテストです。`build` は PR の head の sha か `github.sha`、`side` は `github.sha` であることを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("build と side の checkout を読む"):
        # step の出力の SHA を checkout すると、CodeQL の actions/cache-poisoning が手での起動で止める。
        # PR 版は、merge のコミットでなく PR の head で作る。
        (build,) = _uses(_BUILD, "build", "actions/checkout")
    with then_step("ref は step の出力でなく github のコンテキストから取得する"):
        assert build["with"]["ref"] == "${{ github.event.pull_request.head.sha || github.sha }}"
        (side,) = _uses(_BUILD, "side", "actions/checkout")
        assert side["with"]["ref"] == "${{ github.sha }}"


@allure.title("ワークスペースの所有者は、失敗した場合も含めて必ず元に戻す")
def test_build_restores_owner_always() -> None:
    """`Restore workspace owner` の step のテストです。条件が `always()` で、`dev-container.sh restore-owner` を実行することを確認します。"""
    with given_step("pages-build.yml がある"):
        assert _BUILD.is_file()
    with when_step("所有者を戻す step を読む"):
        step = _step(_BUILD, "build", "Restore workspace owner")
    with then_step("いつでも動き、restore-owner を実行する"):
        assert step["if"] == "always()"
        assert step["run"] == "tools/ci/bin/dev-container.sh restore-owner"


# ---------------------------------------------------------------- pages-deploy.yml


@allure.title("pages-deploy は、pages-build と test-report の run の完了で動く")
def test_deploy_triggers() -> None:
    """`pages-deploy.yml` の契機のテストです。`workflow_run` が 2 つの workflow の完了を待ち、`workflow_dispatch` も使え、それ以外の契機が存在しないことを確認します。"""
    with given_step("pages-deploy.yml がある"):
        assert _DEPLOY.is_file()
    with when_step("pages-deploy.yml の契機を読む"):
        on = _load(_DEPLOY)[True]
    with then_step("workflow_run と workflow_dispatch だけで動く形になる"):
        # ci の run を待つと、PR 版がテストの終わりまで出ない。レポートは test-report の run から受ける。
        assert on["workflow_run"] == {
            "workflows": ["pages-build", "test-report"],
            "types": ["completed"],
        }
        assert on["workflow_dispatch"] is None
        assert set(on) == {"workflow_run", "workflow_dispatch"}


@allure.title("pages-deploy の job は、最小の権限と決まった environment を持つ")
def test_deploy_jobs_permissions_and_environments() -> None:
    """`pages-deploy.yml` の job の並びと権限のテストです。verify・store・publish の 3 つが必要な権限だけを持ち、`store` だけが environment `pages-store` を使うことを確認します。"""
    with given_step("pages-deploy.yml がある"):
        assert _DEPLOY.is_file()
    with when_step("pages-deploy.yml の job を読む"):
        workflow = _load(_DEPLOY)
    with then_step("job ごとの権限と environment が決まった形になる"):
        assert workflow["permissions"] == {}
        jobs = workflow["jobs"]
        assert list(jobs) == ["verify", "store", "publish"]
        assert jobs["verify"]["permissions"] == {
            "contents": "read",
            "actions": "read",
            "pull-requests": "read",
        }
        assert "environment" not in jobs["verify"]
        assert jobs["store"]["permissions"] == {"contents": "read"}
        assert jobs["store"]["environment"] == "pages-store"


@allure.title("pages-publish の job は、呼び出す job が渡した範囲の、最小の権限を持つ")
def test_publish_jobs_permissions_and_environments() -> None:
    """`pages-publish.yml` の job の並びと権限のテストです。upload と deploy が必要な権限だけを持ち、`pages-deploy.yml` の `publish` の権限がそれを満たすことを確認します。`deploy` だけが environment `github-pages` を使います。"""
    with given_step("pages-deploy.yml と pages-publish.yml がある"):
        assert _DEPLOY.is_file()
        assert _PUBLISH.is_file()
    with when_step("pages-publish.yml の job と、呼び出す job を読む"):
        workflow = _load(_PUBLISH)
        caller = _job(_DEPLOY, "publish")
    with then_step("呼び出しだけで動き、権限と environment が決まった形になる"):
        assert set(workflow[True]) == {"workflow_call"}
        assert workflow["permissions"] == {}
        jobs = workflow["jobs"]
        assert list(jobs) == ["upload", "deploy"]
        # configure-pages は enablement が偽なら GET /repos/{owner}/{repo}/pages だけを呼ぶ。
        assert jobs["upload"]["permissions"] == {"contents": "read", "pages": "read"}
        assert "environment" not in jobs["upload"]
        assert jobs["deploy"]["permissions"] == {
            "contents": "read",
            "pages": "write",
            "id-token": "write",
            "statuses": "write",
        }
        assert jobs["deploy"]["environment"]["name"] == "github-pages"
        # 呼ばれる側は、呼び出す job の権限を超えられない。
        assert caller["uses"] == "./.github/workflows/pages-publish.yml"
        assert caller["permissions"] == jobs["deploy"]["permissions"]
        assert "secrets" not in caller


@allure.title("サイトに関する workflow は、actions の書き込み権限を持たない")
def test_no_workflow_has_actions_write() -> None:
    """`pages-build.yml`・`pages-deploy.yml`・`pages-publish.yml`・`ci.yml` のテストです。いずれも `actions: write` を含まないことを確認します。"""
    with given_step("pages-build.yml・pages-deploy.yml・pages-publish.yml・ci.yml がある"):
        for path in (_BUILD, _DEPLOY, _PUBLISH, _CI):
            assert path.is_file()
    with when_step("4 つの workflow の本文を読む"):
        texts = {
            path.name: path.read_text(encoding="utf-8") for path in (_BUILD, _DEPLOY, _PUBLISH, _CI)
        }
    with then_step("どの workflow も actions の書き込み権限を含まない"):
        for name, text in texts.items():
            assert not re.search(r"actions:\s*write", text), name


@allure.title(
    "保管は待っている run を残して順番に実行し、公開は待っている run を新しい run に置き換える"
)
def test_store_keeps_waiting_runs_and_publish_replaces_them() -> None:
    """`pages-deploy.yml` の `concurrency` のテストです。`store` は `queue: max` の `pages-store` のグループを使うことを確認します。`publish` は `queue` を指定しない `pages` のグループを使い、どちらも実行中の run を取り消しません。呼び出される `pages-publish.yml` は `concurrency` を持ちません。"""
    with given_step("pages-deploy.yml と pages-publish.yml がある"):
        assert _DEPLOY.is_file()
        assert _PUBLISH.is_file()
    with when_step("store と publish の concurrency を読む"):
        store = _job(_DEPLOY, "store")["concurrency"]
        publish = _job(_DEPLOY, "publish")["concurrency"]
        called = _load(_PUBLISH)
    with then_step("保管と公開が別のグループになり、公開だけが既定の queue を使う"):
        # 保管する中身は run ごとに違う。既定の queue: single では、待っている保管が取り消されて中身が欠ける。
        assert store == {"group": "pages-store", "cancel-in-progress": False, "queue": "max"}
        # 公開は始まった時点の pages-store の最新を出すので、待っている公開は最新の 1 つだけでよい。
        assert publish == {"group": "pages", "cancel-in-progress": False}
        # 呼び出す側と同じ group を呼ばれる側にも置くと、互いに待って止まる。
        assert "concurrency" not in called
        assert all("concurrency" not in job for job in called["jobs"].values())


@allure.title("pages-deploy の job は、前の job の結果に応じた条件で動く")
def test_deploy_job_conditions() -> None:
    """`pages-deploy.yml` の job の `needs` と `if` のテストです。手動の起動では `verify` と `store` を飛ばして `publish` だけが動き、それ以外では `store` が公開すると決めたときだけ `publish` が動くことを確認します。"""
    with given_step("pages-deploy.yml がある"):
        assert _DEPLOY.is_file()
    with when_step("verify・store・publish の job を読む"):
        verify = _job(_DEPLOY, "verify")
        store = _job(_DEPLOY, "store")
        publish = _job(_DEPLOY, "publish")
    with then_step("手動の起動では publish だけが動き、ほかでは store の出力で動く"):
        assert verify["if"] == "${{ github.event_name == 'workflow_run' }}"
        # 既定の success() なので、verify が飛ぶと store も飛ぶ。
        assert store["needs"] == "verify"
        assert "if" not in store
        assert store["outputs"] == {"publish": "${{ steps.decide.outputs.publish }}"}
        assert publish["needs"] == "store"
        # 手での起動では verify と store が飛ぶので、既定の success() に任せない。
        assert publish["if"] == (
            "${{ !cancelled() && (github.event_name == 'workflow_dispatch'"
            " || needs.store.outputs.publish == 'true') }}"
        )


@allure.title("保管の job は、保管してから公開するかを決め、Pages の artifact を上げない")
def test_store_stores_and_decides_to_publish() -> None:
    """`store` の job の step の並びのテストです。保管の後に `Decide publish` で終わり、受けた側が無いときだけ `Download verified side` を飛ばすことを確認します。"""
    with given_step("pages-deploy.yml がある"):
        assert _DEPLOY.is_file()
    with when_step("store の job の step を読む"):
        steps = _steps(_DEPLOY, "store")
    with then_step("step の並びと条件が決まった形になる"):
        assert [s["name"] for s in steps] == [
            "Checkout",
            "Download verified side",
            "Generate GitHub App token",
            "Store side",
            "Decide publish",
        ]
        assert {s["name"]: s["if"] for s in steps if "if" in s} == {
            "Download verified side": "env.SIDE != ''"
        }


@allure.title("store のやり直しか保管の変更のとき、公開する")
def test_store_decides_to_publish_for_rerun_or_change() -> None:
    """`Decide publish` の step のテストです。`run_attempt` が 2 以上のやり直しか、`changed` が真の場合に、`publish` を真にすることを確認します。"""
    with given_step("pages-deploy.yml がある"):
        assert _DEPLOY.is_file()
    with when_step("公開するかを決める step を読む"):
        step = _step(_DEPLOY, "store", "Decide publish")
    with then_step("2 つの場合に、publish を真にする"):
        assert step["env"] == {
            "RUN_ATTEMPT": "${{ github.run_attempt }}",
            "CHANGED": "${{ steps.publish.outputs.changed }}",
        }
        run = step["run"]
        # push の後で落ちた store をやり直すと、store.py は push 済みの中身に changed=false を返す。
        assert 'if [ "$RUN_ATTEMPT" != "1" ] || [ "$CHANGED" = "true" ]; then' in run
        assert 'echo "publish=$publish" >> "$GITHUB_OUTPUT"' in run


@allure.title("プレビューのステータスは、公開の確かめの後に、公開したすべての PR 版を渡して付ける")
def test_preview_statuses_run_after_the_deploy_with_all_published_previews() -> None:
    """`Set preview statuses` の step のテストです。`deploy` の job の最後の step として、確かめに通ったときだけ動き、`upload` が公開する中身から読んだすべての PR 版を `previews.py` に渡すことを確認します。"""
    with given_step("pages-publish.yml がある"):
        assert _PUBLISH.is_file()
    with when_step("PR 版の一覧を読む step と、ステータスを付ける step を読む"):
        read = _step(_PUBLISH, "upload", "Read previews")
        outputs = _job(_PUBLISH, "upload")["outputs"]
        step = _steps(_PUBLISH, "deploy")[-1]
    with then_step("公開する中身の記録から一覧を作り、公開の後に渡す"):
        # 待っている間に取り消された公開の run の PR にも付けるため、この run の PR だけに限らない。
        assert "'(.pr // {}) | map_values(.sha)' pages-site/.pecot-store.json" in read["run"]
        assert outputs["previews"] == "${{ steps.previews.outputs.previews }}"
        assert step["name"] == "Set preview statuses"
        # 確かめが落ちれば、既定の success() で飛ぶ。
        assert "if" not in step
        assert step["env"] == {
            "GH_TOKEN": "${{ github.token }}",
            "REPO": "${{ github.repository }}",
            "PREVIEWS": "${{ needs.upload.outputs.previews }}",
        }
        assert step["run"] == (
            'python3 tools/ci/src/pages_site/previews.py --repo "$REPO" --previews "$PREVIEWS"'
        )


@allure.title("pages / preview のステータスは、pages-publish だけが書き込む")
def test_pages_preview_context_is_written_only_by_pages_publish() -> None:
    """ステータスの context `pages / preview` のテストです。書き込む `previews.py` を呼ぶ workflow が `pages-publish.yml` だけであることを確認します。ほかの workflow はこの文字列を含まず、main の必須チェックの名前とも重なりません。"""
    with given_step("workflow のディレクトリと main の ruleset がある"):
        assert _WORKFLOWS.is_dir()
        assert (_RULESETS / "main.json").is_file()
    with when_step("pages / preview を書く workflow を集める"):
        texts = {p.name: p.read_text(encoding="utf-8") for p in _WORKFLOWS.glob("*.y*ml")}
        callers = [name for name, text in texts.items() if "previews.py" in text]
        direct = [name for name, text in texts.items() if previews.CONTEXT in text]
    with then_step("pages-publish.yml だけが書き、必須のチェックの名前とは重ならない"):
        assert previews.CONTEXT == "pages / preview"
        assert callers == ["pages-publish.yml"]
        assert direct == []
        # 必須チェックの名前と重ねない。
        contexts = {
            check["context"]
            for rule in _ruleset("main")["rules"]
            if rule["type"] == "required_status_checks"
            for check in rule["parameters"]["required_status_checks"]
        }
        assert "ci-result" in contexts
        assert previews.CONTEXT not in contexts


@allure.title("検証の job は、main を checkout して run を読み、artifact をツリーの外に置く")
def test_verify_reads_the_run_from_main_and_keeps_artifact_outside_the_tree() -> None:
    """`verify` の job のテストです。checkout が main の全履歴で認証情報を残さず、`RUN_ID` が `workflow_run` の id から設定され、出力先が `RUNNER_TEMP` の下であることを確認します。"""
    with given_step("pages-deploy.yml がある"):
        assert _DEPLOY.is_file()
    with when_step("verify の job の checkout を読む"):
        (checkout,) = _uses(_DEPLOY, "verify", "actions/checkout")
    with then_step("main から読み、artifact を作業ツリーの外に置く"):
        assert checkout["with"] == {
            "ref": "main",
            "fetch-depth": 0,
            "filter": "blob:none",
            "persist-credentials": False,
        }
        step = _step(_DEPLOY, "verify", "Verify run")
        assert step["env"]["RUN_ID"] == "${{ github.event.workflow_run.id }}"
        assert "verify.py" in step["run"]
        assert '--out "$RUNNER_TEMP/pages-verified"' in step["run"]


@allure.title("保管の job は、environment の GitHub App のトークンだけで書き込む")
def test_store_writes_with_the_pages_store_app_from_environment_only() -> None:
    """`store` の job のテストです。トークンを pages-store の App の鍵から作り、秘密鍵の参照が 1 か所だけで、トークンを remote の URL に入れず、マスクすることを確認します。"""
    with given_step("pages-deploy.yml がある"):
        assert _DEPLOY.is_file()
    with when_step("store の job のトークンを作る step を読む"):
        (token,) = _uses(_DEPLOY, "store", "actions/create-github-app-token")
    with then_step("pages-store の App のトークンを environment からだけ使う"):
        assert token["with"] == {
            "client-id": "${{ vars.PECOT_PAGES_STORE_APP_CLIENT_ID }}",
            "private-key": "${{ secrets.PECOT_PAGES_STORE_APP_PRIVATE_KEY }}",
            "permission-contents": "write",
        }
        text = _DEPLOY.read_text(encoding="utf-8")
        assert text.count("PECOT_PAGES_STORE_APP_PRIVATE_KEY") == 1
        store = _step(_DEPLOY, "store", "Store side")
        assert store["env"] == {"GH_TOKEN": "${{ steps.app-token.outputs.token }}"}
        # トークンを remote の URL に入れない。
        assert '--remote-url "https://github.com/$REPO.git"' in store["run"]
        assert "::add-mask::" in store["run"]


@allure.title("pages-deploy が待つ workflow の名前は、ビルドとレポートの workflow の名前と一致する")
def test_deploy_workflow_run_names_match_the_build_and_report_workflows() -> None:
    """`workflow_run` に指定した名前のテストです。`pages-build.yml` と `test-report.yml` の `name` と過不足なく一致することを確認します。"""
    with given_step("pages-build.yml・test-report.yml・pages-deploy.yml がある"):
        assert _BUILD.is_file()
        assert _REPORT.is_file()
        assert _DEPLOY.is_file()
    with when_step("build と report の workflow の名前を集める"):
        names = {_load(path)["name"] for path in (_BUILD, _REPORT)}
    with then_step("deploy の workflow_run の名前と一致する"):
        assert set(_load(_DEPLOY)[True]["workflow_run"]["workflows"]) == names


@allure.title("検証した種類と側を、保管の job に渡す")
def test_verify_outputs_the_kind_to_store() -> None:
    """`verify` の job の出力のテストです。`kind` が出力に含まれ、`store` の環境変数 `KIND` と `SIDE` に `verify` の出力が設定されることを確認します。"""
    with given_step("pages-deploy.yml がある"):
        assert _DEPLOY.is_file()
    with when_step("verify の job の出力を読む"):
        outputs = _job(_DEPLOY, "verify")["outputs"]
    with then_step("保管する種類を store へ渡す"):
        assert outputs["kind"] == "${{ steps.verify.outputs.kind }}"
        env = _job(_DEPLOY, "store")["env"]
        assert env["KIND"] == "${{ needs.verify.outputs.kind }}"
        assert env["SIDE"] == "${{ needs.verify.outputs.side }}"


def _store_branches() -> tuple[str, str, str]:
    """Store side の run を、側を受けたときのレポート・定義書の分岐と、受けないときの分岐に分ける。"""
    run = _step(_DEPLOY, "store", "Store side")["run"]
    accepted, rest = run.split('if [ -n "$SIDE" ]; then', 1)[1].split("\nelse\n", 1)
    report, site = accepted.split('if [ "$KIND" = "report" ]; then', 1)[1].split("\n  else\n", 1)
    return report, site, rest


@allure.title("保管の job は、種類に応じて渡す tar と材料のファイルを切り替える")
def test_store_passes_the_report_tar_and_sources_for_a_report() -> None:
    """`Store side` の step のテストです。レポートの場合は `report.tar` と `report-sources.json` を、定義書の場合は `site.tar` などを渡すことを確認します。側が決まらないときは `--side none` になります。"""
    with given_step("pages-deploy.yml がある"):
        assert _DEPLOY.is_file()
    with when_step("保管する step の run を読む"):
        run = _step(_DEPLOY, "store", "Store side")["run"]
    with then_step("レポート・定義書・それ以外で、渡す引数が分かれる"):
        assert '--side "$SIDE" --kind "$KIND" --sha "$HEAD_SHA"' in run
        report, site, rest = _store_branches()
        assert '--tar "$verified/report.tar"' in report
        assert (
            '[ ! -f "$verified/report-sources.json" ] || args+=(--sources "$verified/report-sources.json")'
            in report
        )
        for word in ("site.tar", "release-sources.json", "--pr"):
            assert word not in report, word
        assert '--tar "$verified/site.tar"' in site
        assert '[ -z "$PR" ] || args+=(--pr "$PR")' in site
        assert (
            '[ ! -f "$verified/release-sources.json" ] || args+=(--sources "$verified/release-sources.json")'
            in site
        )
        for word in ("report.tar", "report-sources.json"):
            assert word not in site, word
        assert "args+=(--side none)" in rest
        assert "--kind" not in rest


@allure.title("上げる中身に、pages-store のコミットと run の番号の目印を書く")
def test_upload_writes_version_marker() -> None:
    """`upload` の `Write version marker` の step のテストです。上げる `pages-site` の根に `served.py` が読む名前の目印を書き、同じ値を job の出力 `version` にすることを確認します。"""
    with given_step("pages-publish.yml がある"):
        assert _PUBLISH.is_file()
    with when_step("目印を書く step と upload の出力を読む"):
        step = _step(_PUBLISH, "upload", "Write version marker")
        outputs = _job(_PUBLISH, "upload")["outputs"]
    with then_step("目印の中身と置き場所と出力が決まった形になる"):
        assert step["id"] == "marker"
        run = step["run"]
        assert (
            'version="$(git -C pages-site rev-parse HEAD) ${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"'
            in run
        )
        assert f"pages-site/{served.MARKER}" in run
        assert 'echo "version=$version" >> "$GITHUB_OUTPUT"' in run
        assert outputs["version"] == "${{ steps.marker.outputs.version }}"


@allure.title("公開の job は、目印を読み戻し、出なければ待って 1 回だけ deploy し直す")
def test_deploy_checks_served_and_redeploys_once() -> None:
    """`deploy` の job の step のテストです。最初の deploy の失敗で job を止めずに目印を確かめ、出なかったときだけ 60 秒待って deploy し直し、もう一度の確かめで出なければ失敗することを確認します。"""
    with given_step("pages-publish.yml がある"):
        assert _PUBLISH.is_file()
    with when_step("deploy の job の step を読む"):
        job = _job(_PUBLISH, "deploy")
        steps = _steps(_PUBLISH, "deploy")
        by_name = {s["name"]: s for s in steps}
    with then_step("step が決まった順に並ぶ"):
        assert [s["name"] for s in steps] == [
            "Checkout",
            "Deploy to GitHub Pages",
            "Check served",
            "Wait before redeploy",
            "Redeploy to GitHub Pages",
            "Check redeployed",
            "Set up gh",
            "Set preview statuses",
        ]
    with then_step("served.py だけを取る checkout になる"):
        assert by_name["Checkout"]["with"] == {
            "ref": "main",
            "sparse-checkout": "tools/ci/src/gh\ntools/ci/src/pages_site\n",
            "persist-credentials": False,
        }
    with then_step("最初の deploy だけが失敗で止めない"):
        first = by_name["Deploy to GitHub Pages"]
        again = by_name["Redeploy to GitHub Pages"]
        assert first["continue-on-error"] is True
        assert [s["name"] for s in steps if s.get("continue-on-error")] == [
            "Deploy to GitHub Pages"
        ]
        assert first["uses"] == again["uses"]
        assert first["with"] == again["with"] == {"timeout": 300000}
    with then_step("確かめと deploy し直しの条件が決まった形になる"):
        assert by_name["Check served"]["if"] == "steps.deployment.outcome == 'success'"
        assert by_name["Wait before redeploy"]["if"] == "steps.served.outputs.served != 'true'"
        assert by_name["Wait before redeploy"]["run"] == "sleep 60"
        assert again["id"] == "redeploy"
        assert again["if"] == "steps.served.outputs.served != 'true'"
        assert by_name["Check redeployed"]["if"] == "steps.redeploy.outcome == 'success'"
    with then_step("2 つの確かめは、その deploy の page_url と upload の目印で served.py を呼ぶ"):
        for name, step_id in (("Check served", "deployment"), ("Check redeployed", "redeploy")):
            check = by_name[name]
            assert check["env"] == {
                "PAGE_URL": f"${{{{ steps.{step_id}.outputs.page_url }}}}",
                "VERSION": "${{ needs.upload.outputs.version }}",
            }
            assert check["run"].startswith(
                'python3 tools/ci/src/pages_site/served.py --page-url "$PAGE_URL" --expect "$VERSION"'
            )
        assert "--require" not in by_name["Check served"]["run"]
        assert by_name["Check redeployed"]["run"].endswith(" --require")
    with then_step("environment の URL と job の時間の上限が決まった値になる"):
        assert job["environment"]["url"] == (
            "${{ steps.redeploy.outputs.page_url || steps.deployment.outputs.page_url }}"
        )
        assert job["timeout-minutes"] == 25


@allure.title("公開は、始まってから pages-store の最新を checkout して Pages に出す")
def test_publish_takes_the_latest_pages_store() -> None:
    """`pages-publish.yml` の公開のテストです。`upload` の job が最初に `pages-store` を checkout して上げ、`upload` と `deploy` が Pages の 3 つの action を順に使うことを確認します。"""
    with given_step("pages-publish.yml がある"):
        assert _PUBLISH.is_file()
    with when_step("upload の step を読む"):
        steps = _steps(_PUBLISH, "upload")
        upload = _step(_PUBLISH, "upload", "Upload artifact")
    with then_step("ブランチの先頭を取り、pages-store を公開する step の並びになる"):
        assert [s["name"] for s in steps] == [
            "Checkout pages-store",
            "Write version marker",
            "Read previews",
            "Setup Pages",
            "Upload artifact",
        ]
        assert steps[0]["with"] == {
            "ref": "pages-store",
            "path": "pages-site",
            "persist-credentials": False,
        }
        assert upload["with"] == {"path": "pages-site"}
        assert _job(_PUBLISH, "deploy")["needs"] == "upload"
        used = [s.get("uses", "").split("@")[0] for s in _all_steps(_PUBLISH)]
        pages = [u for u in used if u in _PAGES_ACTIONS]
        # deploy-pages は、公開されなかったときに deploy し直すので 2 回ある。
        assert pages == [*_PAGES_ACTIONS, "actions/deploy-pages"]


@allure.title("Pages の artifact は、deploy より前の job でアップロードする")
def test_pages_artifact_is_uploaded_in_an_earlier_job_than_deploy() -> None:
    """`pages-publish.yml` のテストです。`upload-pages-artifact` と `deploy-pages` を同じ job で使う job が存在しないことを確認します。"""
    with given_step("pages-publish.yml がある"):
        assert _PUBLISH.is_file()
    with when_step("job ごとに使う action を集める"):
        jobs = _load(_PUBLISH)["jobs"]
        used = {
            name: {s.get("uses", "").split("@")[0] for s in job["steps"]}
            for name, job in jobs.items()
        }
    with then_step("Pages の artifact のアップロードと deploy を、同じ job では使わない"):
        # 上げた直後の artifact は deploy-pages の照会に出ないことがある（actions/deploy-pages#451）。
        for name, uses in used.items():
            assert not {"actions/upload-pages-artifact", "actions/deploy-pages"} <= uses, name


@allure.title("Pages の action は、定めた版に固定する")
def test_pages_actions_are_pinned_to_the_contract_versions() -> None:
    """`pages-publish.yml` の 3 つの Pages の action のテストです。同じ action はどれも同じ SHA で、その後ろのコメントに定めた版が書かれていることを確認します。"""
    with given_step("pages-publish.yml がある"):
        assert _PUBLISH.is_file()
    with when_step("pages-publish.yml の行を読む"):
        # 版は SHA の後ろのコメントにだけある。YAML の読み込みではコメントが消えるので、行で見る。
        lines = _PUBLISH.read_text(encoding="utf-8").splitlines()
    with then_step("Pages の action が決めた版で固定されている"):
        for action, version in _PAGES_ACTIONS.items():
            found = [line.strip() for line in lines if f"uses: {action}@" in line]
            assert found, action
            assert len(set(found)) == 1, found
            assert found[0].endswith(f" # {version}"), found[0]


@allure.title("actionlint は、pages-deploy の `queue` を publish-npm と同じ設定で除外する")
def test_actionlint_ignores_queue_for_pages_deploy() -> None:
    """`.github/actionlint.yaml` のテストです。`pages-deploy.yml` の除外の設定が、`publish-npm.yml` と同じであることを確認します。"""
    with given_step("actionlint の設定がある"):
        assert _ACTIONLINT.is_file()
    with when_step("actionlint の設定を読む"):
        paths = _load(_ACTIONLINT)["paths"]
    with then_step("pages-deploy.yml の除外が publish-npm.yml と同じになる"):
        assert (
            paths[".github/workflows/pages-deploy.yml"]
            == paths[".github/workflows/publish-npm.yml"]
        )


# ---------------------------------------------------------------- ci.yml


@allure.title("ci.yml は、サイトをビルドしない")
def test_ci_does_not_build_the_site() -> None:
    """`ci.yml` のテストです。`pages-preview` の job が存在せず、`docs-site:docs` を実行しないことを確認します。"""
    with given_step("ci.yml がある"):
        assert _CI.is_file()
    with when_step("ci.yml の job と本文を読む"):
        jobs = _load(_CI)["jobs"]
        text = _CI.read_text(encoding="utf-8")
    with then_step("サイトを作る job は無く、docs-site:docs も実行しない"):
        assert "pages-preview" not in jobs
        assert "docs-site:docs" not in text


# ---------------------------------------------------------------- 共通


@allure.title("すべての checkout は、認証情報を残さない")
def test_checkouts_do_not_persist_credentials() -> None:
    """`pages-build.yml`・`pages-deploy.yml`・`pages-publish.yml`・`ci.yml` の `actions/checkout` のテストです。すべてで `persist-credentials` が `false` であることを確認します。"""
    with given_step("pages-build.yml・pages-deploy.yml・pages-publish.yml・ci.yml がある"):
        for path in (_BUILD, _DEPLOY, _PUBLISH, _CI):
            assert path.is_file()
    with when_step("4 つの workflow の checkout の step を集める"):
        checkouts = [
            (path.name, step)
            for path in (_BUILD, _DEPLOY, _PUBLISH, _CI)
            for step in _all_steps(path)
            if step.get("uses", "").startswith("actions/checkout@")
        ]
    with then_step("どの checkout も認証情報を残さない"):
        for name, step in checkouts:
            assert step["with"]["persist-credentials"] is False, name


@allure.title("すべての action は、40 桁の SHA で固定する")
def test_actions_are_pinned_by_sha() -> None:
    """`pages-build.yml`・`pages-deploy.yml`・`pages-publish.yml`・`ci.yml` の `uses` のテストです。すべての参照が `owner/repo@<40 桁の 16 進数>` か `owner/repo/<パス>@<40 桁の 16 進数>` の形であることを確認します。"""
    with given_step("pages-build.yml・pages-deploy.yml・pages-publish.yml・ci.yml がある"):
        for path in (_BUILD, _DEPLOY, _PUBLISH, _CI):
            assert path.is_file()
    with when_step("4 つの workflow の uses の参照を集める"):
        references = [
            step["uses"]
            for path in (_BUILD, _DEPLOY, _PUBLISH, _CI)
            for step in _all_steps(path)
            if "uses" in step
        ]
    with then_step(
        "どの参照も owner/repo か owner/repo/<パス> に、@ と 40 桁の 16 進数が続く形になる"
    ):
        for reference in references:
            assert re.fullmatch(r"[\w.-]+/[\w.-]+(/[\w.-]+)*@[0-9a-f]{40}", reference), reference


@allure.title("run の中に、式と日本語を書かない")
def test_run_has_no_expressions_and_no_japanese() -> None:
    """`pages-build.yml`・`pages-deploy.yml`・`pages-publish.yml`・`ci.yml` の `run` のテストです。すべての step で `${{` が含まれず、ASCII 以外の文字も含まれないことを確認します。"""
    with given_step("pages-build.yml・pages-deploy.yml・pages-publish.yml・ci.yml がある"):
        for path in (_BUILD, _DEPLOY, _PUBLISH, _CI):
            assert path.is_file()
    with when_step("4 つの workflow の run の step を集める"):
        steps = [step for path in (_BUILD, _DEPLOY, _PUBLISH, _CI) for step in _all_steps(path)]
    with then_step("どの run も式を含まず、ASCII 以外の文字も含まない"):
        for step in steps:
            run = step.get("run", "")
            assert "${{" not in run, step["name"]
            assert not re.search(r"[^\x00-\x7f]", run), step["name"]


# ---------------------------------------------------------------- ruleset


def _ruleset(name: str) -> dict[str, Any]:
    return json.loads((_RULESETS / f"{name}.json").read_text(encoding="utf-8"))


@allure.title("pages-store の ruleset は、専用の GitHub App だけに書き込みを許す")
def test_pages_store_ruleset_lets_only_the_pages_store_app_write() -> None:
    """`pages-store.json` のテストです。対象が `pages-store` ブランチで、迂回できるのは Integration 1 件だけであり、リリース用の App と別であることを確認します。"""
    with given_step("pages-store の ruleset がある"):
        assert (_RULESETS / "pages-store.json").is_file()
    with when_step("pages-store の ruleset を読む"):
        data = _ruleset("pages-store")
    with then_step("pages-store の App だけが書き込める"):
        assert data["target"] == "branch"
        assert data["conditions"]["ref_name"]["include"] == ["refs/heads/pages-store"]
        (actor,) = data["bypass_actors"]
        assert actor["actor_type"] == "Integration"
        assert actor["bypass_mode"] == "always"
        # リリースの App（pecot-release）とは別の App にする。main とタグに書ける鍵を store の job に渡さない。
        release_app_ids = {a["actor_id"] for a in _ruleset("release-tags")["bypass_actors"]}
        assert isinstance(actor["actor_id"], int) and actor["actor_id"] not in release_app_ids
        assert {r["type"] for r in data["rules"]} == {"creation", "update", "deletion"}


@allure.title("リリースのタグの ruleset は、リリース用の GitHub App だけに書き込みを許す")
def test_release_tags_ruleset_lets_only_the_release_app_write() -> None:
    """`release-tags.json` のテストです。対象が `refs/tags/*-v*` のタグで、迂回できる対象が main の ruleset と同じであることを確認します。"""
    with given_step("release-tags と main の ruleset がある"):
        assert (_RULESETS / "release-tags.json").is_file()
        assert (_RULESETS / "main.json").is_file()
    with when_step("release-tags と main の ruleset を読む"):
        data = _ruleset("release-tags")
        main = _ruleset("main")
    with then_step("release の App だけが書き込める"):
        assert data["target"] == "tag"
        assert data["conditions"]["ref_name"]["include"] == ["refs/tags/*-v*"]
        assert data["bypass_actors"] == main["bypass_actors"]
        assert {r["type"] for r in data["rules"]} == {"creation", "update", "deletion"}
