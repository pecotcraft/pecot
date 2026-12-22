"""`.devcontainer/scripts/cloud-setup.sh` がクラウドの VM の既定の Node を 24 に切り替えることを確かめる (#832)。"""

from __future__ import annotations

import os
import subprocess
from collections.abc import Callable
from pathlib import Path

import allure
from scenario import given_step, then_step, when_step

_REPO_ROOT = Path(__file__).resolve().parents[3]
_SCRIPT = _REPO_ROOT / ".devcontainer" / "scripts" / "cloud-setup.sh"

RunScript = Callable[..., subprocess.CompletedProcess]

_NODE24_COMMANDS = ("node", "npm", "npx", "corepack")


def _executable(path: Path, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8")
    path.chmod(0o755)


def _fake_opt(tmp_path: Path, *, node24: bool = True, node22: bool = True) -> Path:
    """配布物と同じ形の node22・node24 を持つ /opt の代わりを作る。npm などは ../lib への相対のリンクにする。"""
    opt = tmp_path / "opt"
    opt.mkdir()
    if node22:
        _executable(opt / "node22/bin/node", "echo v22.23.5")
        _executable(opt / "node22/bin/npm", "echo npm22")
        _executable(opt / "node22/bin/pnpm", "echo pnpm22")
        _executable(opt / "node22/bin/claude", "echo claude22")
    if node24:
        _executable(opt / "node24/bin/node", "echo v24.22.3")
        _executable(opt / "node24/bin/claude", "echo claude24")
        for name, target in (
            ("npm", "npm/bin/npm-cli.js"),
            ("npx", "npm/bin/npx-cli.js"),
            ("corepack", "corepack/dist/corepack.js"),
        ):
            _executable(opt / "node24/lib/node_modules" / target, f"echo {name}24")
            (opt / "node24/bin" / name).symlink_to(f"../lib/node_modules/{target}")
    return opt


def _snapshot(opt: Path) -> dict[str, str]:
    """opt の下のファイルとリンクを、パスごとのリンク先か中身にまとめる。"""
    entries: dict[str, str] = {}
    for path in sorted(opt.rglob("*")):
        key = str(path.relative_to(opt))
        if path.is_symlink():
            entries[key] = f"-> {os.readlink(path)}"
        elif path.is_file():
            entries[key] = path.read_text(encoding="utf-8")
    return entries


@allure.title(
    "node22 と node24 があると、node22 の bin に node24 のコマンドを絶対パスのリンクで置く"
)
def test_links_node24_commands_into_node22_bin(tmp_path: Path, run_script: RunScript) -> None:
    """node22 と node24 を持つ VM の `/opt` に当たるディレクトリで `cloud-setup.sh` を実行するテストです。node22 の bin の `node`・`npm`・`npx`・`corepack` が node24 の実体を指すことを確認します。node24 が同じ名前を持つ `claude` と、`pnpm` は元のまま残ることも確認します。"""
    with given_step("node22 と node24 を持つ /opt の代わりがある"):
        opt = _fake_opt(tmp_path)
    with when_step("cloud-setup.sh を実行する"):
        result = run_script(_SCRIPT, str(opt))
    with then_step("node22 の bin のコマンドが node24 を指し、claude と pnpm は元のまま残る"):
        assert result.returncode == 0, result.stderr
        node22_bin = opt / "node22/bin"
        for name in _NODE24_COMMANDS:
            assert os.readlink(node22_bin / name) == str(opt / "node24/bin" / name)
        assert os.path.realpath(node22_bin / "npm") == str(
            (opt / "node24/lib/node_modules/npm/bin/npm-cli.js").resolve()
        )
        for name, body in (("pnpm", "echo pnpm22\n"), ("claude", "echo claude22\n")):
            assert not (node22_bin / name).is_symlink()
            assert (node22_bin / name).read_text(encoding="utf-8").endswith(body)


@allure.title("node24 の npmrc に、npm の global の置き場所として node22 を書く")
def test_writes_node22_as_npm_global_prefix(tmp_path: Path, run_script: RunScript) -> None:
    """node22 と node24 を持つディレクトリで `cloud-setup.sh` を実行するテストです。npm が global に入れるコマンドを PATH の上の node22 に置くよう、`node24/etc/npmrc` の `prefix` が node22 を指すことを確認します。"""
    with given_step("node22 と node24 を持つ /opt の代わりがある"):
        opt = _fake_opt(tmp_path)
    with when_step("cloud-setup.sh を実行する"):
        result = run_script(_SCRIPT, str(opt))
    with then_step("node24 の npmrc の prefix が node22 を指す"):
        assert result.returncode == 0, result.stderr
        assert (opt / "node24/etc/npmrc").read_text(
            encoding="utf-8"
        ) == f"prefix={opt / 'node22'}\n"


@allure.title(
    "node22 に npm の設定ファイルがあると、prefix の行だけを差し替えて node24 の npmrc に引き継ぐ"
)
def test_carries_over_node22_npmrc(tmp_path: Path, run_script: RunScript) -> None:
    """`registry` と古い `prefix` を書いた `node22/etc/npmrc` を置いて `cloud-setup.sh` を実行するテストです。`node24/etc/npmrc` に `registry` の行が残り、`prefix` が node22 を指す 1 行だけになることを確認します。"""
    with given_step("npm の設定ファイルを持つ node22 と、node24 を持つ /opt の代わりがある"):
        opt = _fake_opt(tmp_path)
        (opt / "node22/etc").mkdir()
        (opt / "node22/etc/npmrc").write_text(
            "registry=https://registry.example.test/\nprefix=/old\n", encoding="utf-8"
        )
    with when_step("cloud-setup.sh を実行する"):
        result = run_script(_SCRIPT, str(opt))
    with then_step(
        "node24 の npmrc に registry の行が残り、prefix が node22 を指す 1 行だけになる"
    ):
        assert result.returncode == 0, result.stderr
        assert (opt / "node24/etc/npmrc").read_text(encoding="utf-8") == (
            f"registry=https://registry.example.test/\nprefix={opt / 'node22'}\n"
        )


@allure.title("切り替えた後に、node22 の bin の node が返す版を出力する")
def test_prints_node_version_after_switch(tmp_path: Path, run_script: RunScript) -> None:
    """node22 と node24 を持つディレクトリで `cloud-setup.sh` を実行するテストです。標準エラー出力の最後の行に、node22 の bin の `node` が返す node24 の版を表示することを確認します。"""
    with given_step("node22 と node24 を持つ /opt の代わりがある"):
        opt = _fake_opt(tmp_path)
    with when_step("cloud-setup.sh を実行する"):
        result = run_script(_SCRIPT, str(opt))
    with then_step("標準エラー出力の最後の行に、切り替えた Node の版が出る"):
        assert result.returncode == 0, result.stderr
        assert result.stderr.splitlines()[-1] == "set: default Node v24.22.3"


@allure.title("2 度実行しても、1 度目と同じリンクと npmrc のままで、終了コード 0 で終わる")
def test_second_run_keeps_same_result(tmp_path: Path, run_script: RunScript) -> None:
    """`cloud-setup.sh` を同じディレクトリで 2 度実行するテストです。2 度目も終了コード 0 で終わり、リンクと npmrc が 1 度目の後と同じになることを確認します。"""
    with given_step(
        "node22 と node24 を持つ /opt の代わりに、cloud-setup.sh を 1 度実行した後の状態がある"
    ):
        opt = _fake_opt(tmp_path)
        first = run_script(_SCRIPT, str(opt))
        assert first.returncode == 0, first.stderr
        after_first = _snapshot(opt)
    with when_step("cloud-setup.sh をもう一度実行する"):
        second = run_script(_SCRIPT, str(opt))
    with then_step("終了コード 0 で終わり、リンクと npmrc が 1 度目の後と同じになる"):
        assert second.returncode == 0, second.stderr
        assert _snapshot(opt) == after_first


@allure.title(
    "node24 の node が無いと、何も変えず、理由を標準エラー出力に出して終了コード 0 で終わる"
)
def test_skips_without_node24(tmp_path: Path, run_script: RunScript) -> None:
    """node24 の無いディレクトリで `cloud-setup.sh` を実行するテストです。セッションの開始を止めないよう終了コード 0 で終わり、node22 を変えず、node24 が無いことを標準エラー出力に出すことを確認します。"""
    with given_step("node22 だけを持つ /opt の代わりがある"):
        opt = _fake_opt(tmp_path, node24=False)
        before = _snapshot(opt)
    with when_step("cloud-setup.sh を実行する"):
        result = run_script(_SCRIPT, str(opt))
    with then_step(
        "終了コード 0 で終わり、何も変えず、node24 の node が無いことを標準エラー出力に出す"
    ):
        assert result.returncode == 0
        assert f"warning: {opt}/node24/bin/node not found" in result.stderr
        assert _snapshot(opt) == before


@allure.title(
    "node22 の bin が無いと、何も変えず、理由を標準エラー出力に出して終了コード 0 で終わる"
)
def test_skips_without_node22(tmp_path: Path, run_script: RunScript) -> None:
    """node22 の無いディレクトリで `cloud-setup.sh` を実行するテストです。終了コード 0 で終わり、node24 を変えず、node22 の bin が無いことを標準エラー出力に出すことを確認します。"""
    with given_step("node24 だけを持つ /opt の代わりがある"):
        opt = _fake_opt(tmp_path, node22=False)
        before = _snapshot(opt)
    with when_step("cloud-setup.sh を実行する"):
        result = run_script(_SCRIPT, str(opt))
    with then_step(
        "終了コード 0 で終わり、何も変えず、node22 の bin が無いことを標準エラー出力に出す"
    ):
        assert result.returncode == 0
        assert f"warning: {opt}/node22/bin not found" in result.stderr
        assert _snapshot(opt) == before


def _fake_clone(tmp_path: Path, body: str | None) -> Path:
    """`install-git-hooks.sh` を body の中身で持つ clone の代わりを作る。body が None なら置かない。"""
    clone = tmp_path / "clone"
    clone.mkdir()
    if body is not None:
        script = clone / ".devcontainer/scripts/install-git-hooks.sh"
        script.parent.mkdir(parents=True)
        script.write_text(body, encoding="utf-8")
    return clone


@allure.title(
    "clone があると、clone の install-git-hooks.sh を実行して Git の hook を導入する (#1420)"
)
def test_runs_install_git_hooks_of_clone(tmp_path: Path, run_script: RunScript) -> None:
    """引数で渡した印のファイルを作る `install-git-hooks.sh` を持つ clone の代わりで、`cloud-setup.sh` を実行するテストです。clone の `install-git-hooks.sh` が clone の中で 1 回実行され、終了コード 0 で終わることを確認します。"""
    with given_step(
        "印のファイルを作る install-git-hooks.sh を持つ clone の代わりと、/opt の代わりがある"
    ):
        opt = _fake_opt(tmp_path)
        marker = tmp_path / "ran"
        clone = _fake_clone(tmp_path, f'echo "$0" >> "{marker}"\n')
    with when_step("cloud-setup.sh を実行する"):
        result = run_script(_SCRIPT, str(opt), str(clone))
    with then_step("clone の install-git-hooks.sh が 1 回実行され、終了コード 0 で終わる"):
        assert result.returncode == 0, result.stderr
        assert marker.read_text(encoding="utf-8").splitlines() == [
            str(clone / ".devcontainer/scripts/install-git-hooks.sh")
        ]


@allure.title(
    "clone に install-git-hooks.sh が無いと、理由を標準エラー出力に出して終了コード 0 で終わる (#1420)"
)
def test_warns_without_clone(tmp_path: Path, run_script: RunScript) -> None:
    """`install-git-hooks.sh` の無い clone の代わりで `cloud-setup.sh` を実行するテストです。セッションの開始を止めないよう終了コード 0 で終わり、hook を導入しなかったことを標準エラー出力に出すことを確認します。"""
    with given_step("install-git-hooks.sh の無い clone の代わりと、/opt の代わりがある"):
        opt = _fake_opt(tmp_path)
        clone = _fake_clone(tmp_path, None)
    with when_step("cloud-setup.sh を実行する"):
        result = run_script(_SCRIPT, str(opt), str(clone))
    with then_step("終了コード 0 で終わり、hook を導入しなかったことを標準エラー出力に出す"):
        assert result.returncode == 0
        assert (
            f"warning: {clone}/.devcontainer/scripts/install-git-hooks.sh not found;"
            " skipped installing the git hooks" in result.stderr
        )


@allure.title(
    "install-git-hooks.sh が失敗すると、終了コードを標準エラー出力に出して終了コード 0 で終わる (#1420)"
)
def test_warns_when_install_git_hooks_fails(tmp_path: Path, run_script: RunScript) -> None:
    """終了コード 3 で終わる `install-git-hooks.sh` を持つ clone の代わりで `cloud-setup.sh` を実行するテストです。終了コード 0 で終わり、導入の失敗と終了コード 3 を標準エラー出力に出すことを確認します。"""
    with given_step(
        "終了コード 3 で終わる install-git-hooks.sh を持つ clone の代わりと、/opt の代わりがある"
    ):
        opt = _fake_opt(tmp_path)
        clone = _fake_clone(tmp_path, "exit 3\n")
    with when_step("cloud-setup.sh を実行する"):
        result = run_script(_SCRIPT, str(opt), str(clone))
    with then_step("終了コード 0 で終わり、導入の失敗と終了コード 3 を標準エラー出力に出す"):
        assert result.returncode == 0
        assert "warning: could not install the git hooks (exit code 3)" in result.stderr
