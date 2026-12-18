/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// コアスクリプト（lib/core）のコンポーネント統合テスト。HOOK_COMMAND などを env で渡して直接起動する。
import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase, hooksConfig } from '../_helpers/environment.js'
import type { EnvironmentOverrides, HookCase } from '../_helpers/environment.js'
import { adapterDirectory, coreDirectory } from '../_helpers/paths.js'
import { run, runHookScript } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { explains } from '../../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

interface CommandRow {
  readonly label: string
  readonly command: string
}

// タブと改行は題に入れず、エスケープ表記の label にする。
function commandRows(commands: readonly string[]): CommandRow[] {
  return commands.map(command => ({ label: command.replaceAll('\t', String.raw`\t`).replaceAll('\n', String.raw`\n`), command }))
}

function runCore(hookCase: HookCase, scriptName: string, options: { readonly cwd?: string, readonly env?: EnvironmentOverrides } = {}): RunResult {
  return run(hookCase, path.join(coreDirectory, scriptName), [], options)
}

// 初期値は無効。止める・通すケースは設定で有効にして実行する。
function enabledNoVerifyCase(): HookCase {
  const hookCase = createHookCase()
  hooksConfig(hookCase).write({ 'git-no-verify-check': true })
  return hookCase
}

describe('git-no-verify-check.sh', () => {
  it('設定が無いとき、--no-verify でも何も出力せず通す', async () => {
    await explains('`git-no-verify-check.sh` のテストです。設定ファイルが存在しない場合に、`git commit --no-verify` でも、何も出力せず終了コード 0 で許可することを確認します。')
    const { hookCase } = givenStepSync('存在しない設定のパスが指定されている', () => {
      const hookCase = createHookCase()
      hookCase.setEnv('PECOT_HOOKS_CONFIG_PATH', path.join(hookCase.temporaryPath, 'missing.json'))
      return { hookCase }
    })
    const result = whenStepSync('git-no-verify-check.sh を動かす', () => runCore(hookCase, 'git-no-verify-check.sh', { env: { HOOK_COMMAND: 'git commit --no-verify' } }))
    thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it.for(commandRows([
    'git commit --no-verify',
    'git push --no-verify',
    'git commit -n',
    'echo test && git commit --no-verify -m "msg"',
    'echo ok && git commit -n',
    'git -C /repo commit -n',
    'echo ng || git commit -n',
    'git commit -m \'my message\' -n',
    'git merge --no-verify',
    'git Commit -n',
    // 単独 & （バックグラウンド区切り）の後続も検出する
    'echo x & git commit --no-verify -m x',
    'echo x&git commit -n',
    'echo x & git push --no-verify',
    // -n のまとめ書きと、引用符で囲んだオプション
    'git commit -anm x',
    'git commit "--no-verify"',
    'git commit \'-n\'',
    // core.hooksPath を差し替える形
    'git -c core.hooksPath=/dev/null commit -m x',
    'git config core.hooksPath x',
    'git config --global core.hooksPath x',
    'git config set core.hooksPath x',
    'git config --unset core.hooksPath',
    'git config unset core.hooksPath',
    // フックを飛ばす環境変数
    'SKIP=lint git commit -m x',
    'HUSKY=0 git push',
    // ヒアドキュメントの後ろのコマンド
    'cat <<\'EOF\' > note.txt\nbody\nEOF\ngit commit -n',
  ]))('有効にしてコマンドが $label のとき、終了コード 1 で止める', async (row) => {
    await explains(`\`git-no-verify-check.sh\` のテストです。チェックを有効にして、コマンドが \`${row.label}\` の場合に、終了コード 1 で拒否することを確認します。`)
    const hookCase = givenStepSync('git-no-verify-check を有効にした設定のファイルがある', () => enabledNoVerifyCase())
    const result = whenStepSync('git-no-verify-check.sh を動かす', () => runCore(hookCase, 'git-no-verify-check.sh', { env: { HOOK_COMMAND: row.command } }))
    thenStepSync('終了コードが 1 になっている', () => {
      expect(result.exitCode).toBe(1)
    })
  })

  it.for(commandRows([
    'git commit -m "message"',
    'echo "--no-verify"',
    'git log --no-merges',
    'git status --short | head -n 5',
    'git log --oneline; sed -n 200,215p file.md',
    'git commit -m "msg" && grep -n foo bar.txt',
    'git commit -m "use -n flag"',
    'git merge --no-verify-signatures',
    'git diff --stat || sed -n 1,5p file.md',
    'git log -n 5',
    'git rev-list -n 5 HEAD',
    'git tag -n',
    // & で分けた後のセグメントが commit / push でなければ通す
    'sleep 1 & git log -n 5',
    'git push 2>&1',
    // push の -n は --dry-run
    'git push -n',
    // 値を取るオプションの値と、それより後ろの n
    'git commit -mn',
    'git commit -Fnote',
    'git commit -m "-n"',
    'git commit -m \'--no-verify\'',
    'git commit -m "a; b" && git status',
    // core.hooksPath を読む形と、ほかの設定
    'git config --get core.hooksPath',
    'git config get core.hooksPath',
    'git config core.hooksPath',
    'git config user.name x',
    'git -c user.name=x commit -m x',
    // フックを呼ばないサブコマンドの前の SKIP= / HUSKY=0
    'SKIP=x git status',
    'HUSKY=0 git log',
    // ヒアドキュメントの本文
    'cat <<\'EOF\' > note.txt\ngit commit -n\nEOF',
    'cat <<EOF > note.txt\ngit commit --no-verify\nEOF',
    'cat <<-EOF > note.txt\n\tgit commit -n\n\tEOF',
  ]))('有効にしてコマンドが $label のとき、何も出力せず通す', async (row) => {
    await explains(`\`git-no-verify-check.sh\` のテストです。チェックを有効にして、コマンドが \`${row.label}\` の場合に、何も出力せず終了コード 0 で許可することを確認します。`)
    const hookCase = givenStepSync('git-no-verify-check を有効にした設定のファイルがある', () => enabledNoVerifyCase())
    const result = whenStepSync('git-no-verify-check.sh を動かす', () => runCore(hookCase, 'git-no-verify-check.sh', { env: { HOOK_COMMAND: row.command } }))
    thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('--no-verify を使うとき、止めるメッセージにそのフラグを含める', async () => {
    await explains('`git-no-verify-check.sh` の拒否メッセージのテストです。`git commit --no-verify` を拒否する場合に、標準出力のメッセージへ `--no-verify` が含まれることを確認します。')
    const hookCase = givenStepSync('git-no-verify-check を有効にした設定のファイルがある', () => enabledNoVerifyCase())
    const result = whenStepSync('git-no-verify-check.sh を動かす', () => runCore(hookCase, 'git-no-verify-check.sh', { env: { HOOK_COMMAND: 'git commit --no-verify' } }))
    thenStepSync('終了コードが 1 で、標準出力に「--no-verify」を含む', () => {
      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain('--no-verify')
    })
  })

  it('--no-verify を使うとき、止めるメッセージにエラー見出しと修正の案内を含める', async () => {
    await explains('`git-no-verify-check.sh` の拒否メッセージのテストです。`git commit --no-verify` を拒否する場合に、エラーの見出し（`error: git-no-verify-check:`）と修正の案内が含まれることを確認します。')
    const hookCase = givenStepSync('git-no-verify-check を有効にした設定のファイルがある', () => enabledNoVerifyCase())
    const result = whenStepSync('git-no-verify-check.sh を動かす', () => runCore(hookCase, 'git-no-verify-check.sh', { env: { HOOK_COMMAND: 'git commit --no-verify' } }))
    thenStepSync('終了コードが 1 で、標準出力に「error: git-no-verify-check:」を含むなど、出力全体が期待どおりとなっている', () => {
      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain('error: git-no-verify-check:')
      expect(result.stdout).toContain('When a hook reports an error:')
      expect(result.stdout).toContain('Fix the root cause of the violation')
    })
  })

  it('HOOK_COMMAND が未設定のとき、終了コード 2 を返す', async () => {
    await explains('`git-no-verify-check.sh` のテストです。環境変数 `HOOK_COMMAND` が設定されていない場合に、終了コード 2 を返すことを確認します。')
    const hookCase = givenStepSync('git-no-verify-check を有効にした設定のファイルがある', () => enabledNoVerifyCase())
    const result = whenStepSync('git-no-verify-check.sh を動かす', () => runCore(hookCase, 'git-no-verify-check.sh', { env: { HOOK_COMMAND: undefined } }))
    thenStepSync('終了コードが 2 になっている', () => {
      expect(result.exitCode).toBe(2)
    })
  })
})

interface MarkerRow extends CommandRow {
  readonly marker: string | undefined
}

function markerRows(rows: readonly (readonly [string, string?])[]): MarkerRow[] {
  return rows.flatMap(([command, marker]) => commandRows([command]).map(row => ({ ...row, marker })))
}

describe('gh-command-check.sh', () => {
  it.for(markerRows([
    ['gh pr create --title test', 'gh pr create'],
    ['GH_HOST=ghes.example.com gh pr create'],
    ['echo test && gh pr create --title foo'],
    ['/usr/bin/gh pr create --title test'],
    ['gh pr create'],
    ['gh stack submit', 'gh-stack-check'],
    ['gh stack merge'],
    ['GH_HOST=x gh stack push'],
    ['echo x && gh stack submit'],
    ['gh stack view && gh stack submit'],
    ['gh stack submit 2>&1'],
    ['gh issue create --title test', 'gh issue create'],
    ['echo test && gh issue create --title foo'],
    ['/usr/bin/gh issue create'],
    // 単独 & （バックグラウンド区切り）の後続も検出する
    ['echo x & gh pr create'],
    ['echo x & gh issue create'],
    ['echo x&gh pr create'],
    ['echo x & GH_HOST=y gh pr create'],
    ['echo a & echo b & gh pr create'],
    ['GH_HOST=x gh pr create & echo y'],
    // 改行連結の後続も検出する
    ['echo x\ngh pr create'],
    ['echo x\ngh issue create'],
    // タブ・連続空白の区切りも検出する
    ['gh\tpr create'],
    ['gh  pr\tcreate --title t'],
    ['gh\tissue  create'],
    ['echo a;  gh\tpr create'],
    ['GH_HOST=x\tgh pr create'],
  ]))('コマンドが $label のとき、終了コード 1 で止める', async (row) => {
    await explains(`\`gh-command-check.sh\` のテストです。コマンドが \`${row.label}\` の場合に、終了コード 1 で拒否することを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const result = whenStepSync('gh-command-check.sh を動かす', () => runCore(hookCase, 'gh-command-check.sh', { env: { HOOK_COMMAND: row.command } }))
    thenStepSync('終了コードが 1 で、該当のメッセージが出ている', () => {
      expect(result.exitCode).toBe(1)
      expect(row.marker === undefined || result.stdout.includes(row.marker)).toBe(true)
    })
  })

  it.for(commandRows([
    'gh pr list',
    'gh issue list',
    'gh auth status',
    'gh api repos/owner/repo',
    'gh issue view 123',
    'gh pr view 456',
    'gh stack view',
    'gh stack --help',
    'gh stack -h',
    'gh stack view 2>&1',
    'gh stack submit --help',
    'echo gh-stack',
    'gh pr merge 789',
    'GH_HOST=ghes.example.com gh pr list',
    'echo test && gh issue view 123',
    '/usr/bin/gh project list',
    'echo "gh pr create"',
    'cat high.txt',
    // & を含むが create ではない、または連結でもない形は通す
    'gh pr list 2>&1',
    'gh pr list 2>&1 | grep create',
    'sleep 1 & gh pr view 1',
    'gh api "search?a=1&b=2"',
    // ヒアドキュメント本文は実行されないので、行頭に現れても通す
    'cat > doc.md <<EOF\ngh pr create is banned\nEOF',
  ]))('コマンドが $label のとき、何も出力せず通す', async (row) => {
    await explains(`\`gh-command-check.sh\` のテストです。コマンドが \`${row.label}\` の場合に、何も出力せず終了コード 0 で許可することを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const result = whenStepSync('gh-command-check.sh を動かす', () => runCore(hookCase, 'gh-command-check.sh', { env: { HOOK_COMMAND: row.command } }))
    thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('HOOK_COMMAND が未設定のとき、終了コード 2 を返す', async () => {
    await explains('`gh-command-check.sh` のテストです。環境変数 `HOOK_COMMAND` が設定されていない場合に、終了コード 2 を返すことを確認します。')
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const result = whenStepSync('gh-command-check.sh を動かす', () => runCore(hookCase, 'gh-command-check.sh', { env: { HOOK_COMMAND: undefined } }))
    thenStepSync('終了コードが 2 になっている', () => {
      expect(result.exitCode).toBe(2)
    })
  })
})

describe('claude-bash-guards.sh', () => {
  it('claude-bash-guards をプラグインの環境で動かすとき、--no-verify を deny で止める', async () => {
    await explains('`claude-bash-guards.sh` のテストです。`git-no-verify-check` を有効にして `git commit --no-verify` を実行する場合に、`deny` の判定を出力し、`decision` は出力しないことを確認します。')
    const { hookCase, pluginRoot, project, config } = givenStepSync('コアスクリプトを置いたプラグインの環境がある', () => {
      const hookCase = createHookCase()
      const pluginRoot = path.join(hookCase.temporaryPath, 'plugin')
      const pluginCore = path.join(pluginRoot, 'hooks', 'lib', 'core')
      mkdirSync(pluginCore, { recursive: true })
      for (const name of [
        'gh-command-check.sh',
        'git-no-verify-check.sh',
        'config-dispatcher.sh',
        'hook-message.sh',
      ]) {
        const destination = path.join(pluginCore, name)
        copyFileSync(path.join(coreDirectory, name), destination)
        chmodSync(destination, 0o755)
      }
      const project = path.join(hookCase.temporaryPath, 'project')
      mkdirSync(path.join(project, '.pecot', 'state'), { recursive: true })
      const config = path.join(hookCase.temporaryPath, 'hooks-config.json')
      writeFileSync(config, '{"claude-bash-guards": true, "git-no-verify-check": true}')
      return { hookCase, pluginRoot, project, config }
    })
    const result = whenStepSync('claude-bash-guards.sh を動かす', () => runHookScript(
      hookCase,
      path.join(adapterDirectory, 'claude-bash-guards.sh'),
      '{"tool_input":{"command":"git commit --no-verify"}}',
      { env: { CLAUDE_PLUGIN_ROOT: pluginRoot, CLAUDE_PROJECT_DIR: project, PECOT_HOOKS_CONFIG_PATH: config } },
    ))
    thenStepSync('終了コードが 0 で、標準出力に「permissionDecision: deny」を含むなど、出力全体が期待どおりとなっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('"permissionDecision": "deny"')
      expect(result.stdout).not.toContain('"decision"')
      expect(result.stdout).toContain('--no-verify')
    })
  })
})
