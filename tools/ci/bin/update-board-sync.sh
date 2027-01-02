#!/usr/bin/env bash
# ボードを同期する Lambda のスタックを、デプロイパッケージとテンプレートの内容に更新する。deploy-board-sync.yml と deploy-board-sync.sh が実行する。
# 更新に失敗すると、CloudFormation が関数のコードと設定を更新前に戻し、終了コード 1 で終了する。
#
#   --package <zip>          package-board-sync.sh が作成したデプロイパッケージ。必須。
#   --profile <name>         AWS のプロファイル。省くと既定の認証情報を使用する。
#   --region <region>        既定は ap-southeast-2。
#   --parameter <名前=値>    テンプレートのパラメータ。何度でも指定できる。指定しないパラメータは、スタックの前回の値になる。
#   --stack <name>           スタックと関数の名前。既定は pecot-board-sync。
#   --template <file>        既定は templates/board-sync/template.yaml。
#   --bucket <name>          デプロイパッケージを保存する S3 のバケット。既定は pecot-deploy-board-sync-<アカウント>。
#   --service-role <arn>     CloudFormation のサービスロール。既定は pecot-deploy-board-sync-cfn。
set -euo pipefail

CI_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STACK="pecot-board-sync"
TEMPLATE="$CI_DIR/templates/board-sync/template.yaml"
REGION="ap-southeast-2"
PROFILE=""
PACKAGE=""
BUCKET=""
SERVICE_ROLE=""
PARAMETERS=()

die() {
    echo "ERROR: $*" >&2
    exit 1
}

while [ $# -gt 0 ]; do
    [ $# -ge 2 ] || die "$1 には値が要ります"
    case "$1" in
        --package) PACKAGE="$2" ;;
        --profile) PROFILE="$2" ;;
        --region) REGION="$2" ;;
        --parameter) PARAMETERS+=("$2") ;;
        --stack) STACK="$2" ;;
        --template) TEMPLATE="$2" ;;
        --bucket) BUCKET="$2" ;;
        --service-role) SERVICE_ROLE="$2" ;;
        *) die "未対応の引数: $1" ;;
    esac
    shift 2
done
[ -f "$PACKAGE" ] || die "デプロイパッケージがありません: $PACKAGE"

AWS=(aws --region "$REGION" --output json)
if [ -n "$PROFILE" ]; then
    AWS+=(--profile "$PROFILE")
fi

if [ -z "$BUCKET" ] || [ -z "$SERVICE_ROLE" ]; then
    ACCOUNT="$("${AWS[@]}" sts get-caller-identity | jq -er .Account)"
    BUCKET="${BUCKET:-pecot-deploy-board-sync-$ACCOUNT}"
    SERVICE_ROLE="${SERVICE_ROLE:-arn:aws:iam::$ACCOUNT:role/pecot-deploy-board-sync-cfn}"
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
# テンプレートの Code は、テンプレートと同じディレクトリの function.zip を指す。
cp "$TEMPLATE" "$WORK/template.yaml"
cp "$PACKAGE" "$WORK/function.zip"
"${AWS[@]}" cloudformation package --template-file "$WORK/template.yaml" \
    --s3-bucket "$BUCKET" --output-template-file "$WORK/packaged.yaml" >/dev/null

# 失敗したリソースと理由を表示する。この更新より前のイベントは表示しない。
show_failure() {
    local status
    "${AWS[@]}" cloudformation describe-stack-events --stack-name "$STACK" |
        jq -r --arg started "$STARTED" '.StackEvents[]
            | select(.Timestamp >= $started and (.ResourceStatus | endswith("_FAILED")))
            | "\(.LogicalResourceId): \(.ResourceStatus) \(.ResourceStatusReason // "")"' >&2 || true
    status="$("${AWS[@]}" cloudformation describe-stacks --stack-name "$STACK" | jq -r '.Stacks[0].StackStatus')" || return 0
    echo "スタック $STACK の状態: $status" >&2
    if [ "$status" = UPDATE_ROLLBACK_FAILED ]; then
        echo "更新前の内容に戻せていません。原因を解消してから、次を実行してください" >&2
        echo "  aws cloudformation continue-update-rollback --stack-name $STACK --region $REGION" >&2
    fi
}

STARTED="$(date -u +%Y-%m-%dT%H:%M:%S)"
DEPLOY=("${AWS[@]}" cloudformation deploy
    --stack-name "$STACK"
    --template-file "$WORK/packaged.yaml"
    --role-arn "$SERVICE_ROLE"
    --capabilities CAPABILITY_IAM
    --no-fail-on-empty-changeset)
if [ "${#PARAMETERS[@]}" -gt 0 ]; then
    DEPLOY+=(--parameter-overrides "${PARAMETERS[@]}")
fi
if ! "${DEPLOY[@]}"; then
    show_failure
    die "スタック $STACK を更新できませんでした"
fi

CONFIG="$("${AWS[@]}" lambda get-function-configuration --function-name "$STACK")"
CODE_SHA256="$(jq -r '.CodeSha256' <<<"$CONFIG")"
PACKAGE_SHA256="$(openssl dgst -sha256 -binary "$PACKAGE" | base64)"
[ "$CODE_SHA256" = "$PACKAGE_SHA256" ] ||
    die "関数の CodeSha256 がデプロイパッケージと異なります（期待 $PACKAGE_SHA256、実際 $CODE_SHA256）"

# kms:Decrypt を拒否された権限では、スタックが成功しても Lambda が環境変数を書き換えない。
ENV_ERROR="$(jq -r '.Environment.Error.ErrorCode // empty' <<<"$CONFIG")"
if [ -n "$ENV_ERROR" ]; then
    die "関数の環境変数を読めず、反映を確かめられません: $ENV_ERROR。実行したロールが、Lambda を通す kms:Decrypt を拒否していないかを確かめてください"
fi
EXPECTED_KEYS="$(sed -n '/^        Variables:$/,/^      [^ ]/p' "$TEMPLATE" |
    sed -n 's/^          \([A-Z_][A-Z0-9_]*\):.*$/\1/p')"
[ -n "$EXPECTED_KEYS" ] || die "$TEMPLATE から環境変数の名前を読めません"
MISSING="$(comm -23 <(sort <<<"$EXPECTED_KEYS") <(jq -r '.Environment.Variables // {} | keys[]' <<<"$CONFIG" | sort) | tr '\n' ' ')"
[ -z "$MISSING" ] || die "関数に環境変数が反映されていません: $MISSING"
for PARAMETER in "${PARAMETERS[@]}"; do
    [[ "$PARAMETER" == ConfigVersion=* ]] || continue
    GOT="$(jq -r '.Environment.Variables.CONFIG_VERSION // empty' <<<"$CONFIG")"
    [ "$GOT" = "${PARAMETER#*=}" ] || die "CONFIG_VERSION が反映されていません（期待 ${PARAMETER#*=}、実際 ${GOT:-なし}）"
done
echo "スタック $STACK を更新し、関数のコードと環境変数の反映を確かめました"
