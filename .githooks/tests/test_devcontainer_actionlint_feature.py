"""devcontainer のローカルの feature `actionlint` の install.sh のテスト (#1125)。

ダウンロード元は `ACTIONLINT_DOWNLOAD_BASE` で一時ディレクトリの `file://` の URL に差し替える。
配置先は `ACTIONLINT_INSTALL_DIR` で一時ディレクトリに差し替える。
tarball の中身は、版を出力するだけの `actionlint` のテストダブルにする。
"""

from __future__ import annotations

import hashlib
import io
import os
import subprocess
import sys
import tarfile
from pathlib import Path

import allure

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

# parents[0]=tests, [1]=.githooks, [2]=リポルート。
_REPO_ROOT = Path(__file__).resolve().parents[2]
_INSTALL_SH = _REPO_ROOT / ".devcontainer" / "features" / "actionlint" / "install.sh"
_VERSION = "9.8.7"


def _arch() -> str:
    return subprocess.run(
        ["dpkg", "--print-architecture"], check=True, capture_output=True, text=True
    ).stdout.strip()


def _tarball(version: str) -> bytes:
    script = f"#!/bin/sh\necho {version}\n".encode()
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        info = tarfile.TarInfo("actionlint")
        info.size = len(script)
        info.mode = 0o755
        tar.addfile(info, io.BytesIO(script))
    return buf.getvalue()


def _release(root: Path, version: str, *, checksum_of: bytes | None = None) -> Path:
    """`v<版>/` の下に tarball と checksums.txt を置いたダウンロード元を作る。"""
    asset = f"actionlint_{version}_linux_{_arch()}.tar.gz"
    body = _tarball(version)
    digest = hashlib.sha256(body if checksum_of is None else checksum_of).hexdigest()
    release = root / f"v{version}"
    release.mkdir(parents=True)
    (release / asset).write_bytes(body)
    (release / f"actionlint_{version}_checksums.txt").write_text(
        f"{'0' * 64}  actionlint_{version}_linux_386.tar.gz\n{digest}  {asset}\n", encoding="utf-8"
    )
    return root


def _install(base: Path, dest: Path, version: str) -> subprocess.CompletedProcess[str]:
    env = {
        **os.environ,
        "VERSION": version,
        "ACTIONLINT_DOWNLOAD_BASE": base.as_uri(),
        "ACTIONLINT_INSTALL_DIR": str(dest),
    }
    return run_attached(
        ["bash", str(_INSTALL_SH)], env=env, capture_output=True, text=True, timeout=60
    )


@allure.title("checksum が合うと、指定の版の actionlint を配置する")
def test_installs_actionlint_when_checksum_matches(tmp_path: Path) -> None:
    """feature `actionlint` の `install.sh` のテストです。ダウンロード元の tarball の SHA-256 が `checksums.txt` と一致する場合に、指定の版の `actionlint` を配置先に配置することを確認します。"""
    with given_step("指定の版の tarball と checksums.txt を置いたダウンロード元がある"):
        base = _release(tmp_path / "download", _VERSION)
        dest = tmp_path / "bin"
        dest.mkdir()

    with when_step("feature の install.sh を実行する"):
        result = _install(base, dest, _VERSION)

    with then_step("配置した actionlint が指定の版を返す"):
        assert result.returncode == 0, result.stderr
        out = subprocess.run(
            [str(dest / "actionlint"), "--version"], check=True, capture_output=True, text=True
        ).stdout
        assert out.strip() == _VERSION


@allure.title("checksum が合わないと、actionlint を配置せずに失敗する")
def test_fails_without_installing_when_checksum_differs(tmp_path: Path) -> None:
    """feature `actionlint` の `install.sh` のテストです。ダウンロード元の tarball の SHA-256 が `checksums.txt` と一致しない場合に、0 以外で終了し、配置先に `actionlint` を作成しないことを確認します。"""
    with given_step("checksums.txt と中身の違う tarball を置いたダウンロード元がある"):
        base = _release(tmp_path / "download", _VERSION, checksum_of=b"other content")
        dest = tmp_path / "bin"
        dest.mkdir()

    with when_step("feature の install.sh を実行する"):
        result = _install(base, dest, _VERSION)

    with then_step("install.sh が checksum の不一致により 0 以外で終わり、actionlint を配置しない"):
        assert result.returncode != 0
        assert "computed checksum did NOT match" in result.stderr, result.stderr
        assert not (dest / "actionlint").exists()
