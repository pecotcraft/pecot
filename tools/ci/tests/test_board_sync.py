"""Lambda の webhook 受け口（tools/ci/src/board-sync/handler.mjs）の node:test を pytest から動かす (#175)。

ディレクトリを渡すと失敗し、引数なしでは .github を探さず 0 件で通る。そのためファイル名を明示する。
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any

import allure
import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("CI-FUNCTION-BOARD_SYNC"), pytest.mark.component_integration]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_CI = _REPO_ROOT / "tools/ci"
_TEMPLATES = _CI / "templates/board-sync"
_DEPLOY = _CI / "bin/deploy-board-sync.sh"
_UPDATE = _CI / "bin/update-board-sync.sh"
_PACKAGE = _CI / "bin/package-board-sync.sh"


@allure.title(
    "handler.test.mjs の node:test を pytest から実行すると、失敗・skip・todo が 0 件で終わる"
)
def test_handler_node_tests_pass() -> None:
    """Lambda の webhook 受け口（`tools/ci/src/board-sync/handler.mjs`）の `node:test` を、pytest から実行するテストです。終了コードが 0 で、実行したテストが 1 件以上あり、失敗・skip・todo が 0 件であることを確認します。"""
    with given_step("handler.test.mjs のファイルがある"):
        pass
    with when_step("handler.test.mjs を node --test で動かす"):
        result = run_attached(
            [
                "node",
                "--test",
                "--test-reporter=tap",
                "tools/ci/tests/board-sync/handler.test.mjs",
            ],
            cwd=_REPO_ROOT,
            capture_output=True,
            text=True,
            check=False,
        )

    with then_step("終了コード 0 と、テスト数・失敗 0 を確かめる"):
        assert result.returncode == 0, result.stdout + result.stderr
        count = re.search(r"^# tests (\d+)$", result.stdout, flags=re.M)
        assert count, result.stdout
        assert int(count.group(1)) >= 1
        for name in ("fail", "skipped", "todo"):
            assert re.search(rf"^# {name} 0$", result.stdout, flags=re.M), result.stdout


def _template() -> dict[str, Any]:
    # 短い形の CFN タグは使わない前提で、safe_load で読む。
    return yaml.safe_load((_TEMPLATES / "template.yaml").read_text(encoding="utf-8"))


def _handler_text() -> str:
    return (_CI / "src/board-sync/handler.mjs").read_text(encoding="utf-8")


def _permissions() -> list[dict[str, Any]]:
    resources = _template()["Resources"]
    return [r["Properties"] for r in resources.values() if r["Type"] == "AWS::Lambda::Permission"]


@allure.title("公開した lambda:InvokeFunction の許可は、関数 URL 経由の呼び出しだけに限る")
def test_public_invoke_function_requires_function_url() -> None:
    # 条件が無いと、誰でも Invoke API で Scheduler と同じ event を渡せる。
    """Lambda の公開された呼び出しの許可（`lambda:InvokeFunction`）の、条件のテストです。許可が 1 件だけで、`InvokedViaFunctionUrl` が `true` であることを確認します。"""
    with given_step("board-sync の template.yaml がある"):
        pass
    with when_step("lambda:InvokeFunction の Permission を template から集める"):
        props = [p for p in _permissions() if p["Action"] == "lambda:InvokeFunction"]

    with then_step("InvokedViaFunctionUrl が True の 1 件だけであることを確かめる"):
        assert len(props) == 1
        assert props[0]["InvokedViaFunctionUrl"] is True


@allure.title("公開した lambda:InvokeFunctionUrl の許可は、認証なし（NONE）の 1 件だけにする")
def test_public_invoke_function_url_is_auth_none_only() -> None:
    """Lambda の関数 URL の呼び出しの許可（`lambda:InvokeFunctionUrl`）のテストです。許可が 1 件だけで、`FunctionUrlAuthType` が `NONE` であることを確認します。"""
    with given_step("board-sync の template.yaml がある"):
        pass
    with when_step("lambda:InvokeFunctionUrl の Permission を template から集める"):
        props = [p for p in _permissions() if p["Action"] == "lambda:InvokeFunctionUrl"]

    with then_step("認証が NONE の 1 件だけであることを確かめる"):
        assert len(props) == 1
        assert props[0]["FunctionUrlAuthType"] == "NONE"


@allure.title("ハンドラが読む環境変数のキーは、すべて関数の環境変数として定義する")
def test_function_environment_has_every_key_handler_reads() -> None:
    """`handler.mjs` が読み込む環境変数と、`template.yaml` の関数の環境変数のテストです。App ごとの接頭辞を付けたキーなどが、関数の `Environment` に過不足なく定義されていることを確認します。"""
    with given_step("handler.mjs と template.yaml のファイルがある"):
        pass

    with when_step(
        "handler.mjs から App の path・prefix・環境変数の接尾辞・定期実行の環境変数を取り出す"
    ):
        handler = _handler_text()
        apps = re.findall(r'path: (null|"[^"]+"), prefix: "([A-Z_]+_)"', handler)
        suffixes = re.findall(r"\$\{prefix\}([A-Z_]+)`", handler)
        scheduled = re.findall(r'workflowEnv: "([A-Z_]+)"', handler)

    with then_step("webhook を受ける 2 つと、毎時の起動の App があることを確かめる"):
        assert apps == [
            ('"/security-alerts"', "PECOT_SECURITY_ALERTS_"),
            ('"/dependabot-prs"', "PECOT_DEPENDABOT_PRS_"),
            ("null", "PECOT_SCHEDULER_"),
        ]

    with then_step("接尾辞の一覧が決めた 5 つであることを確かめる"):
        assert sorted(set(suffixes)) == [
            "APP_CLIENT_ID",
            "APP_INSTALLATION_ID",
            "SSM_PRIVATE_KEY_NAME",
            "SSM_WEBHOOK_SECRET_NAME",
            "WORKFLOW_FILE",
        ]
        scheduler_suffixes = {"APP_CLIENT_ID", "APP_INSTALLATION_ID", "SSM_PRIVATE_KEY_NAME"}

    with then_step("定期実行の環境変数が 4 つであることを確かめる"):
        assert len(scheduled) == 4

    with then_step("期待する環境変数の集合を組み、template の Variables と比べて確かめる"):
        expected = (
            {
                f"{prefix}{s}"
                for path, prefix in apps
                for s in (scheduler_suffixes if path == "null" else suffixes)
            }
            | set(scheduled)
            | {
                "GITHUB_REPOSITORY_ID",
                "GITHUB_REPOSITORY",
                "DISPATCH_REF",
                "CONFIG_VERSION",
                "PECOT_BOARD_SYNC_QUEUE_URL",
            }
        )
        variables = _template()["Resources"]["Function"]["Properties"]["Environment"]["Variables"]
        assert set(variables) == expected


def _function_variables() -> dict[str, Any]:
    return _template()["Resources"]["Function"]["Properties"]["Environment"]["Variables"]


@allure.title("関数が起動するワークフローの環境変数は、存在するワークフローのファイル名にする")
def test_workflow_file_variables_name_existing_workflows() -> None:
    """`template.yaml` の関数の環境変数のうち、名前が `WORKFLOW_FILE` で終わる 4 件のテストです。値のファイルが、すべて `.github/workflows` に存在することを確認します。"""
    with given_step("board-sync の template.yaml がある"):
        pass
    with when_step("template からワークフローのファイル名の環境変数を集める"):
        files = {k: v for k, v in _function_variables().items() if k.endswith("WORKFLOW_FILE")}

    with then_step("4 つあり、ワークフローが実在することを確かめる"):
        assert len(files) == 4
        for name, file in files.items():
            assert (_REPO_ROOT / ".github/workflows" / file).is_file(), name


@allure.title("template のパラメータのうち、既定値を持つのは ConfigVersion だけにする")
def test_only_config_version_has_a_default() -> None:
    """`template.yaml` のパラメータのテストです。スタックの更新では、変更した既定値ではなく前回の値が使用されるため、既定値を持つパラメータが `ConfigVersion` だけであることを確認します。"""
    with given_step("board-sync の template.yaml がある"):
        pass
    with when_step("template から既定値を持つパラメータを集める"):
        names = [name for name, value in _template()["Parameters"].items() if "Default" in value]

    with then_step("ConfigVersion だけであることを確かめる"):
        assert names == ["ConfigVersion"]


@allure.title("スケジュールの入力の source は、ハンドラの SCHEDULER_SOURCE と一致する")
def test_schedule_input_source_matches_handler() -> None:
    """`template.yaml` のスケジュールの入力と、`handler.mjs` の定数のテストです。入力の JSON の `source` が、`SCHEDULER_SOURCE` の値と一致することを確認します。"""
    with given_step("handler.mjs と template.yaml のファイルがある"):
        pass
    with when_step("handler.mjs の SCHEDULER_SOURCE を読む"):
        source = re.search(r'const SCHEDULER_SOURCE = "([^"]+)"', _handler_text())

    with then_step("Schedule の Input が handler の source と一致することを確かめる"):
        assert source
        target = _template()["Resources"]["Schedule"]["Properties"]["Target"]
        assert yaml.safe_load(target["Input"]) == {"source": source.group(1)}


@allure.title("webhook とスケジュールのメッセージには、同じメッセージグループ ID を指定する")
def test_webhook_and_schedule_share_the_message_group() -> None:
    """`template.yaml` のスケジュールのメッセージグループ ID と、`handler.mjs` の定数のテストです。SQS が 2 つのメッセージを並列に配信しないように、値が一致することを確認します。"""
    with given_step("handler.mjs と template.yaml のファイルがある"):
        pass
    with when_step("handler.mjs の MESSAGE_GROUP_ID と、スケジュールの送信先を読む"):
        group = re.search(r'const MESSAGE_GROUP_ID = "([^"]+)"', _handler_text())
        target = _template()["Resources"]["Schedule"]["Properties"]["Target"]

    with then_step("送信先がキューで、メッセージグループ ID が一致することを確かめる"):
        assert group
        assert target["Arn"] == {"Fn::GetAtt": ["Queue", "Arn"]}
        assert target["SqsParameters"] == {"MessageGroupId": group.group(1)}


@allure.title("キューは FIFO にし、メッセージを 1 件ずつ関数に渡す")
def test_queue_delivers_one_message_at_a_time() -> None:
    """`template.yaml` のキューと、イベントソースのマッピングのテストです。FIFO キューのメッセージを 1 件ずつ渡す設定と、可視性タイムアウトが AWS の推奨する関数のタイムアウトの 6 倍以上であることを確認します。"""
    with given_step("board-sync の template.yaml がある"):
        pass
    with when_step("キュー・マッピング・関数の設定を template から読む"):
        resources = _template()["Resources"]
        queue = resources["Queue"]["Properties"]
        mapping = resources["EventSourceMapping"]["Properties"]
        timeout = resources["Function"]["Properties"]["Timeout"]

    with then_step("FIFO と内容による重複の排除が有効で、名前が .fifo で終わることを確かめる"):
        assert queue["FifoQueue"] is True
        assert queue["ContentBasedDeduplication"] is True
        assert queue["QueueName"].endswith(".fifo")

    with then_step("キューのメッセージを 1 件ずつ関数に渡すことを確かめる"):
        assert mapping["EventSourceArn"] == {"Fn::GetAtt": ["Queue", "Arn"]}
        assert mapping["FunctionName"] == {"Ref": "Function"}
        assert mapping["BatchSize"] == 1

    with then_step("可視性タイムアウトが、関数のタイムアウトの 6 倍以上であることを確かめる"):
        assert queue["VisibilityTimeout"] >= 6 * timeout


def _queue_actions(statements: list[dict[str, Any]]) -> set[str]:
    actions = [
        action
        for statement in statements
        for action in (
            [statement["Action"]] if isinstance(statement["Action"], str) else statement["Action"]
        )
    ]
    return {action for action in actions if action.startswith("sqs:")}


@allure.title("関数のロールが使用する SQS の操作は、すべて権限境界で許可する")
def test_boundary_allows_every_queue_action_of_the_roles() -> None:
    """`template.yaml` の 2 つのロールと、権限境界のポリシーのテストです。関数のロールの SQS の操作が権限境界の操作と一致し、スケジュールのロールの操作が送信だけであることを確認します。"""
    with given_step("template.yaml と、権限境界のポリシーのファイルがある"):
        boundary = json.loads((_TEMPLATES / "agent-role-boundary.json").read_text(encoding="utf-8"))
    with when_step("2 つのロールと権限境界から、SQS の操作を集める"):
        resources = _template()["Resources"]
        role, scheduler = (
            _queue_actions(
                resources[name]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
            )
            for name in ("Role", "SchedulerRole")
        )
        allowed = _queue_actions(boundary["Statement"])

    with then_step("関数のロールの操作が、権限境界の操作と一致することを確かめる"):
        assert role == allowed
    with then_step("スケジュールのロールの操作が、送信だけであることを確かめる"):
        assert scheduler == {"sqs:SendMessage"}


@allure.title(
    "deploy-board-sync.sh が書き込む SSM パラメータのパスは、関数が読み取るパスと一致する"
)
def test_deploy_ssm_paths_match_template() -> None:
    """`deploy-board-sync.sh` が書き込む SSM パラメータのパスのテストです。App ごとの秘密鍵と webhook の secret のパスが、`template.yaml` の関数の環境変数と、読み取りを許可したパラメータの両方と一致することを確認します。"""
    with given_step("deploy-board-sync.sh と template.yaml のファイルがある"):
        pass
    with when_step("deploy-board-sync.sh から SSM の prefix とパスを読む"):
        deploy = _DEPLOY.read_text(encoding="utf-8")
        prefix = re.search(r'^SSM_PREFIX="([^"]+)"$', deploy, flags=re.M)

    with then_step("SSM のパスが、関数の環境変数とロールの権限に一致することを確かめる"):
        assert prefix
        leaves = re.findall(r'"\$SSM_PREFIX/\$PUT_APP/([a-z-]+)"', deploy)
        assert leaves == ["app-private-key", "webhook-secret"]
        variables = {value for key, value in _function_variables().items() if "_SSM_" in key}
        role = _template()["Resources"]["Role"]["Properties"]
        readable = {
            resource["Fn::Sub"].split(":parameter")[1]
            for statement in role["Policies"][0]["PolicyDocument"]["Statement"]
            if statement["Action"] == "ssm:GetParameters"
            for resource in statement["Resource"]
        }
        expected = {
            f"{prefix.group(1)}/{app}/{leaf}"
            for app in ("security-alerts", "dependabot-prs")
            for leaf in leaves
        } | {f"{prefix.group(1)}/scheduler/app-private-key"}
        assert (variables, readable) == (expected, expected)


def _agent_denies() -> dict[str, dict[str, Any]]:
    policy = json.loads((_TEMPLATES / "agent-role-policy.json").read_text(encoding="utf-8"))
    return {s["Sid"]: s for s in policy["Statement"] if s["Effect"] == "Deny"}


@allure.title("kms:Decrypt の拒否は、Lambda 経由の復号だけを例外にする")
def test_agent_decrypt_deny_exempts_only_lambda() -> None:
    """エージェントのロールのポリシー（`NoDecryptOutsideLambda`）のテストです。`kms:Decrypt` の拒否が、`kms:ViaService` が Lambda の場合だけを除外する条件であることを確認します。"""
    with given_step("agent の role の policy のファイルがある"):
        pass
    with when_step("agent の policy から NoDecryptOutsideLambda の Deny を読む"):
        deny = _agent_denies()["NoDecryptOutsideLambda"]

    with then_step("Lambda 経由以外の復号だけを拒むことを確かめる"):
        assert deny["Action"] == "kms:Decrypt"
        assert deny["Resource"] == "*"
        assert deny["Condition"] == {
            "StringNotEquals": {"kms:ViaService": "lambda.<REGION>.amazonaws.com"}
        }


@allure.title("secret の読み出しの拒否は、条件を付けず、常に有効にする")
def test_agent_secret_reads_stay_denied_unconditionally() -> None:
    """エージェントのロールのポリシー（`NoSecretReads`）のテストです。`ssm:GetParameter` などの拒否が、`Condition` を持たず、すべてのリソースに適用されることを確認します。"""
    with given_step("agent の role の policy のファイルがある"):
        pass
    with when_step("agent の policy から NoSecretReads の Deny を読む"):
        deny = _agent_denies()["NoSecretReads"]

    with then_step("条件なしで secret の読み出しを拒むことを確かめる"):
        assert "Condition" not in deny
        assert deny["Resource"] == "*"
        assert {"ssm:GetParameter", "ssm:GetParameters", "secretsmanager:GetSecretValue"} <= set(
            deny["Action"]
        )


@allure.title("update-board-sync.sh が使う環境変数名の抽出は、template の環境変数と一致する")
def test_deploy_env_keys_parse_from_template() -> None:
    """`update-board-sync.sh` が環境変数の反映を確認するために使う、変数名の抽出のテストです。`sed` で `template.yaml` から取り出した名前が、関数の環境変数のキーと順序も含めて一致することを確認します。"""
    with given_step("環境変数名を取り出すコマンドと update-board-sync.sh がある"):
        script = (
            "sed -n '/^        Variables:$/,/^      [^ ]/p' \"$1\" | "
            "sed -n 's/^          \\([A-Z_][A-Z0-9_]*\\):.*$/\\1/p'"
        )
        update = _UPDATE.read_text(encoding="utf-8")

    with when_step("取り出しのコマンドを template に当てて、環境変数名を得る"):
        out = run_attached(
            ["bash", "-c", script, "_", str(_TEMPLATES / "template.yaml")],
            capture_output=True,
            text=True,
            check=True,
        ).stdout.split()
        variables = _function_variables()

    with then_step("update-board-sync.sh に同じ取り出しのコマンドがあることを確かめる"):
        assert "sed -n '/^        Variables:$/,/^      [^ ]/p'" in update
        assert script.split(" | ")[1] in update

    with then_step("取り出した名前が template の Variables と一致することを確かめる"):
        assert out == list(variables)


@allure.title("2 つのロールには、どちらも権限境界を設定する")
def test_both_roles_carry_the_permissions_boundary() -> None:
    """`template.yaml` の `Role` と `SchedulerRole` のテストです。どちらの `PermissionsBoundary` も、`pecot-board-sync-boundary` のポリシーを指していることを確認します。"""
    with given_step("board-sync の template.yaml がある"):
        pass
    with when_step("template の Resources を読む"):
        resources = _template()["Resources"]

    with then_step("2 つの role に permissions boundary が付くことを確かめる"):
        for name in ("Role", "SchedulerRole"):
            boundary = resources[name]["Properties"]["PermissionsBoundary"]
            assert boundary["Fn::Sub"].endswith(":policy/pecot-board-sync-boundary"), name


@allure.title(
    "Scheduler ロールの信頼ポリシーは、aws:SourceArn にスケジュールグループの ARN を指定する"
)
def test_scheduler_trust_source_arn_is_the_schedule_group() -> None:
    # Scheduler は aws:SourceArn に schedule ではなく schedule group の ARN を渡す
    """`SchedulerRole` の信頼ポリシーのテストです。条件の `aws:SourceArn` が、スケジュールではなくスケジュールグループの ARN で終わることを確認します。"""
    with given_step("board-sync の template.yaml がある"):
        pass
    with when_step("Scheduler の trust policy から SourceArn を読む"):
        resources = _template()["Resources"]
        group = resources["Schedule"]["Properties"].get("GroupName", "default")
        statement = resources["SchedulerRole"]["Properties"]["AssumeRolePolicyDocument"][
            "Statement"
        ][0]
        source_arn = statement["Condition"]["ArnEquals"]["aws:SourceArn"]["Fn::Sub"]

    with then_step("SourceArn が schedule group の ARN で終わることを確かめる"):
        assert source_arn.endswith(f":schedule-group/{group}")


_FAKE_AWS = """#!/usr/bin/env python3
import base64, hashlib, json, os, sys
cfg = json.loads(os.environ["FAKE_AWS_CONFIG"])
args, rest = sys.argv[1:], []
profile = os.environ.get("AWS_PROFILE") or os.environ.get("AWS_DEFAULT_PROFILE")
i = 0
while i < len(args):
    if args[i] in ("--region", "--profile", "--output"):
        profile = args[i + 1] if args[i] == "--profile" else profile
        i += 2
        continue
    rest.append(args[i])
    i += 1
if rest[:2] == ["configure", "list-profiles"]:
    print("\\n".join(cfg))
    sys.exit(0)
if rest[:2] == ["configure", "get"]:
    name = profile or "default"
    if name not in cfg:
        print(f"aws: [ERROR]: The config profile ({name}) could not be found", file=sys.stderr)
        sys.exit(255)
    value = cfg[name].get(rest[2])
    if value is None:
        sys.exit(1)
    print(value)
    sys.exit(0)
if rest[:2] == ["sts", "get-caller-identity"]:
    error = os.environ.get("FAKE_STS_ERROR")
    if error:
        print(error, file=sys.stderr)
        sys.exit(254)
    print('{"Account": "111111111111"}')
    sys.exit(0)
state = os.environ.get("FAKE_AWS_STATE")
if state:
    with open(f"{state}/aws.log", "a", encoding="utf-8") as log:
        log.write(" ".join(rest[:2]) + "\\n")
    if rest[:2] == ["cloudformation", "describe-stacks"]:
        print(os.environ["FAKE_STACK_PARAMS"])
    if rest[:2] == ["cloudformation", "package"]:
        source = os.path.dirname(rest[rest.index("--template-file") + 1])
        with open(f"{source}/function.zip", "rb") as package:
            digest = hashlib.sha256(package.read()).digest()
        with open(f"{state}/code-sha256", "w", encoding="utf-8") as code:
            code.write(os.environ.get("FAKE_CODE_SHA256") or base64.b64encode(digest).decode())
    if rest[:2] == ["lambda", "get-account-settings"]:
        print("100")
    if rest[:2] == ["lambda", "get-function-configuration"]:
        with open(f"{state}/code-sha256", encoding="utf-8") as code:
            environment = json.loads(os.environ["FAKE_FUNCTION_ENV"])
            print(json.dumps({"CodeSha256": code.read(), "Environment": environment}))
    sys.exit(0)
print("unexpected aws call: " + " ".join(sys.argv[1:]), file=sys.stderr)
sys.exit(99)
"""

_EXPIRED = "aws: [ERROR]: Your session has expired. Please reauthenticate using 'aws login'."
_LOGIN_SESSION = "arn:aws:sts::111111111111:assumed-role/AccountFullAccessRole/x"
_PECOT_CONFIG: dict[str, dict[str, str]] = {
    "pecot": {"login_session": _LOGIN_SESSION},
    "default": {
        "role_arn": "arn:aws:iam::111111111111:role/claude-agent",
        "source_profile": "pecot",
    },
}


def _run_deploy(
    tmp_path: Path,
    args: list[str],
    config: dict[str, dict[str, str]],
    sts_error: str | None = _EXPIRED,
    extra_env: dict[str, str] | None = None,
) -> subprocess.CompletedProcess[str]:
    """aws・gh のテストダブルを PATH の先頭に置いて deploy-board-sync.sh を動かす (#776)。gh は呼ばれた印を残して止まる。"""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "aws").write_text(_FAKE_AWS, encoding="utf-8")
    (bin_dir / "gh").write_text(
        f'#!/usr/bin/env bash\ntouch "{tmp_path}/gh-called"\nexit 1\n', encoding="utf-8"
    )
    for tool in ("aws", "gh"):
        (bin_dir / tool).chmod(0o755)
    env = {
        key: value
        for key, value in os.environ.items()
        if key
        not in (
            "AWS_PROFILE",
            "AWS_DEFAULT_PROFILE",
            "AWS_REGION",
            "AWS_DEFAULT_REGION",
            "AWS_CONFIG_FILE",
            "AWS_ACCESS_KEY_ID",
            "AWS_SECRET_ACCESS_KEY",
            "AWS_SESSION_TOKEN",
        )
    }
    env.update(extra_env or {})
    env["PATH"] = f"{bin_dir}{os.pathsep}{env['PATH']}"
    env["FAKE_AWS_CONFIG"] = json.dumps(config)
    env.pop("FAKE_STS_ERROR", None)
    if sts_error:
        env["FAKE_STS_ERROR"] = sts_error
    return run_attached(
        ["bash", str(_DEPLOY), *args],
        env=env,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        check=False,
    )


def _last_line(result: subprocess.CompletedProcess[str]) -> str:
    return result.stderr.rstrip("\n").splitlines()[-1].strip()


@allure.title(
    "{args} を指定して認証情報の確認に失敗すると、{expected} を付けた aws login のコマンドを表示して終了する"
)
@pytest.mark.parametrize(
    ("args", "config", "expected"),
    [
        (["--profile", "pecot"], _PECOT_CONFIG, "--profile pecot --region ap-southeast-2"),
        ([], _PECOT_CONFIG, "--profile pecot --region ap-southeast-2"),
        (
            ["--profile", "a"],
            {"a": {"source_profile": "b"}, "b": {"source_profile": "pecot"}, **_PECOT_CONFIG},
            "--profile pecot --region ap-southeast-2",
        ),
        (
            ["--profile", "foo", "--region", "us-west-2"],
            {"foo": {"login_session": _LOGIN_SESSION}},
            "--profile foo --region us-west-2",
        ),
        (["--profile", "missing"], _PECOT_CONFIG, "--profile missing --region ap-southeast-2"),
    ],
    ids=["pecot", "default-role", "two-hops", "other-region", "missing-profile"],
)
def test_deploy_shows_runnable_login_command_when_credentials_fail(
    tmp_path: Path, args: list[str], config: dict[str, dict[str, str]], expected: str
) -> None:
    """認証情報の期限が切れた状態で `deploy-board-sync.sh` を実行したときの、案内のテストです。終了コード 1 で終わり、期限切れのメッセージと、`aws login --remote` に正しいプロファイルとリージョンを付けたコマンドを表示し、`gh` を呼び出さないことを確認します。"""
    with given_step(f"認証情報の確認が失敗する aws のテストダブルと gh があり、引数 {args} を渡す"):
        pass
    with when_step("deploy-board-sync.sh を動かす"):
        result = _run_deploy(tmp_path, args, config)

    with then_step("終了コード 1 と、実行できる aws login の案内を確かめる"):
        assert result.returncode == 1, result.stderr
        assert _EXPIRED in result.stderr
        assert _last_line(result) == f"aws login --remote {expected}"
        assert not (tmp_path / "gh-called").exists()


@allure.title("SSO など aws login ではない認証情報の期限が切れても、aws login を案内しない")
def test_deploy_does_not_suggest_aws_login_for_other_credentials(tmp_path: Path) -> None:
    """SSO の認証情報の期限が切れた状態で `deploy-board-sync.sh` を実行したときのテストです。終了コード 1 で終わり、`aws login` を案内せずに、認証情報を取得できないエラーを表示することを確認します。"""
    with given_step("SSO の設定で認証情報の確認が失敗する aws のテストダブルと gh がある"):
        config = {"sso": {"sso_session": "corp", "sso_account_id": "111111111111"}}
    with when_step("deploy-board-sync.sh を SSO のプロファイルで動かす"):
        result = _run_deploy(
            tmp_path, ["--profile", "sso"], config, sts_error="aws: [ERROR]: Token has expired"
        )

    with then_step("aws login を案内せず、エラーで止まることを確かめる"):
        assert result.returncode == 1, result.stderr
        assert "aws login" not in result.stderr
        assert _last_line(result) == "ERROR: AWS の認証情報を得られません"
        assert not (tmp_path / "gh-called").exists()


@allure.title("認証情報の確認に失敗すると、secret の入力を求める前に終了する")
def test_deploy_stops_before_secret_prompt(tmp_path: Path) -> None:
    """`--put-secrets` を指定して `deploy-board-sync.sh` を実行したときのテストです。認証情報が使えない場合に、webhook の secret の入力を求める前に、終了コード 1 で終わることを確認します。"""
    with given_step("鍵ファイルがあり、認証情報の確認が失敗する aws のテストダブルと gh がある"):
        key = tmp_path / "key.pem"
        key.write_text("dummy\n", encoding="utf-8")
    with when_step("deploy-board-sync.sh を秘密鍵の保存を指定して動かす"):
        result = _run_deploy(
            tmp_path,
            ["--profile", "pecot", "--put-secrets", "security-alerts", str(key)],
            _PECOT_CONFIG,
        )

    with then_step("secret の入力を求める前に止まることを確かめる"):
        assert result.returncode == 1, result.stderr
        assert "webhook の secret" not in result.stderr
        assert "初回は" not in result.stderr
        assert _last_line(result) == "aws login --remote --profile pecot --region ap-southeast-2"


@allure.title("認証情報が使えると、確認を通過して gh を呼び出す")
def test_deploy_passes_the_check_when_credentials_work(tmp_path: Path) -> None:
    """認証情報の確認が成功する場合の、`deploy-board-sync.sh` のテストです。確認を通過して `gh` を呼び出し、`aws login` を案内しないことを確認します。"""
    with given_step("認証情報の確認が通る aws のテストダブルと gh がある"):
        pass
    with when_step("deploy-board-sync.sh を動かす"):
        result = _run_deploy(tmp_path, ["--profile", "pecot"], _PECOT_CONFIG, sts_error=None)

    with then_step("gh が呼ばれ、aws login を案内しないことを確かめる"):
        assert (tmp_path / "gh-called").exists(), result.stderr
        assert "aws login" not in result.stderr


@allure.title("環境変数が {extra_env} の場合に、aws login の案内に {expected} を使う")
@pytest.mark.parametrize(
    ("extra_env", "expected"),
    [
        ({"AWS_PROFILE": "a"}, "--profile pecot"),
        ({"AWS_DEFAULT_PROFILE": "other"}, "--profile other"),
        ({"AWS_PROFILE": "a", "AWS_DEFAULT_PROFILE": "other"}, "--profile pecot"),
    ],
    ids=["aws-profile", "aws-default-profile", "aws-profile-wins"],
)
def test_deploy_starts_from_the_profile_aws_cli_uses(
    tmp_path: Path, extra_env: dict[str, str], expected: str
) -> None:
    """`AWS_PROFILE` と `AWS_DEFAULT_PROFILE` を指定して `deploy-board-sync.sh` を実行したときのテストです。aws-cli と同じく `AWS_PROFILE` を優先してプロファイルを選び、`aws login` のコマンドに表示することを確認します。"""
    with given_step(
        f"プロファイルを指す環境変数 {extra_env} と、認証情報の確認が失敗する aws のテストダブルと gh がある"
    ):
        config = {
            "a": {"source_profile": "pecot"},
            "other": {"login_session": _LOGIN_SESSION},
            **_PECOT_CONFIG,
        }
    with when_step("deploy-board-sync.sh を動かす"):
        result = _run_deploy(tmp_path, [], config, extra_env=extra_env)

    with then_step("案内の aws login が、期待するプロファイルを使うことを確かめる"):
        assert result.returncode == 1, result.stderr
        assert _last_line(result) == f"aws login --remote {expected} --region ap-southeast-2"


@allure.title("アクセスキーの環境変数で認証している場合は、aws login を案内しない")
def test_deploy_does_not_suggest_aws_login_for_env_keys(tmp_path: Path) -> None:
    """`AWS_ACCESS_KEY_ID` を指定して `deploy-board-sync.sh` を実行したときのテストです。終了コード 1 で終わり、`aws login --remote` を案内せずに、認証情報を取得できないエラーを表示することを確認します。"""
    with given_step(
        "アクセスキーの環境変数と、認証情報の確認が失敗する aws のテストダブルと gh がある"
    ):
        pass
    with when_step("deploy-board-sync.sh を動かす"):
        result = _run_deploy(
            tmp_path, [], _PECOT_CONFIG, extra_env={"AWS_ACCESS_KEY_ID": "AKIAFAKE"}
        )

    with then_step("aws login を案内せず、エラーで止まることを確かめる"):
        assert result.returncode == 1, result.stderr
        assert "aws login --remote" not in result.stderr
        assert _last_line(result) == "ERROR: AWS の認証情報を得られません"


def _build_package(tmp_path: Path, umask: int = 0o022) -> Path:
    """デプロイパッケージを作成し、リポジトリの外の一時ディレクトリにある zip のパスを返す。"""
    package = tmp_path / "function.zip"
    result = run_attached(
        ["bash", str(_PACKAGE), str(package)],
        umask=umask,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    return package


@allure.title(
    "デプロイパッケージは、ほかの依存が無い環境で SSM から秘密鍵を取得し、ワークフローを起動する"
)
def test_package_runs_without_other_dependencies(tmp_path: Path) -> None:
    """`package-board-sync.sh` が作成したデプロイパッケージのテストです。AWS SDK をインストールしていないディレクトリに解凍し、スケジュールのメッセージで実行します。SSM から秘密鍵を 1 回取得し、4 つのワークフローの起動を要求することを確認します。"""
    with given_step("デプロイパッケージを、依存の無いディレクトリに解凍してある"):
        function_dir = tmp_path / "function"
        with zipfile.ZipFile(_build_package(tmp_path)) as archive:
            archive.extractall(function_dir)
        module = _template()["Resources"]["Function"]["Properties"]["Handler"].split(".")[0]
        entry = next(function_dir.glob(f"{module}.*js"))
    with when_step("スケジュールのメッセージで Lambda の handler を実行する"):
        env = {key: value for key, value in os.environ.items() if key != "NODE_PATH"}
        result = run_attached(
            ["node", str(_CI / "tests/board-sync/invoke-package.mjs"), str(entry)],
            cwd=function_dir,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    with then_step("秘密鍵の取得と、4 つのワークフローの起動の要求を確かめる"):
        assert result.returncode == 0, result.stdout + result.stderr
        assert json.loads(result.stdout.splitlines()[-1]) == {
            "statusCode": 200,
            "ssmTargets": ["AmazonSSM.GetParameters"],
            "dispatched": [
                "security-alerts.yml",
                "dependabot-prs.yml",
                "pecot-board-sync.yml",
                "issue-surface-drift.yml",
            ],
        }


@pytest.mark.parametrize("sdk", ["@aws-sdk/client-sqs", "@aws-sdk/client-ssm"])
@allure.title("デプロイパッケージの AWS SDK のバージョンは、package.json のバージョンと一致する")
def test_package_contains_the_sdk_version_in_package_json(tmp_path: Path, sdk: str) -> None:
    """`package-board-sync.sh` が作成したデプロイパッケージのテストです。ソースマップにある SQS と SSM の SDK のディレクトリのバージョンが、`tools/ci/package.json` の `dependencies` のバージョンと同じことを確認します。"""
    with given_step(f"package.json の dependencies に {sdk} のバージョンがある"):
        manifest = json.loads((_CI / "package.json").read_text(encoding="utf-8"))
        expected = manifest.get("dependencies", {}).get(sdk)
    with when_step("デプロイパッケージのソースマップから、SDK のディレクトリのバージョンを読む"):
        with zipfile.ZipFile(_build_package(tmp_path)) as archive:
            maps = [name for name in archive.namelist() if name.endswith(".map")]
            sources = [path for name in maps for path in json.loads(archive.read(name))["sources"]]
        packages = {
            match.group(1)
            for path in sources
            if (match := re.search(rf"/((?:tools/ci/)?node_modules/{sdk})/", path))
        }
        versions = [
            json.loads((_REPO_ROOT / path / "package.json").read_text(encoding="utf-8"))["version"]
            for path in packages
        ]

    with then_step("2 つのバージョンが一致することを確かめる"):
        assert expected is not None
        assert versions == [expected]


@allure.title("umask が 077 の環境で作成しても、デプロイパッケージのファイルの権限は 644 になる")
def test_package_files_are_readable_by_lambda(tmp_path: Path) -> None:
    """`umask 077` を設定して `package-board-sync.sh` を実行したときのテストです。Lambda がファイルを読み取れるように、デプロイパッケージのすべてのファイルの権限が 644 であることを確認します。"""
    with given_step("umask を 077 に設定してある"):
        umask = 0o077
    with when_step("デプロイパッケージを作成する"):
        with zipfile.ZipFile(_build_package(tmp_path, umask)) as archive:
            modes = {
                info.filename: oct(stat.S_IMODE(info.external_attr >> 16))
                for info in archive.infolist()
            }

    with then_step("すべてのファイルの権限が 644 であることを確かめる"):
        assert modes == {"handler.js": "0o644", "handler.js.map": "0o644"}


@allure.title("同じソースから作成したデプロイパッケージは、作成した環境が違っても同じ内容になる")
def test_package_is_reproducible(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """`package-board-sync.sh` を、時間帯と umask を変えて 2 回実行したときのテストです。Lambda の関数の不要な更新を防ぐため、2 つの zip の SHA-256 が一致することを確認します。"""
    with given_step("東京の時間帯で作成したデプロイパッケージがある"):
        monkeypatch.setenv("TZ", "Asia/Tokyo")
        first = _build_package(tmp_path).read_bytes()
    with when_step("UTC の時間帯と別の umask で、デプロイパッケージをもう一度作成する"):
        monkeypatch.setenv("TZ", "UTC")
        second = _build_package(tmp_path, 0o077).read_bytes()

    with then_step("2 つの内容が一致することを確かめる"):
        assert hashlib.sha256(first).hexdigest() == hashlib.sha256(second).hexdigest()


def _deploy_env(tmp_path: Path) -> dict[str, str]:
    """スタックがある AWS のテストダブルの環境変数。aws の呼び出しを aws.log に記録する。"""
    variables = _function_variables()
    return {
        "FAKE_AWS_STATE": str(tmp_path),
        "FAKE_STACK_PARAMS": "\t".join(_template()["Parameters"]),
        "FAKE_FUNCTION_ENV": json.dumps({"Variables": dict.fromkeys(variables, "x")}),
    }


_DEPLOY_ARGS = [
    "--profile",
    "pecot",
    "--repository-id",
    "1",
    "--security-alerts-client-id",
    "a",
    "--dependabot-prs-client-id",
    "b",
]


def _write_pnpm(tmp_path: Path, exit_code: int) -> dict[str, str]:
    """install だけを exit_code で終了させる pnpm のテストダブルを作成し、PATH の環境変数を返す。"""
    pnpm_dir = tmp_path / "pnpm-bin"
    pnpm_dir.mkdir()
    pnpm = pnpm_dir / "pnpm"
    pnpm.write_text(
        "#!/usr/bin/env bash\n"
        f'if [ "$1" = install ]; then exit {exit_code}; fi\n'
        f'exec "{shutil.which("pnpm")}" "$@"\n',
        encoding="utf-8",
    )
    pnpm.chmod(0o755)
    return {"PATH": f"{pnpm_dir}{os.pathsep}{os.environ['PATH']}"}


@allure.title("依存のインストールに失敗すると、deploy-board-sync.sh は AWS を変更せずに終了する")
def test_deploy_changes_nothing_when_install_fails(tmp_path: Path) -> None:
    """`pnpm install` が失敗する環境で `deploy-board-sync.sh` を実行したときのテストです。失敗で終了し、`aws` の呼び出しがスタックの参照だけであることを確認します。"""
    with given_step("install が失敗する pnpm と、スタックがある aws のテストダブルがある"):
        extra_env = _deploy_env(tmp_path) | _write_pnpm(tmp_path, 1)
    with when_step("deploy-board-sync.sh を動かす"):
        result = _run_deploy(
            tmp_path, _DEPLOY_ARGS, _PECOT_CONFIG, sts_error=None, extra_env=extra_env
        )

    with then_step("失敗で終了し、AWS を変更していないことを確かめる"):
        calls = set((tmp_path / "aws.log").read_text(encoding="utf-8").splitlines())
        assert (result.returncode != 0, calls) == (True, {"cloudformation describe-stacks"}), (
            result.stdout + result.stderr
        )


@allure.title(
    "関数の CodeSha256 が {code_sha256} の場合に、deploy-board-sync.sh は{outcome}で終了する"
)
@pytest.mark.parametrize(
    ("code_sha256", "outcome"),
    [("デプロイパッケージと同じ値", "成功"), ("別の値", "失敗")],
    ids=["same", "different"],
)
def test_deploy_compares_code_sha256(tmp_path: Path, code_sha256: str, outcome: str) -> None:
    """更新した関数の `CodeSha256` を、`deploy-board-sync.sh` がデプロイパッケージの SHA-256 と比べるテストです。同じ値なら成功で、別の値なら失敗で終了することを確認します。"""
    with given_step(f"更新した関数の CodeSha256 が{code_sha256}になる aws のテストダブルがある"):
        extra_env = _deploy_env(tmp_path) | _write_pnpm(tmp_path, 0)
        if outcome == "失敗":
            extra_env["FAKE_CODE_SHA256"] = "different"
    with when_step("deploy-board-sync.sh を動かす"):
        result = _run_deploy(
            tmp_path, _DEPLOY_ARGS, _PECOT_CONFIG, sts_error=None, extra_env=extra_env
        )

    with then_step(f"{outcome}で終了することを確かめる"):
        actual = (result.returncode, "CodeSha256" in result.stderr)
        assert actual == ((0, False) if outcome == "成功" else (1, True)), (
            result.stdout + result.stderr
        )
