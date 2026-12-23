# run-tests.sh の PECOT_TEST_SHARD による cli の範囲の分割を確かめる (#1430)。pnpm のテストダブルで、起動する script と引数を固定する。

bats_require_minimum_version 1.5.0

RUN_TESTS="$BATS_TEST_DIRNAME/../../bin/run-tests.sh"

setup_file() {
    mkdir -p "$BATS_FILE_TMPDIR/bin"
    cat > "$BATS_FILE_TMPDIR/bin/pnpm" << 'FAKE_PNPM'
#!/bin/bash
echo "pnpm $*" >> "$FAKE_PNPM_CALLS"
FAKE_PNPM
    chmod +x "$BATS_FILE_TMPDIR/bin/pnpm"
}

setup() {
    bats_load_library pecot-bats
    export FAKE_PNPM_CALLS="$BATS_TEST_TMPDIR/calls"
    : > "$FAKE_PNPM_CALLS"
}

# $1=PECOT_TEST_SHARD の値（空なら未設定で起動）。結果を $status・$output に置く。
run_mcp_scope() {
    if [ -z "$1" ]; then
        run_attached env -u PECOT_TEST_SHARD PECOTV_SKIP_INSTALL=1 PATH="$BATS_FILE_TMPDIR/bin:$PATH" bash "$RUN_TESTS" --scope=mcp
    else
        run_attached env PECOT_TEST_SHARD="$1" PECOTV_SKIP_INSTALL=1 PATH="$BATS_FILE_TMPDIR/bin:$PATH" bash "$RUN_TESTS" --scope=mcp
    fi
}

calls() {
    paste -sd '|' "$FAKE_PNPM_CALLS"
}

@test "PECOT_TEST_SHARD が未設定なら、カバレッジを測定するテストと tests/e2e のテストを分けずに実行する" {
    explains "\`PECOT_TEST_SHARD\` を設定せずに \`run-tests.sh --scope=mcp\` を起動するテストです。\`test\` と \`test:e2e\` の script を順に 1 回ずつ起動し、\`--shard\` を渡さないことを確認します。"
    given_step "pnpm のテストダブルがあり、PECOT_TEST_SHARD を設定していない"
    when_step "run-tests.sh を cli の範囲で起動する"
    run_mcp_scope ""
    then_step "test と test:e2e の script を、--shard を渡さずに 1 回ずつ起動する"
    assert_success
    assert_equal "$(calls)" "pnpm --filter @pecot/pecotv-cli run test|pnpm --filter @pecot/pecotv-cli run test:e2e"
}

@test "PECOT_TEST_SHARD が 1/3 なら、カバレッジを測定するテストだけを実行する" {
    explains "\`PECOT_TEST_SHARD=1/3\` で \`run-tests.sh --scope=mcp\` を起動するテストです。\`test\` の script だけを起動し、\`test:e2e\` を起動しないことを確認します。"
    given_step "pnpm のテストダブルがあり、PECOT_TEST_SHARD に 1/3 を設定している"
    when_step "run-tests.sh を cli の範囲で起動する"
    run_mcp_scope 1/3
    then_step "test の script だけを起動する"
    assert_success
    assert_equal "$(calls)" "pnpm --filter @pecot/pecotv-cli run test"
}

@test "PECOT_TEST_SHARD が 2/3 なら、tests/e2e を 2 つに分けた 1 番目だけを実行する" {
    explains "\`PECOT_TEST_SHARD=2/3\` で \`run-tests.sh --scope=mcp\` を起動するテストです。\`test:e2e\` の script だけを、\`--shard=1/2\` を付けて起動することを確認します。"
    given_step "pnpm のテストダブルがあり、PECOT_TEST_SHARD に 2/3 を設定している"
    when_step "run-tests.sh を cli の範囲で起動する"
    run_mcp_scope 2/3
    then_step "test:e2e の script だけを、--shard=1/2 を付けて起動する"
    assert_success
    assert_equal "$(calls)" "pnpm --filter @pecot/pecotv-cli run test:e2e --shard=1/2"
}

@test "PECOT_TEST_SHARD が 3/3 なら、tests/e2e を 2 つに分けた 2 番目だけを実行する" {
    explains "\`PECOT_TEST_SHARD=3/3\` で \`run-tests.sh --scope=mcp\` を起動するテストです。\`test:e2e\` の script だけを、\`--shard=2/2\` を付けて起動することを確認します。"
    given_step "pnpm のテストダブルがあり、PECOT_TEST_SHARD に 3/3 を設定している"
    when_step "run-tests.sh を cli の範囲で起動する"
    run_mcp_scope 3/3
    then_step "test:e2e の script だけを、--shard=2/2 を付けて起動する"
    assert_success
    assert_equal "$(calls)" "pnpm --filter @pecot/pecotv-cli run test:e2e --shard=2/2"
}

@test "PECOT_TEST_SHARD が <i>/<n> の形でないか範囲の外なら、テストを実行せずにエラーで終わる" {
    explains "形か範囲が正しくない \`PECOT_TEST_SHARD\` で \`run-tests.sh --scope=mcp\` を起動するテストです。\`0/3\`・\`4/3\`・\`1/1\`・\`abc\` のどれでも、\`pnpm\` を呼ばずに終了コード 1 でエラーを出力することを確認します。"
    given_step "pnpm のテストダブルがあり、PECOT_TEST_SHARD に形か範囲が正しくない値を設定している"
    when_step "run-tests.sh を cli の範囲で、値ごとに起動する"
    local value i statuses=() outputs=() values=(0/3 4/3 1/1 abc)
    for value in "${values[@]}"; do
        run_mcp_scope "$value"
        statuses+=("$status")
        outputs+=("$output")
    done
    then_step "どの値でも、pnpm を呼ばずに終了コード 1 でエラーを出力する"
    assert_equal "${statuses[*]}" "1 1 1 1"
    for i in "${!values[@]}"; do
        output="${outputs[$i]}"
        assert_output --partial "ERROR: PECOT_TEST_SHARD を <i>/<n>（n は 2 以上、i は 1 から n）の形にしてください: ${values[$i]}"
    done
    assert_equal "$(calls)" ""
}
