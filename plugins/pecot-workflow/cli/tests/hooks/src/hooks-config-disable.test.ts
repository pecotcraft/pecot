/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// hooks-config.json 個別無効化のテストと、撤廃したキーが残る設定のテスト（spec 025 FR-023）。
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase, hooksConfig } from '../_helpers/environment.js'
import type { HookCase, HooksConfig } from '../_helpers/environment.js'
import { adapterDirectory, coreDirectory, hooksDirectory } from '../_helpers/paths.js'
import { run } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { jsonDumps } from '../_helpers/text.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PW-HOOK-COMMON')

const GH_PR_CREATE_JSON = jsonDumps({ tool_input: { command: 'gh pr create --title "feat: test" --body "test"' } })

// spec 025 で撤廃した設定キー。利用者の hooks-config.json に残っていても無視する。
const RETIRED_KEYS = [
  'pecot-skill-compliance',
  'pecot-skill-reminder',
  'workflow-compliance-injector',
  'pecot-issue-pending-state',
  'pecot-issue-pending-reminder',
  'issue-pending-cleanup',
  'git-checkout-check',
  'commit-info-display',
  'auto-push',
  'branch-guard',
  'misplaced-pecot-notice',
  'vscode-workspace-detector',
  'gitignore-track-notice',
  'plugin-update-notice',
  'session-project-dir',
  'websearch-allow',
  'terminal-bell',
  'pty-bell-sender',
]

function runEntry(hookCase: HookCase, entry: string, stdin: string): RunResult {
  return run(hookCase, 'bash', [path.join(hooksDirectory, entry)], { stdin })
}

// PECOT_HOOKS_CONFIG_PATH / CLAUDE_PROJECT_DIR を設定する。hooks-config の内容は各テストが書く。
function setUpDisable(hookCase: HookCase): HooksConfig {
  const config = hooksConfig(hookCase)
  const project = path.join(hookCase.temporaryPath, 'project')
  mkdirSync(path.join(project, 'tmp'), { recursive: true })
  hookCase.setEnv('CLAUDE_PROJECT_DIR', project)
  return config
}

// CLAUDE_PLUGIN_ROOT に core/adapters の symlink を配置する。
function setUpPluginRoot(hookCase: HookCase): void {
  const pluginRoot = path.join(hookCase.temporaryPath, 'plugin')
  mkdirSync(path.join(pluginRoot, 'hooks', 'src'), { recursive: true })
  symlinkSync(coreDirectory, path.join(pluginRoot, 'hooks', 'src', 'core'))
  symlinkSync(adapterDirectory, path.join(pluginRoot, 'hooks', 'src', 'adapters'))
  hookCase.setEnv('CLAUDE_PLUGIN_ROOT', pluginRoot)
}

describe('claude-bash-guards', () => {
  it('false のとき、gh pr create をブロックしない', async () => {
    await explains('`claude-bash-guards` の設定のテストです。`false` を指定した場合に、`gh pr create` を拒否せず、`deny` の判定と `decision` を出力しないことを確認します。')
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const config = givenStepSync('フックの設定とプロジェクトがある', () => setUpDisable(hookCase))
    givenStepSync('claude-bash-guards が false になっている', () => {
      config.write({ 'claude-bash-guards': false })
    })
    givenStepSync('CLAUDE_PLUGIN_ROOT に core と adapters がある', () => {
      setUpPluginRoot(hookCase)
    })

    const result = whenStepSync('gh pr create を PreToolUse フックへ渡す', () => runEntry(hookCase, 'pre-tool-use-bash.sh', GH_PR_CREATE_JSON))
    thenStepSync('ブロックしない', () => {
      expect(result.exitCode).toBe(0)
      // ブロック JSON が出力されないことを確認
      expect(result.stdout).not.toContain('"permissionDecision": "deny"')
      expect(result.stdout).not.toContain('"decision"')
    })
  })

  it('true のとき、gh pr create をブロックする', async () => {
    await explains('`claude-bash-guards` の設定のテストです。`true` を指定した場合に、`gh pr create` を拒否し、`deny` の判定を出力することを確認します。')
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const config = givenStepSync('フックの設定とプロジェクトがある', () => setUpDisable(hookCase))
    givenStepSync('claude-bash-guards が true になっている', () => {
      config.write({ 'claude-bash-guards': true })
    })
    givenStepSync('CLAUDE_PLUGIN_ROOT に core と adapters がある', () => {
      setUpPluginRoot(hookCase)
    })

    const result = whenStepSync('gh pr create を PreToolUse フックへ渡す', () => runEntry(hookCase, 'pre-tool-use-bash.sh', GH_PR_CREATE_JSON))
    thenStepSync('deny の判定を返す', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('"permissionDecision": "deny"')
    })
  })
})

describe('撤廃したキー', () => {
  it.for([{ value: false }, { value: true }])('撤廃した 18 キーを $value で残しても、gh pr create の deny は今どおり返り、エラーと警告を出さない', async (row) => {
    await explains(`\`hooks-config.json\` に撤廃した 18 個のキーが残っている場合のテストです。キーの値が \`${String(row.value)}\` でも、\`gh pr create\` に \`deny\` の判定を返し、標準エラー出力に何も出力しないことを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const config = givenStepSync('フックの設定とプロジェクトがある', () => setUpDisable(hookCase))
    givenStepSync('撤廃したキーが設定に残っている', () => {
      config.write(Object.fromEntries(RETIRED_KEYS.map(key => [key, row.value])))
    })
    givenStepSync('CLAUDE_PLUGIN_ROOT に core と adapters がある', () => {
      setUpPluginRoot(hookCase)
    })

    const result = whenStepSync('gh pr create を PreToolUse フックへ渡す', () => runEntry(hookCase, 'pre-tool-use-bash.sh', GH_PR_CREATE_JSON))
    thenStepSync('deny の判定を返し、エラーが無い', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('"permissionDecision": "deny"')
      expect(result.stderr).toBe('')
    })
  })

  it.for([{ value: false }, { value: true }])('撤廃した 18 キーを $value で残しても、SessionStart はエラーと警告を出さない', async (row) => {
    await explains(`\`hooks-config.json\` に撤廃した 18 個のキーが残っている場合のテストです。キーの値が \`${String(row.value)}\` でも、SessionStart のフックは標準エラー出力へ何も出力せず、\`additionalContext\` も出力しないことを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const config = givenStepSync('フックの設定とプロジェクトがある', () => setUpDisable(hookCase))
    // git-sync は git の外で警告を出すので止める。撤廃したキーと関わらない。
    givenStepSync('撤廃したキーが設定に残っている', () => {
      config.write({ ...Object.fromEntries(RETIRED_KEYS.map(key => [key, row.value])), 'git-sync': false })
    })

    const result = whenStepSync('SessionStart フックを動かす', () => runEntry(hookCase, 'session-start.sh', jsonDumps({ hook_event_name: 'SessionStart', source: 'startup', session_id: 's' })))
    thenStepSync('エラーと警告が無い', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stderr).toBe('')
      expect(result.stdout).not.toContain('additionalContext')
    })
  })
})
