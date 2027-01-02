#!/usr/bin/env bash
# bats の report formatter。拡張 TAP のストリームを読み、@test ごとの Allure の結果を 1 行の JSON で stdout に出す。
# stdout は bats が --output の report.log に書き、run.sh が結果のファイルに分ける。

_FMT_ROOT="$(cd -P "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd -P)"
# shellcheck source=../allure-result.sh
. "$_FMT_ROOT/tools/ci/src/test_report/allure-result.sh"
# shellcheck source=/dev/null
. "$BATS_ROOT/$BATS_LIBDIR/bats-core/formatter.bash"

suite_rel=""
suite_layer=""
suite_feature=""
begun_index=""
begun_ms=""
description=""
severity=""
attachments=""
step_starts=()
step_names=()
pending=""
pending_status=""
pending_title=""
pending_message=""
pending_start=""
pending_stop=""
pending_description=""
pending_severity=""
pending_attachments=""
pending_lines=()
pending_step_starts=()
pending_step_names=()

# 説明の欄に入れるコメント。helpers.bash の explains が fd 3 に書く。
_DESCRIPTION_PREFIX="pecot-description: "
# 重大度の段階。pecot-bats の severity が fd 3 に書く。
_SEVERITY_PREFIX="pecot-severity: "
# 添付。pecot-bats の run_attached・read_output・attach_file が「<ファイル名> <型> <名前>」を fd 3 に書く。
_ATTACHMENT_PREFIX="pecot-attachment: "
# Given・When・Then の step。pecot-bats の given_step などが「<開始のミリ秒> <名前>」を fd 3 に書く。
_STEP_PREFIX="pecot-step: "

_finish() { # <status> <題> <理由>
    local now
    now="$(allure_result_now_ms)"
    pending=1
    pending_status="$1"
    pending_title="$2"
    pending_message="$3"
    pending_stop="$now"
    if [ -n "${BATS_FORMATTER_TEST_DURATION:-}" ]; then
        pending_start=$((now - BATS_FORMATTER_TEST_DURATION))
    else
        pending_start="${begun_ms:-$now}"
    fi
    # fd 3 の行はテストの後に届くので、逆算した start が最初の step より後になることがある。
    if [ "${#step_starts[@]}" -gt 0 ] && [ "${step_starts[0]}" -lt "$pending_start" ]; then
        pending_start="${step_starts[0]}"
    fi
    pending_description="$description"
    pending_severity="$severity"
    pending_attachments="$attachments"
    pending_lines=()
    pending_step_starts=("${step_starts[@]}")
    pending_step_names=("${step_names[@]}")
    begun_index=""
    description=""
    severity=""
    attachments=""
    step_starts=()
    step_names=()
}

# 各 step は次の step の開始かテストの終わりまで。テストが failed・broken なら最後の step を同じ状態にし、_flush の理由と trace を付ける。
_steps_json() {
    local count="${#pending_step_starts[@]}" i stop status reason json=""
    for ((i = 0; i < count; i++)); do
        stop="$pending_stop"
        status=passed
        reason=()
        if [ "$((i + 1))" -lt "$count" ]; then
            stop="${pending_step_starts[i + 1]}"
        elif [ "$pending_status" = failed ] || [ "$pending_status" = broken ]; then
            status="$pending_status"
            reason=("$message" "$trace")
        fi
        json+="${json:+,}$(allure_result_step "${pending_step_names[i]}" "$status" "${pending_step_starts[i]}" "$stop" "${reason[@]}")"
    done
    printf '%s' "$json"
}

# not ok の後のコメントから、bats-assert の見出し（-- … --）か、落ちたコマンドの行を理由にする。
_failure_message() {
    local line first=""
    for line in "${pending_lines[@]}"; do
        if [[ "$line" =~ ^--\ (.+)\ --$ ]]; then
            printf '%s' "${BASH_REMATCH[1]}"
            return
        fi
    done
    for line in "${pending_lines[@]}"; do
        [ -n "$first" ] || first="$line"
        if [[ "$line" == *"' failed"* ]]; then
            line="${line#"${line%%[![:space:]]*}"}"
            printf '%s' "$line"
            return
        fi
    done
    printf '%s' "$first"
}

# bats-assert の「expected : 値」の 1 行の形と、「expected (N lines):」の後に 2 字下げで続く形を読む。
_assert_value() { # <キー>
    local key="$1" line value="" reading=""
    for line in "${pending_lines[@]}"; do
        if [ -n "$reading" ]; then
            if [[ "$line" == "  "* ]]; then
                value+="${value:+$'\n'}${line#  }"
                continue
            fi
            break
        fi
        if [[ "$line" =~ ^${key}\ +:\ (.*)$ ]]; then
            printf '%s' "${BASH_REMATCH[1]}"
            return 0
        fi
        if [[ "$line" =~ ^${key}\ \([0-9]+\ lines\):$ ]]; then
            reading=1
        fi
    done
    [ -n "$reading" ] || return 1
    printf '%s' "$value"
}

_flush() {
    [ -n "$pending" ] || return 0
    pending=""
    local message="$pending_message" trace="" line expected actual
    for line in "${pending_lines[@]}"; do
        trace+="${trace:+$'\n'}$line"
    done
    if [ "$pending_status" = failed ] && [ -z "$message" ]; then
        message="$(_failure_message)"
    fi
    local compared=()
    if expected="$(_assert_value expected)" && actual="$(_assert_value actual)"; then
        compared=("$expected" "$actual")
    fi
    allure_result_write - "$suite_rel" bats "$pending_status" "$pending_title" "$message" \
        "$pending_start" "$pending_stop" "$pending_description" "$trace" "$suite_layer" "$suite_feature" "$pending_severity" "$pending_attachments" \
        "$(_steps_json)" "${compared[@]}"
    if [ "$pending_status" = passed ] && [ -z "$pending_description" ]; then
        printf 'missing-description: %s: %s\n' "$suite_rel" "$pending_title"
    fi
}

_add_attachment() { # <ファイル名> <型> <名前>
    local source="${1%% *}" rest="${1#* }"
    local type="${rest%% *}" name="${rest#* }"
    attachments+="${attachments:+,}$(allure_result_attachment "$name" "$source" "$type")"
}

bats_tap_stream_plan() { :; }

bats_tap_stream_suite() {
    _flush
    suite_rel="$(allure_result_relpath "$1" "$_FMT_ROOT")"
    suite_layer="$(allure_result_layer "$suite_rel" "$_FMT_ROOT")"
    suite_feature="$(allure_result_feature "$1")"
}

bats_tap_stream_begin() {
    _flush
    begun_index="$1"
    begun_ms="$(allure_result_now_ms)"
    description=""
    severity=""
    attachments=""
    step_starts=()
    step_names=()
}

bats_tap_stream_ok() {
    _flush
    _finish passed "$2" ""
}

# begin の無い not ok は、setup_file・teardown_file・setup_suite などのファイルの単位の失敗。
bats_tap_stream_not_ok() {
    _flush
    local status=failed message=""
    if [ "$begun_index" != "$1" ]; then
        status=broken
        begun_ms=""
    fi
    if [ -n "${BATS_FORMATTER_TEST_TIMEOUT:-}" ]; then
        status=broken
        message="${BATS_FORMATTER_TEST_TIMEOUT} 秒で打ち切られた"
    fi
    _finish "$status" "$2" "$message"
}

bats_tap_stream_skipped() {
    _flush
    _finish skipped "$2" "$3"
}

bats_tap_stream_comment() { # <コメント> <scope>
    case "$2" in
        begin)
            if [[ "$1" == "$_DESCRIPTION_PREFIX"* ]]; then
                description="${1#"$_DESCRIPTION_PREFIX"}"
            elif [[ "$1" == "$_SEVERITY_PREFIX"* ]]; then
                severity="${1#"$_SEVERITY_PREFIX"}"
            elif [[ "$1" == "$_ATTACHMENT_PREFIX"* ]]; then
                _add_attachment "${1#"$_ATTACHMENT_PREFIX"}"
            elif [[ "$1" =~ ^${_STEP_PREFIX}([0-9]+)\ (.+)$ ]]; then
                step_starts+=("${BASH_REMATCH[1]}")
                step_names+=("${BASH_REMATCH[2]}")
            fi
            ;;
        not_ok) pending_lines+=("$1") ;;
    esac
}

bats_tap_stream_unknown() { # <行> <scope>
    if [ "$2" = not_ok ]; then
        pending_lines+=("$1")
    fi
}

bats_parse_internal_extended_tap
_flush
