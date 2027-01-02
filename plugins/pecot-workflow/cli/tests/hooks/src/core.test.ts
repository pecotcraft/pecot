/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// コアスクリプト（src/core）のコンポーネント統合テスト。HOOK_COMMAND などを env で渡して直接起動する。
import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { adapterDirectory, coreDirectory } from '../_helpers/paths.js'
import { run, runHookScript } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PW-HOOK-PRE_TOOL_USE')

interface CommandRow {
  readonly label: string
  readonly command: string
}

// タブと改行は題に入れず、エスケープ表記の label にする。
function commandRows(commands: readonly string[]): CommandRow[] {
  return commands.map(command => ({ label: command.replaceAll('\t', String.raw`\t`).replaceAll('\n', String.raw`\n`), command }))
}

function runGhCommandCheck(hookCase: HookCase, command: string | undefined): RunResult {
  return run(hookCase, path.join(coreDirectory, 'gh-command-check.sh'), [], { env: { HOOK_COMMAND: command } })
}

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
    // gh の別名とグローバルのオプション
    ['gh pr new --fill', 'gh pr create'],
    ['gh issue new', 'gh issue create'],
    ['gh -R o/r pr create'],
    ['gh -Ro/r pr create'],
    ['gh --repo o/r issue new'],
    ['gh --repo=o/r issue create'],
    ['gh pr -R o/r create -t x'],
    ['gh stack', 'gh-stack-check'],
    // 展開・グループ・制御構文の中のコマンド
    ['echo $(gh pr create)'],
    ['echo "$(gh pr create -t "a b")"'],
    ['echo `gh pr create`'],
    ['echo "`gh pr create`"'],
    ['(gh pr create)'],
    ['{ gh pr create; }'],
    ['! gh pr create'],
    ['if true; then gh pr create; fi'],
    ['case x in x) gh pr create;; esac'],
    ['a=$((1+2)); gh pr create'],
    // 引用符・行の継続・リダイレクト
    ['A="x y" gh pr create'],
    ['"gh" pr create'],
    ['gh pr \\\n create'],
    ['gh pr create>out'],
    ['gh pr create --title "--help"'],
    // ヒアドキュメントの後と、本文に括弧と引用符があるコマンド置換
    ['cat <<EOF\nx\nEOF\ngh pr create'],
    ['cat <<-"E O"\n\tx\n\tE O\ngh stack submit'],
    ['x=$(gh pr create --body "$(cat <<\'E\'\n) it\'s\nE\n)")'],
  ]))('コマンドが $label のとき、終了コード 1 で止める', async (row) => {
    await explains(`\`gh-command-check.sh\` のテストです。コマンドが \`${row.label}\` の場合に、終了コード 1 で拒否することを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const result = whenStepSync('gh-command-check.sh を動かす', () => runGhCommandCheck(hookCase, row.command))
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
    'x="$(cat <<\'EOF\'\ngh pr create\nEOF\n)"',
    'cat <<<"gh pr create"',
    // 説明を表示するオプション
    'gh pr create --help',
    'gh pr create -h',
    'gh help pr create',
    // 引用符・エスケープ・コメント・引数の中の文字列
    'echo \'$(gh pr create)\'',
    'echo "a; gh pr create"',
    'echo "\\$(gh pr create)"',
    'echo \\`gh pr create\\`',
    '# gh pr create',
    'echo gh pr create',
    'grep -rnE "gh pr|gh stack|gh issue" docs',
    'git log --grep=\'gh pr create\'',
    'git commit -m "x | gh stack | y"',
    'ghx pr create',
    'gh issue view create',
  ]))('コマンドが $label のとき、何も出力せず通す', async (row) => {
    await explains(`\`gh-command-check.sh\` のテストです。コマンドが \`${row.label}\` の場合に、何も出力せず終了コード 0 で許可することを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const result = whenStepSync('gh-command-check.sh を動かす', () => runGhCommandCheck(hookCase, row.command))
    thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('HOOK_COMMAND が未設定のとき、終了コード 2 を返す', async () => {
    await explains('`gh-command-check.sh` のテストです。環境変数 `HOOK_COMMAND` が設定されていない場合に、終了コード 2 を返すことを確認します。')
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const result = whenStepSync('gh-command-check.sh を動かす', () => runGhCommandCheck(hookCase, undefined))
    thenStepSync('終了コードが 2 になっている', () => {
      expect(result.exitCode).toBe(2)
    })
  })
})

describe('claude-bash-guards.sh', () => {
  it('claude-bash-guards をプラグインの環境で動かすとき、gh pr create を deny で止める', async () => {
    await explains('`claude-bash-guards.sh` のテストです。`gh pr create` を実行する場合に、`deny` の判定を出力し、`decision` は出力しないことを確認します。')
    const { hookCase, pluginRoot, project, config } = givenStepSync('コアスクリプトを置いたプラグインの環境がある', () => {
      const hookCase = createHookCase()
      const pluginRoot = path.join(hookCase.temporaryPath, 'plugin')
      const pluginCore = path.join(pluginRoot, 'hooks', 'src', 'core')
      mkdirSync(pluginCore, { recursive: true })
      for (const name of [
        'gh-command-check.sh',
        'gh-command-check.awk',
        'config-dispatcher.sh',
        'hook-message.sh',
        'mcp-guidance.sh',
      ]) {
        const destination = path.join(pluginCore, name)
        copyFileSync(path.join(coreDirectory, name), destination)
        chmodSync(destination, 0o755)
      }
      const project = path.join(hookCase.temporaryPath, 'project')
      mkdirSync(path.join(project, '.pecot', 'state'), { recursive: true })
      const config = path.join(hookCase.temporaryPath, 'hooks-config.json')
      writeFileSync(config, '{"claude-bash-guards": true}')
      return { hookCase, pluginRoot, project, config }
    })
    const result = whenStepSync('claude-bash-guards.sh を動かす', () => runHookScript(
      hookCase,
      path.join(adapterDirectory, 'claude-bash-guards.sh'),
      '{"tool_input":{"command":"gh pr create"}}',
      { env: { CLAUDE_PLUGIN_ROOT: pluginRoot, CLAUDE_PROJECT_DIR: project, PECOT_HOOKS_CONFIG_PATH: config } },
    ))
    thenStepSync('終了コードが 0 で、標準出力に「permissionDecision: deny」を含むなど、出力全体が期待どおりとなっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('"permissionDecision": "deny"')
      expect(result.stdout).not.toContain('"decision"')
      expect(result.stdout).toContain('gh pr create')
    })
  })
})
