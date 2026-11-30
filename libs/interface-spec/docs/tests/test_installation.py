"""インストールのページの、MCP のサーバの登録例のテスト。"""

import json
import re
from pathlib import Path

import allure

DOCS = Path(__file__).resolve().parent.parent
REPO = DOCS.parents[2]
PLUGINS = ("pecot-workflow", "pecot-visual", "pecot-tools")


def _registration() -> dict[str, list[str]]:
    text = (DOCS / "installation.rst").read_text(encoding="utf-8")
    block = re.search(r"^\.\. code-block:: json\n\n((?:   .*\n|\n)+)", text, re.MULTILINE)
    assert block is not None, "installation.rst に登録例の code-block が無い"
    servers = json.loads(block.group(1))["mcpServers"]
    return {name: entry["args"] for name, entry in servers.items()}


def _package(plugin: str) -> tuple[str, str]:
    servers = json.loads((REPO / "plugins" / plugin / ".mcp.json").read_text(encoding="utf-8"))[
        "mcpServers"
    ]
    args = servers[plugin]["args"]
    return plugin, args[-1].rsplit("@", 1)[0]


@allure.title(
    "登録例のサーバ名とパッケージが、各プラグインの .mcp.json のサーバ名とパッケージに一致する"
)
def test_registration_matches_plugin_manifests() -> None:
    """インストールのページの、MCP のサーバの登録例のテストです。3 つのサーバ名とパッケージの名前が、各プラグインの `.mcp.json` と一致し、`--prefix=/` を付けて位置引数で渡すことを確認します。"""
    with allure.step("登録例とプラグインの .mcp.json を読む"):
        registration = _registration()
        expected = dict(_package(plugin) for plugin in PLUGINS)
    with allure.step("サーバ名と引数を比べる"):
        assert registration == {
            name: ["-y", "--prefix=/", package] for name, package in expected.items()
        }
