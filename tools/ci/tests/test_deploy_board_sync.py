"""ボードを同期する Lambda の本番の更新（deploy-board-sync.yml）が使うスクリプトと、AWS の権限のテスト (#1957)。"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

import allure
import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-DEPLOY_BOARD_SYNC"), pytest.mark.component_integration]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_CI = _REPO_ROOT / "tools/ci"
_WORKFLOW = _REPO_ROOT / ".github/workflows/deploy-board-sync.yml"
_BOARD_SYNC_ROLES = {
    "arn:${AWS::Partition}:iam::${AWS::AccountId}:role/pecot-board-sync-Role-*",
    "arn:${AWS::Partition}:iam::${AWS::AccountId}:role/pecot-board-sync-SchedulerRole-*",
}


def _resources() -> dict[str, Any]:
    file = _CI / "templates/deploy-board-sync/template.yaml"
    return yaml.safe_load(file.read_text(encoding="utf-8"))["Resources"]


def _statements(role: str) -> list[dict[str, Any]]:
    policies = _resources()[role]["Properties"]["Policies"]
    return [s for policy in policies for s in policy["PolicyDocument"]["Statement"]]


def _as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else [value]


def _actions(statements: list[dict[str, Any]]) -> set[str]:
    return {action for s in statements for action in _as_list(s["Action"])}


def _run_with_double(
    tmp_path: Path, command: str, double: str, args: list[str], env: dict[str, str]
) -> subprocess.CompletedProcess[str]:
    """`command` のテストダブルを PATH の先頭に置いて、スクリプトを実行する。"""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / command).write_text(double, encoding="utf-8")
    (bin_dir / command).chmod(0o755)
    return run_attached(
        ["bash", *args],
        env={**os.environ, **env, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"},
        capture_output=True,
        text=True,
        check=False,
    )


@allure.title(
    "GitHub Actions のロールは、main だけを許可する Environment の job だけが引き受けられる"
)
def test_actions_role_trusts_only_the_environment() -> None:
    """GitHub Actions が引き受けるロールの、信頼ポリシーのテストです。OIDC の `sub` を、ワークフローの job `deploy` と同じ Environment の値との完全一致で制限していることを確認します。"""
    with given_step("ワークフローと、権限の template.yaml がある"):
        job = yaml.safe_load(_WORKFLOW.read_text(encoding="utf-8"))["jobs"]["deploy"]
    with when_step("ロールの信頼ポリシーの条件を読む"):
        document = _resources()["ActionsRole"]["Properties"]["AssumeRolePolicyDocument"]
        conditions = [s["Condition"] for s in document["Statement"]]

    with then_step("aud と sub を完全一致で制限していることを確かめる"):
        issuer = "token.actions.githubusercontent.com"
        assert conditions == [
            {
                "StringEquals": {
                    f"{issuer}:aud": "sts.amazonaws.com",
                    f"{issuer}:sub": {
                        "Fn::Sub": "${SubjectPrefix}:environment:" + job["environment"]
                    },
                }
            }
        ]


@allure.title("GitHub Actions のロールは、関数やロールを直接変更できない")
def test_actions_role_changes_resources_only_through_the_service_role() -> None:
    """GitHub Actions が引き受けるロールの権限のテストです。変更の操作が変更セットとデプロイパッケージの保存だけで、変更セットの作成と `iam:PassRole` の対象が、CloudFormation のサービスロールだけであることを確認します。"""
    with given_step("権限の template.yaml がある"):
        service_role = {"Fn::GetAtt": ["ServiceRole", "Arn"]}
    with when_step("ロールの権限を読む"):
        statements = _statements("ActionsRole")

    with then_step("許可した操作の一覧を確かめる"):
        assert _actions(statements) == {
            "cloudformation:DescribeStacks",
            "cloudformation:DescribeStackEvents",
            "cloudformation:GetTemplateSummary",
            "cloudformation:DescribeChangeSet",
            "cloudformation:CreateChangeSet",
            "cloudformation:ExecuteChangeSet",
            "iam:PassRole",
            "lambda:GetFunctionConfiguration",
            "s3:ListBucket",
            "s3:GetObject",
            "s3:PutObject",
            "s3:AbortMultipartUpload",
        }
    with then_step("変更セットの作成とロールを渡す操作が、サービスロールに限られることを確かめる"):
        by_action = {s["Action"]: s for s in statements if isinstance(s["Action"], str)}
        create = by_action["cloudformation:CreateChangeSet"]["Condition"]
        assert create == {"StringEquals": {"cloudformation:RoleArn": service_role}}
        pass_role = by_action["iam:PassRole"]
        assert pass_role["Resource"] == service_role
        assert pass_role["Condition"] == {
            "StringEquals": {"iam:PassedToService": "cloudformation.amazonaws.com"}
        }


@allure.title("サービスロールは、権限境界を設定した Lambda のロールだけを作成・変更できる")
def test_service_role_keeps_the_permissions_boundary() -> None:
    """CloudFormation のサービスロールの、IAM の権限のテストです。対象が Lambda と Scheduler のロールだけで、権限を変更する操作に権限境界の条件があることを確認します。権限境界を削除する操作を許可していないことも確認します。"""
    with given_step("権限の template.yaml がある"):
        permission_changes = {
            "iam:CreateRole",
            "iam:PutRolePolicy",
            "iam:DeleteRolePolicy",
            "iam:PutRolePermissionsBoundary",
        }
    with when_step("サービスロールから、IAM の権限を集める"):
        statements = [
            s for s in _statements("ServiceRole") if any("iam:" in a for a in _actions([s]))
        ]

    with then_step("対象が Lambda と Scheduler のロールだけであることを確かめる"):
        targets = {r["Fn::Sub"] for s in statements for r in _as_list(s["Resource"])}
        assert targets == _BOARD_SYNC_ROLES
    with then_step("権限を変更する操作に、権限境界の条件があることを確かめる"):
        changing = [s for s in statements if _actions([s]) & permission_changes]
        assert _actions(changing) == permission_changes
        boundary = "arn:${AWS::Partition}:iam::${AWS::AccountId}:policy/pecot-board-sync-boundary"
        assert [s["Condition"] for s in changing] == [
            {"StringEquals": {"iam:PermissionsBoundary": {"Fn::Sub": boundary}}}
        ]
    with then_step("権限境界とポリシーの付け外しを許可していないことを確かめる"):
        actions = _actions(statements)
        assert not [a for a in actions if "*" in a or "AttachRolePolicy" in a]
        assert "iam:DeleteRolePermissionsBoundary" not in actions


@allure.title("スクリプトが使うバケットとサービスロールの名前は、template の名前と一致する")
def test_script_names_match_the_template() -> None:
    """`update-board-sync.sh` の既定のバケットとサービスロールの名前のテストです。権限の `template.yaml` が作成する名前と、エージェントのロールのポリシーが許可する名前の両方と一致することを確認します。"""
    with given_step("update-board-sync.sh と、エージェントのロールのポリシーがある"):
        script = (_CI / "bin/update-board-sync.sh").read_text(encoding="utf-8")
        policy = (_CI / "templates/board-sync/agent-role-policy.json").read_text(encoding="utf-8")
    with when_step("template からバケットとサービスロールの名前を読む"):
        resources = _resources()
        bucket = resources["Bucket"]["Properties"]["BucketName"]["Fn::Sub"]
        role = resources["ServiceRole"]["Properties"]["RoleName"]

    with then_step("スクリプトとポリシーに同じ名前があることを確かめる"):
        assert bucket.replace("${AWS::AccountId}", "$ACCOUNT") + "}" in script
        assert f":role/{role}}}" in script
        assert f'"arn:aws:s3:::{bucket.replace("${AWS::AccountId}", "<ACCOUNT_ID>")}"' in policy
        assert f'"arn:aws:iam::<ACCOUNT_ID>:role/{role}"' in policy


_FAILING_AWS = """#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
if "package" in args:
    sys.exit(0)
if "deploy" in args:
    print("Failed to create/update the stack", file=sys.stderr)
    sys.exit(255)
if "describe-stack-events" in args:
    failed = {"LogicalResourceId": "Function", "ResourceStatus": "UPDATE_FAILED"}
    print(json.dumps({"StackEvents": [
        {**failed, "Timestamp": "2999-01-01T00:00:00Z", "ResourceStatusReason": "current reason"},
        {**failed, "Timestamp": "2000-01-01T00:00:00Z", "ResourceStatusReason": "previous reason"},
    ]}))
if "describe-stacks" in args:
    print(json.dumps({"Stacks": [{"StackStatus": os.environ["FAKE_STACK_STATUS"]}]}))
"""


@allure.title("更新に失敗したスタックの状態が {status} の場合に、復旧のコマンドを{guidance}")
@pytest.mark.parametrize(
    ("status", "guidance"),
    [("UPDATE_ROLLBACK_FAILED", "案内する"), ("UPDATE_ROLLBACK_COMPLETE", "案内しない")],
    ids=["rollback-failed", "rollback-complete"],
)
def test_update_guides_recovery_when_rollback_fails(
    tmp_path: Path, status: str, guidance: str
) -> None:
    """スタックの更新に失敗したときの、`update-board-sync.sh` の出力のテストです。終了コード 1 で終わり、今回の失敗の理由だけを表示することを確認します。更新前の内容に戻せなかった場合だけ、`continue-update-rollback` を案内することも確認します。"""
    with given_step(f"更新に失敗し、スタックの状態が {status} になる aws のテストダブルがある"):
        package = tmp_path / "function.zip"
        package.write_bytes(b"zip")
        args = ["--package", str(package), "--bucket", "bucket", "--service-role", "role"]
    with when_step("update-board-sync.sh を実行する"):
        result = _run_with_double(
            tmp_path,
            "aws",
            _FAILING_AWS,
            [str(_CI / "bin/update-board-sync.sh"), *args],
            {"FAKE_STACK_STATUS": status},
        )

    with then_step("終了コード 1 と、今回の失敗の理由を確かめる"):
        assert result.returncode == 1, result.stdout + result.stderr
        assert "Function: UPDATE_FAILED current reason" in result.stderr
        assert "previous reason" not in result.stderr
    with then_step("復旧のコマンドの案内を確かめる"):
        assert ("continue-update-rollback" in result.stderr) == (guidance == "案内する")


_RECORDING_GH = """#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
if "-X" in args:
    with open(os.environ["FAKE_GH_LOG"], "w", encoding="utf-8") as log:
        json.dump({"path": args[1], "body": json.load(sys.stdin)}, log)
"""


@allure.title("本番の更新が時間切れで取り消されても、失敗の Issue を作成する")
def test_cancelled_deployment_is_notified(tmp_path: Path) -> None:
    """job の結果が `cancelled` のときの、`notify-board-sync-deploy.sh` のテストです。制限時間を超えた job の結果は `failure` にならないため、`cancelled` でも、管理者を担当者にした Issue を作成することを確認します。"""
    with given_step("開いている Issue が無い GitHub のテストダブルがある"):
        log = tmp_path / "gh.json"
    with when_step("取り消された結果を渡して、notify-board-sync-deploy.sh を実行する"):
        result = _run_with_double(
            tmp_path,
            "gh",
            _RECORDING_GH,
            [str(_CI / "bin/notify-board-sync-deploy.sh")],
            {
                "FAKE_GH_LOG": str(log),
                "GITHUB_REPOSITORY": "example/repo",
                "DEPLOY_RESULT": "cancelled",
                "RUN_URL": "https://example.com/run",
                "ASSIGNEE": "octocat",
            },
        )

    with then_step("実行の URL と担当者を記載した Issue の作成を確かめる"):
        assert result.returncode == 0, result.stdout + result.stderr
        request = json.loads(log.read_text(encoding="utf-8"))
        assert request["path"] == "repos/example/repo/issues"
        assert request["body"]["assignees"] == ["octocat"]
        assert "https://example.com/run" in request["body"]["body"]


# Issue 7 は閉じているが、開いている Issue の一覧にまだ表示される
_STALE_LIST_GH = (
    _RECORDING_GH
    + """
elif args[1].endswith("/issues/7"):
    print("closed")
else:
    print(7)
"""
)


@allure.title("閉じた直後の Issue が一覧に残っていても、失敗の Issue を新しく作成する")
def test_closed_issue_in_stale_list_is_ignored(tmp_path: Path) -> None:
    """閉じた Issue が一覧に残るときの、`notify-board-sync-deploy.sh` のテストです。GitHub の一覧は数秒遅れて更新されます。閉じた Issue にコメントすると、管理者が失敗に気付けません。そのため、新しい Issue を作成することを確認します。"""
    with given_step("閉じた Issue が、開いている Issue の一覧に残っている"):
        log = tmp_path / "gh.json"
    with when_step("失敗の結果を渡して、notify-board-sync-deploy.sh を実行する"):
        result = _run_with_double(
            tmp_path,
            "gh",
            _STALE_LIST_GH,
            [str(_CI / "bin/notify-board-sync-deploy.sh")],
            {
                "FAKE_GH_LOG": str(log),
                "GITHUB_REPOSITORY": "example/repo",
                "DEPLOY_RESULT": "failure",
                "RUN_URL": "https://example.com/run",
                "ASSIGNEE": "octocat",
            },
        )

    with then_step("閉じた Issue へのコメントではなく、Issue の作成を確かめる"):
        assert result.returncode == 0, result.stdout + result.stderr
        request = json.loads(log.read_text(encoding="utf-8"))
        assert request["path"] == "repos/example/repo/issues"


@allure.title("本番に反映するファイルを変更すると、ワークフローが起動する")
def test_workflow_watches_every_deployed_file() -> None:
    """`deploy-board-sync.yml` の `paths` のテストです。デプロイパッケージ・テンプレート・更新のスクリプトのどれかを変更した場合に起動するように、対象のファイルがすべてあり、実在することを確認します。"""
    with given_step("deploy-board-sync.yml がある"):
        workflow = yaml.safe_load(_WORKFLOW.read_text(encoding="utf-8"))
    with when_step("push の paths を読む"):
        paths = workflow[True]["push"]["paths"]

    with then_step("対象のファイルの一覧と、ファイルの実在を確かめる"):
        assert set(paths) == {
            "tools/ci/src/board-sync/**",
            "tools/ci/templates/board-sync/template.yaml",
            "tools/ci/bin/package-board-sync.sh",
            "tools/ci/bin/update-board-sync.sh",
            "tools/ci/package.json",
            "pnpm-lock.yaml",
            ".github/workflows/deploy-board-sync.yml",
        }
        assert [p for p in paths if not (_REPO_ROOT / p.removesuffix("/**")).exists()] == []
