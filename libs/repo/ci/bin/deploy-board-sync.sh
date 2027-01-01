#!/usr/bin/env bash
# webhook と Scheduler を受ける Lambda（#175）を、CloudFormation で作り、デプロイパッケージを載せる。
# @aws-sdk/client-ssm を更新する PR のマージの後にも実行する。実行するまで、本番の SDK は更新されない。
#
#   --profile <name>                       AWS のプロファイル。省くと既定のプロファイルを使う。
#   --region <region>                      既定は ap-southeast-2。
#   --security-alerts-installation-id <id> security-alerts の App の installation id。スタックに前回の値が無いときは必須。あれば省ける。
#   --dependabot-prs-installation-id <id>  dependabot-prs の App の installation id。扱いは同上。
#   --scheduler-installation-id <id>       scheduler の App の installation id。扱いは同上。
#   --security-alerts-client-id <id>       security-alerts の App の Client ID。省くと変数 PECOT_SECURITY_ALERTS_APP_CLIENT_ID を gh で読む。
#   --dependabot-prs-client-id <id>        dependabot-prs の App の Client ID。省くと変数 PECOT_DEPENDABOT_PRS_APP_CLIENT_ID を gh で読む。
#   --scheduler-client-id <id>             scheduler の App の Client ID。スタックに前回の値が無いときは必須（Actions の変数には置かない）。
#   --repository-id <id>                   pecot の repository id。省くと gh api で読む。
#   --put-secrets <security-alerts|dependabot-prs|scheduler> <keyfile>
#                                          指定した App の秘密鍵のファイルを SSM に書く。scheduler 以外は、webhook の secret を標準入力から読む。
#                                          App ごとに 1 回ずつ指定する。1 回の実行に何度でも付けられる。
#   --rotate                               CONFIG_VERSION を上げ、温まった実行環境を入れ替える。
set -euo pipefail

STACK="pecot-board-sync"
FUNCTION="pecot-board-sync"
REPO="pecotcraft/pecot"
SSM_PREFIX="/pecot/board-sync"
RESERVED_CONCURRENCY=5
REGION="ap-southeast-2"
PROFILE=""
SECURITY_ALERTS_INSTALLATION_ID=""
DEPENDABOT_INSTALLATION_ID=""
SCHEDULER_INSTALLATION_ID=""
SECURITY_ALERTS_CLIENT_ID=""
DEPENDABOT_CLIENT_ID=""
SCHEDULER_CLIENT_ID=""
REPOSITORY_ID=""
PUT_APPS=()
KEY_FILES=()
ROTATE=false
SCRATCH=""

usage() {
    sed -n '2,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

die() {
    echo "ERROR: $*" >&2
    exit 1
}

while [ $# -gt 0 ]; do
    case "$1" in
        -h | --help)
            usage
            exit 0
            ;;
        --profile | --region | --security-alerts-installation-id | --dependabot-prs-installation-id | --scheduler-installation-id | --security-alerts-client-id | --dependabot-prs-client-id | --scheduler-client-id | --repository-id)
            { [ $# -ge 2 ] && [[ "$2" != --* ]]; } || die "$1 には値が要ります"
            case "$1" in
                --profile) PROFILE="$2" ;;
                --region) REGION="$2" ;;
                --security-alerts-installation-id) SECURITY_ALERTS_INSTALLATION_ID="$2" ;;
                --dependabot-prs-installation-id) DEPENDABOT_INSTALLATION_ID="$2" ;;
                --scheduler-installation-id) SCHEDULER_INSTALLATION_ID="$2" ;;
                --security-alerts-client-id) SECURITY_ALERTS_CLIENT_ID="$2" ;;
                --dependabot-prs-client-id) DEPENDABOT_CLIENT_ID="$2" ;;
                --scheduler-client-id) SCHEDULER_CLIENT_ID="$2" ;;
                --repository-id) REPOSITORY_ID="$2" ;;
            esac
            shift 2
            ;;
        --put-secrets)
            { [ $# -ge 3 ] && [[ "$2" != --* ]] && [[ "$3" != --* ]]; } || die "--put-secrets には <security-alerts|dependabot-prs|scheduler> と鍵のファイルが要ります"
            PUT_APPS+=("$2")
            KEY_FILES+=("$3")
            shift 3
            ;;
        --rotate)
            ROTATE=true
            shift
            ;;
        *) die "未対応の引数: $1 (--help で使用可能な引数を表示)" ;;
    esac
done

for ID in "$SECURITY_ALERTS_INSTALLATION_ID" "$DEPENDABOT_INSTALLATION_ID" "$SCHEDULER_INSTALLATION_ID"; do
    if [ -n "$ID" ] && ! [[ "$ID" =~ ^[0-9]+$ ]]; then
        die "installation id は数字だけです: $ID"
    fi
done
for i in "${!PUT_APPS[@]}"; do
    case "${PUT_APPS[$i]}" in
        security-alerts | dependabot-prs | scheduler) ;;
        *) die "--put-secrets の App は security-alerts・dependabot-prs・scheduler のどれかです: ${PUT_APPS[$i]}" ;;
    esac
    [ -r "${KEY_FILES[$i]}" ] || die "--put-secrets の鍵のファイルを読めません: ${KEY_FILES[$i]}"
done

CI_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEMPLATE="$CI_DIR/templates/board-sync/template.yaml"

AWS=(aws --region "$REGION")
if [ -n "$PROFILE" ]; then
    AWS+=(--profile "$PROFILE")
fi

# aws login でログインし直すプロファイルを出す。ロールのプロファイルは source_profile をたどる。
# aws login で直らないプロファイル（SSO・アクセスキーなど）では何も出さずに 1 を返す。
login_profile() {
    local name="${PROFILE:-${AWS_PROFILE:-${AWS_DEFAULT_PROFILE:-default}}}" next
    local profiles
    # --profile が無いと、環境変数の鍵が設定のプロファイルより先に使われ、aws login では直らない。
    if [ -z "$PROFILE" ] && [ -n "${AWS_ACCESS_KEY_ID:-}" ]; then
        return 1
    fi
    profiles="$(aws configure list-profiles 2>/dev/null || true)"
    for _ in 1 2 3 4 5; do
        if ! grep -qxF -- "$name" <<<"$profiles"; then
            # 設定に無いプロファイルは、aws login が作る。
            printf '%s\n' "$name"
            return 0
        fi
        next="$(aws configure get source_profile --profile "$name" 2>/dev/null || true)"
        [ -n "$next" ] || break
        name="$next"
    done
    [ -n "$(aws configure get login_session --profile "$name" 2>/dev/null || true)" ] || return 1
    printf '%s\n' "$name"
}

# 書き込みより前で、認証情報を得られるかを確かめる。aws の文が案内する aws login をそのまま打っても通らないので、打てる形を最後に示す。
if ! STS_ERROR="$("${AWS[@]}" sts get-caller-identity 2>&1 >/dev/null)"; then
    printf '%s\n' "$STS_ERROR" >&2
    if LOGIN_PROFILE="$(login_profile)"; then
        echo "ERROR: AWS の認証情報を得られません。ログインが切れていれば、別の端末で次を打ってから、打ち直してください" >&2
        echo "  aws login --remote --profile $LOGIN_PROFILE --region $REGION" >&2
        exit 1
    fi
    die "AWS の認証情報を得られません"
fi

# SSM へ書く前、gh の値とスタックの有無を済ませる。途中で止まっても、SSM だけが変わった状態を残さない。
if [ -z "$SECURITY_ALERTS_CLIENT_ID" ]; then
    SECURITY_ALERTS_CLIENT_ID="$(gh variable get PECOT_SECURITY_ALERTS_APP_CLIENT_ID --org "${REPO%%/*}")"
fi
if [ -z "$DEPENDABOT_CLIENT_ID" ]; then
    DEPENDABOT_CLIENT_ID="$(gh variable get PECOT_DEPENDABOT_PRS_APP_CLIENT_ID --org "${REPO%%/*}")"
fi
if [ -z "$REPOSITORY_ID" ]; then
    REPOSITORY_ID="$(gh api "repos/$REPO" --jq .id)"
fi
[ -n "$SECURITY_ALERTS_CLIENT_ID" ] || die "security-alerts の App の Client ID が空です。--security-alerts-client-id で渡すか、変数 PECOT_SECURITY_ALERTS_APP_CLIENT_ID を置きます"
[ -n "$DEPENDABOT_CLIENT_ID" ] || die "dependabot-prs の App の Client ID が空です。--dependabot-prs-client-id で渡すか、変数 PECOT_DEPENDABOT_PRS_APP_CLIENT_ID を置きます"
[ -n "$REPOSITORY_ID" ] || die "repository id が空です（--repository-id か gh api）"

# 引数で渡さない値は、スタックの前回の値を使う。スタックに無いパラメータが残るときは、ここで止める。
STACK_PARAMS=""
if "${AWS[@]}" cloudformation describe-stacks --stack-name "$STACK" >/dev/null 2>&1; then
    STACK_PARAMS="$("${AWS[@]}" cloudformation describe-stacks --stack-name "$STACK" \
        --query 'Stacks[0].Parameters[].ParameterKey' --output text | tr '\t' '\n')"
fi
require_param() {
    local value="$1" key="$2" flag="$3"
    if [ -z "$value" ] && ! grep -qxF -- "$key" <<<"$STACK_PARAMS"; then
        die "スタックに $key の前回の値が無いので、$flag が要ります"
    fi
}
require_param "$SECURITY_ALERTS_INSTALLATION_ID" SecurityAlertsAppInstallationId --security-alerts-installation-id
require_param "$DEPENDABOT_INSTALLATION_ID" DependabotPrsAppInstallationId --dependabot-prs-installation-id
require_param "$SCHEDULER_INSTALLATION_ID" SchedulerAppInstallationId --scheduler-installation-id
require_param "$SCHEDULER_CLIENT_ID" SchedulerAppClientId --scheduler-client-id

# AWS を変更する前に、依存を package.json のバージョンにそろえ、デプロイパッケージを作成する。
(cd "$CI_DIR/../../.." && bash "$CI_DIR/bin/run-pnpm.sh" install --frozen-lockfile)

umask 077
SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT
PACKAGE="$SCRATCH/function.zip"
bash "$CI_DIR/bin/package-board-sync.sh" "$PACKAGE"

# 1. webhook を受ける App の secret を、SSM へ書く前にすべて読む。途中で止まっても、一部の App だけを書いた状態を残さない。
for PUT_APP in "${PUT_APPS[@]}"; do
    [ "$PUT_APP" != scheduler ] || continue
    printf '%s の webhook の secret を入力してください（表示されません）: ' "$PUT_APP" >&2
    IFS= read -rs WEBHOOK_SECRET || die "webhook の secret を読めません"
    echo >&2
    [ -n "$WEBHOOK_SECRET" ] || die "webhook の secret が空です"
    printf '%s' "$WEBHOOK_SECRET" >"$SCRATCH/secret-$PUT_APP"
    unset WEBHOOK_SECRET
done

# 2. SSM に指定した App の鍵（と、webhook を受ける App の secret）を書く。secret は引数に出さず、一時ファイルの file:// で渡す。
for i in "${!PUT_APPS[@]}"; do
    PUT_APP="${PUT_APPS[$i]}"
    KEY_PARAM="$SSM_PREFIX/$PUT_APP/app-private-key"
    "${AWS[@]}" ssm put-parameter --name "$KEY_PARAM" --type SecureString --overwrite \
        --value "file://${KEY_FILES[$i]}" >/dev/null
    if [ "$PUT_APP" != scheduler ]; then
        "${AWS[@]}" ssm put-parameter --name "$SSM_PREFIX/$PUT_APP/webhook-secret" --type SecureString --overwrite \
            --value "file://$SCRATCH/secret-$PUT_APP" >/dev/null
        echo "SSM に $PUT_APP の鍵と webhook の secret を書きました"
    else
        echo "SSM に $PUT_APP の鍵を書きました"
    fi
done

# 3. スタックを作る・更新する。
OVERRIDES=("SecurityAlertsAppClientId=$SECURITY_ALERTS_CLIENT_ID" "DependabotPrsAppClientId=$DEPENDABOT_CLIENT_ID" "GitHubRepositoryId=$REPOSITORY_ID")
if [ -n "$SECURITY_ALERTS_INSTALLATION_ID" ]; then
    OVERRIDES+=("SecurityAlertsAppInstallationId=$SECURITY_ALERTS_INSTALLATION_ID")
fi
if [ -n "$DEPENDABOT_INSTALLATION_ID" ]; then
    OVERRIDES+=("DependabotPrsAppInstallationId=$DEPENDABOT_INSTALLATION_ID")
fi
if [ -n "$SCHEDULER_INSTALLATION_ID" ]; then
    OVERRIDES+=("SchedulerAppInstallationId=$SCHEDULER_INSTALLATION_ID")
fi
if [ -n "$SCHEDULER_CLIENT_ID" ]; then
    OVERRIDES+=("SchedulerAppClientId=$SCHEDULER_CLIENT_ID")
fi
if [ "$ROTATE" = true ]; then
    OVERRIDES+=("ConfigVersion=$(date +%s)")
fi

"${AWS[@]}" cloudformation deploy \
    --stack-name "$STACK" \
    --template-file "$TEMPLATE" \
    --capabilities CAPABILITY_IAM \
    --no-fail-on-empty-changeset \
    --parameter-overrides "${OVERRIDES[@]}"

# kms:Decrypt を拒否された権限では、スタックが成功しても Lambda が環境変数を書き換えない。
ENV_JSON="$("${AWS[@]}" lambda get-function-configuration --function-name "$FUNCTION" \
    --query 'Environment' --output json)"
ENV_ERROR="$(jq -r '.Error.ErrorCode // empty' <<<"$ENV_JSON")"
if [ -n "$ENV_ERROR" ]; then
    die "関数の環境変数を読めず、反映を確かめられません: $ENV_ERROR。打ったロールが、Lambda を通す kms:Decrypt を拒否していないかを確かめてください"
fi
EXPECTED_KEYS="$(sed -n '/^        Variables:$/,/^      [^ ]/p' "$TEMPLATE" |
    sed -n 's/^          \([A-Z_][A-Z0-9_]*\):$/\1/p')"
[ -n "$EXPECTED_KEYS" ] || die "template.yaml から環境変数の名前を読めません"
MISSING="$(comm -23 <(sort <<<"$EXPECTED_KEYS") <(jq -r '.Variables // {} | keys[]' <<<"$ENV_JSON" | sort) | tr '\n' ' ')"
[ -z "$MISSING" ] || die "関数に環境変数が反映されていません: $MISSING"
if [ "$ROTATE" = true ]; then
    WANT="$(printf '%s\n' "${OVERRIDES[@]}" | sed -n 's/^ConfigVersion=//p')"
    GOT="$(jq -r '.Variables.CONFIG_VERSION // empty' <<<"$ENV_JSON")"
    [ "$GOT" = "$WANT" ] || die "CONFIG_VERSION が反映されていません（期待 $WANT、実際 ${GOT:-なし}）"
fi
echo "関数の環境変数の反映を確かめました"

# 4. デプロイパッケージを載せ、関数のコードが同じものになったかを確かめる。
"${AWS[@]}" lambda update-function-code --function-name "$FUNCTION" \
    --zip-file "fileb://$PACKAGE" >/dev/null
"${AWS[@]}" lambda wait function-updated --function-name "$FUNCTION"
CODE_SHA256="$("${AWS[@]}" lambda get-function-configuration --function-name "$FUNCTION" \
    --query CodeSha256 --output text)"
PACKAGE_SHA256="$(openssl dgst -sha256 -binary "$PACKAGE" | base64)"
[ "$CODE_SHA256" = "$PACKAGE_SHA256" ] ||
    die "関数の CodeSha256 がデプロイパッケージと異なります（期待 $PACKAGE_SHA256、実際 $CODE_SHA256）"
echo "デプロイパッケージを載せました"

# 5. 同時実行の予約。アカウントは予約していない枠を 100 以上残す必要がある。
UNRESERVED="$("${AWS[@]}" lambda get-account-settings \
    --query 'AccountLimit.UnreservedConcurrentExecutions' --output text)"
if ! [[ "$UNRESERVED" =~ ^[0-9]+$ ]]; then
    echo "WARN: 予約していない同時実行の枠を読めず（${UNRESERVED}）、予約を飛ばします。" >&2
elif [ "$UNRESERVED" -ge $((100 + RESERVED_CONCURRENCY)) ]; then
    "${AWS[@]}" lambda put-function-concurrency --function-name "$FUNCTION" \
        --reserved-concurrent-executions "$RESERVED_CONCURRENCY" >/dev/null
    echo "同時実行の予約を ${RESERVED_CONCURRENCY} に置きました"
else
    echo "WARN: 予約していない同時実行の枠が ${UNRESERVED} で、予約を置けません。" >&2
    echo "上限が上がったら、このスクリプトを打ち直してください" >&2
fi

# 6. webhook を受ける App の URL を表示する（function URL は末尾が /）。scheduler は webhook を受けない。
URL="$("${AWS[@]}" cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='FunctionUrl'].OutputValue" --output text)"
echo "security-alerts の App の Webhook URL: ${URL}security-alerts"
echo "dependabot-prs の App の Webhook URL: ${URL}dependabot-prs"
