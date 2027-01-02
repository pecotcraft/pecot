"""sync-runtime-overrides.mjs のテスト (#1077)。"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output, run_attached  # noqa: E402

pytestmark = [allure.feature("CI-COMMAND-DEPENDABOT_PLANS"), pytest.mark.component_integration]

# parents[3] が、リポルート。
_REPO_ROOT = Path(__file__).resolve().parents[3]
_SCRIPT = "tools/ci/bin/sync-runtime-overrides.mjs"
_RUNTIME = "plugins/pecot-visual/assets/slidev/runtime/package.json"


def _workspace(dompurify: str, image_size: str = "^2.0.3") -> str:
    return f"""packages:
  - plugins/pecot-visual

overrides:
  puppeteer: npm:puppeteer-core@25.16.0
  zod: 4.6.7
  # GHSA の修正版。
  image-size: {image_size}
  # runtime/package.json と同値。
  dompurify: {dompurify}
  minimatch@>=11.0.6 <11.0.10: ^11.0.10
  skills>tar: ^8.0.2
# build の設定。
allowBuilds:
  esbuild: false
"""


def _lock(dompurify: str, image_size: str = "^2.0.3", *, with_dompurify: bool = True) -> str:
    entry = f"  dompurify: {dompurify}\n" if with_dompurify else ""
    return f"""---
lockfileVersion: '9.0'

importers:

  .:
    configDependencies: {{}}

packages:

  'dompurify@3.4.17':
    resolution: x

---
lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

overrides:
  puppeteer: npm:puppeteer-core@25.16.0
  zod: 4.6.7
  image-size: {image_size}
{entry}  minimatch@>=11.0.6 <11.0.10: ^11.0.10
  skills>tar: ^8.0.2

importers:

  .:
    dependencies: {{}}

packages:

  dompurify@3.4.17:
    resolution: x

snapshots:

  monaco-editor@0.57.0:
    dependencies:
      dompurify: 3.4.17
"""


def _runtime(
    dompurify: str, image_size: str = "^2.0.3", puppeteer: str = "npm:puppeteer-core@25.16.0"
) -> str:
    manifest = {
        "name": "@pecot/slidev-runtime",
        "//override-reason": "overrides は root の pnpm-workspace.yaml の写し。",
        "overrides": {"dompurify": dompurify, "puppeteer": puppeteer, "image-size": image_size},
    }
    return json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    (tmp_path / "tools/ci/bin").mkdir(parents=True)
    shutil.copy(_REPO_ROOT / _SCRIPT, tmp_path / _SCRIPT)
    (tmp_path / _RUNTIME).parent.mkdir(parents=True)
    return tmp_path


def _setup(repo: Path, workspace: str, lock: str, runtime: str) -> dict[str, Path]:
    paths = {
        "workspace": repo / "pnpm-workspace.yaml",
        "lock": repo / "pnpm-lock.yaml",
        "runtime": repo / _RUNTIME,
    }
    paths["workspace"].write_text(workspace, encoding="utf-8")
    paths["lock"].write_text(lock, encoding="utf-8")
    paths["runtime"].write_text(runtime, encoding="utf-8")
    return paths


def _run(repo: Path) -> subprocess.CompletedProcess[str]:
    return run_attached(["node", _SCRIPT], cwd=repo, capture_output=True, text=True, check=False)


@allure.title(
    "runtime の override の版が新しいと、workspace と lock の overrides の行だけを同じ値に更新する"
)
def test_newer_runtime_value_updates_only_the_override_lines(repo: Path) -> None:
    """`pnpm-workspace.yaml` の `dompurify` の override が runtime の `package.json` より古い場合のテストです。workspace と lock の `overrides:` の行だけが runtime の値になり、ほかの行が変わらないことを確認します。"""
    with given_step("dompurify の版が runtime より古い workspace と lock がある"):
        paths = _setup(repo, _workspace("^3.4.17"), _lock("^3.4.17"), _runtime("^3.5.1"))
    with when_step("sync-runtime-overrides.mjs を実行する"):
        result = _run(repo)
    with then_step("workspace と lock の overrides の行だけが runtime の値に更新される"):
        assert result.returncode == 0, result.stderr
        assert read_output(paths["workspace"]) == _workspace("^3.5.1")
        assert read_output(paths["lock"]) == _lock("^3.4.17").replace(
            "  dompurify: ^3.4.17\n", "  dompurify: ^3.5.1\n"
        )
        assert read_output(paths["runtime"]) == _runtime("^3.5.1")
        assert result.stderr == (
            "updated: dompurify override in pnpm-workspace.yaml and pnpm-lock.yaml: ^3.4.17 -> ^3.5.1\n"
        )


@allure.title("版を数として比べ、^{newer} を ^{older} より新しいと判定する")
@pytest.mark.parametrize(("newer", "older"), [("3.10.0", "3.9.0"), ("10.0.0", "9.9.9")])
def test_versions_are_compared_as_numbers(repo: Path, newer: str, older: str) -> None:
    """override の版の比較のテストです。文字列の順では逆になる版の組で、runtime の新しい版に workspace の値が更新されることを確認します。"""
    with given_step(
        f"文字列の順と数の順が逆になる、^{older} の workspace と ^{newer} の runtime がある"
    ):
        paths = _setup(repo, _workspace(f"^{older}"), _lock(f"^{older}"), _runtime(f"^{newer}"))
    with when_step("sync-runtime-overrides.mjs を実行する"):
        result = _run(repo)
    with then_step("workspace が新しい版に更新される"):
        assert result.returncode == 0, result.stderr
        assert read_output(paths["workspace"]) == _workspace(f"^{newer}")


@allure.title("複数のキーが食い違うと、1 回の実行ですべてのキーを更新する")
def test_several_differing_keys_are_updated_in_one_run(repo: Path) -> None:
    """`dompurify` と `image-size` の両方の override が runtime の `package.json` より古い場合のテストです。1 回の実行で、workspace と lock の 2 つのキーがどちらも runtime の値になることを確認します。"""
    with given_step(
        "dompurify と image-size の 2 つの版が runtime より古い workspace と lock がある"
    ):
        paths = _setup(
            repo,
            _workspace("^3.4.17", "^2.0.3"),
            _lock("^3.4.17", "^2.0.3"),
            _runtime("^3.5.1", "^2.1.0"),
        )
    with when_step("sync-runtime-overrides.mjs を 1 回実行する"):
        result = _run(repo)
    with then_step("2 つのキーが workspace と lock の両方で更新される"):
        assert result.returncode == 0, result.stderr
        assert read_output(paths["workspace"]) == _workspace("^3.5.1", "^2.1.0")
        assert "  image-size: ^2.1.0\n  dompurify: ^3.5.1\n" in read_output(paths["lock"])
        assert result.stderr.count("updated: ") == 2


@allure.title("更新した後にもう一度動かすと、unchanged を出力し、ファイルを書き込まない")
def test_second_run_after_update_leaves_files_unchanged(repo: Path) -> None:
    """古い override を更新した後に、スクリプトをもう一度実行した場合のテストです。2 回目は `unchanged:` の 1 行を出力し、ファイルの内容と更新時刻が 1 回目の後から変わらないことを確認します。"""
    with given_step("runtime の値に更新し終えた workspace と lock がある"):
        paths = _setup(repo, _workspace("^3.4.17"), _lock("^3.4.17"), _runtime("^3.5.1"))
        first = _run(repo)
        assert first.returncode == 0, first.stderr
        assert first.stderr.startswith("updated: ")
        contents = {name: read_output(path) for name, path in paths.items()}
        mtimes = {name: path.stat().st_mtime_ns for name, path in paths.items()}
    with when_step("sync-runtime-overrides.mjs をもう一度実行する"):
        second = _run(repo)
    with then_step("ファイルを書き込まず、unchanged を出力する"):
        assert second.returncode == 0, second.stderr
        assert second.stderr.startswith("unchanged: ")
        assert {name: path.stat().st_mtime_ns for name, path in paths.items()} == mtimes
        assert {name: read_output(path) for name, path in paths.items()} == contents
        assert contents["workspace"] == _workspace("^3.5.1")


@allure.title("{case} のとき、エラーで止まり、どのファイルも変更しない")
@pytest.mark.parametrize(
    ("case", "workspace", "lock", "runtime", "message"),
    [
        (
            "workspace の版が新しい",
            _workspace("^3.5.1"),
            _lock("^3.5.1"),
            _runtime("^3.4.17"),
            "dompurify override in pnpm-workspace.yaml (^3.5.1) is newer",
        ),
        (
            "^x.y.z でない値が食い違う",
            _workspace("^3.5.1"),
            _lock("^3.5.1"),
            _runtime("^3.5.1", puppeteer="npm:puppeteer-core@25.17.0"),
            "puppeteer override differs and is not in ^x.y.z form",
        ),
        (
            "更新できるキーと、そろえられないキーが両方ある",
            _workspace("^3.4.17"),
            _lock("^3.4.17"),
            _runtime("^3.5.1", puppeteer="npm:puppeteer-core@25.17.0"),
            "puppeteer override differs and is not in ^x.y.z form",
        ),
        (
            "lock の overrides にキーの行が無い",
            _workspace("^3.4.17"),
            _lock("^3.4.17", with_dompurify=False),
            _runtime("^3.5.1"),
            "dompurify is missing from the overrides of pnpm-lock.yaml",
        ),
    ],
)
def test_unsyncable_overrides_stop_without_writing(
    repo: Path, case: str, workspace: str, lock: str, runtime: str, message: str
) -> None:
    """override の値をそろえられない場合のテストです。終了コードが 1 になり、標準エラー出力に `error:` で始まる理由を表示し、3 つのファイルが変更されないことを確認します。"""
    with given_step(f"{case}状態の workspace・lock・runtime がある"):
        paths = _setup(repo, workspace, lock, runtime)
    with when_step("sync-runtime-overrides.mjs を実行する"):
        result = _run(repo)
    with then_step("終了コード 1 で止まり、理由を出力して、どのファイルも変更しない"):
        assert result.returncode == 1
        assert result.stderr.startswith("error: ")
        assert message in result.stderr
        assert read_output(paths["workspace"]) == workspace
        assert read_output(paths["lock"]) == lock
        assert read_output(paths["runtime"]) == runtime


@allure.title("pnpm-lock.yaml が存在しないと、1 行のエラーで止まる")
def test_missing_lock_stops_with_one_line_error(repo: Path) -> None:
    """`pnpm-lock.yaml` が存在しない場合のテストです。終了コードが 1 になり、標準エラー出力が `error: cannot read pnpm-lock.yaml` の 1 行であることを確認します。"""
    with given_step("pnpm-lock.yaml が無く、workspace と runtime だけがあるリポがある"):
        paths = _setup(repo, _workspace("^3.4.17"), "", _runtime("^3.5.1"))
        paths["lock"].unlink()
    with when_step("sync-runtime-overrides.mjs を実行する"):
        result = _run(repo)
    with then_step("終了コード 1 で止まり、1 行のエラーを標準エラー出力に出す"):
        assert result.returncode == 1
        assert result.stderr.strip().count("\n") == 0
        assert result.stderr.startswith("error: cannot read pnpm-lock.yaml")
        assert read_output(paths["workspace"]) == _workspace("^3.4.17")
