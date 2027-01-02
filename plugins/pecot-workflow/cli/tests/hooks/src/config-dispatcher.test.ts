/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// config-dispatcher.sh のテスト。pecot_hook_enabled の判定、hooks-config.json による無効化、PLUGIN_HOOKS 解決を検証する。
// pecot_hook_enabled は source が要る関数なので、bash -c で source してから呼ぶ。
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase, hooksConfig } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { coreDirectory } from '../_helpers/paths.js'
import { run, runShell } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PW-HOOK-COMMON')

const DISPATCHER = path.join(coreDirectory, 'config-dispatcher.sh')

// source dispatcher && pecot_hook_enabled test-hook <default> を実行する。
function hookEnabled(hookCase: HookCase, defaultValue: string): RunResult {
  return runShell(hookCase, 'source "$1"; pecot_hook_enabled "$2" "$3"', [DISPATCHER, 'test-hook', defaultValue])
}

describe('pecot_hook_enabled', () => {
  it('対象のリポジトリが複数あるとき、有効なリポジトリだけを選ぶ', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。対象のリポジトリが 3 つあり、設定の値が `true`・`false`・無しの場合に、有効と判定し、有効なリポジトリだけを `PECOT_HOOK_ENABLED_ROOTS` に入れることを確認します。')
    const { hookCase, roots } = givenStepSync('設定の値が true・false・無しのリポジトリがある', () => {
      const hookCase = createHookCase()
      const contents = Object.entries({ on: '{"test-hook": true}', off: '{"test-hook": false}', none: '{}' })
      const roots = contents.map(([name, content]) => {
        const root = path.join(hookCase.temporaryPath, name)
        mkdirSync(path.join(root, '.pecot', 'config'), { recursive: true })
        writeFileSync(path.join(root, '.pecot', 'config', 'hooks-config.json'), content)
        return root
      })
      return { hookCase, roots }
    })
    const results = whenStepSync('既定値を true と false にして pecot_hook_enabled を呼ぶ', () => ['true', 'false'].map(defaultValue => runShell(
      hookCase,
      'source "$1"; pecot_hook_enabled test-hook "$2" && printf "%s" "$PECOT_HOOK_ENABLED_ROOTS"',
      [DISPATCHER, defaultValue],
      { env: { PECOT_PROJECT_ROOTS: roots.join('\n'), PECOT_HOOKS_CONFIG_PATH: undefined } },
    )))
    thenStepSync('有効なリポジトリだけが選ばれている', () => {
      expect(results.map(result => result.exitCode)).toEqual([0, 0])
      expect(results.map(result => result.stdout.split('\n'))).toEqual([[roots[0], roots[2]], [roots[0]]])
    })
  })

  it('対象のリポジトリのすべてで無効のとき、無効を返す', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。対象の 2 つのリポジトリのどちらも設定の値が `false` の場合に、無効（終了コードが 0 以外）と判定することを確認します。')
    const { hookCase, roots } = givenStepSync('設定の値が false のリポジトリが 2 つある', () => {
      const hookCase = createHookCase()
      const roots = ['a', 'b'].map(name => path.join(hookCase.temporaryPath, name))
      for (const root of roots) {
        mkdirSync(path.join(root, '.pecot', 'config'), { recursive: true })
        writeFileSync(path.join(root, '.pecot', 'config', 'hooks-config.json'), '{"test-hook": false}')
      }
      return { hookCase, roots }
    })
    const result = whenStepSync('pecot_hook_enabled を呼ぶ', () => runShell(
      hookCase,
      'source "$1"; pecot_hook_enabled test-hook true',
      [DISPATCHER],
      { env: { PECOT_PROJECT_ROOTS: roots.join('\n'), PECOT_HOOKS_CONFIG_PATH: undefined } },
    ))
    thenStepSync('無効を返す', () => {
      expect(result.exitCode).not.toBe(0)
    })
  })

  it('設定が false のとき、無効を返す', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。設定ファイルで対象のキーが `false` の場合に、無効（終了コードが 0 以外）と判定することを確認します。')
    const hookCase = givenStepSync('test-hook を false にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      writeFileSync(hooksConfig(hookCase).path, '{"test-hook": false}')
      return hookCase
    })
    const result = whenStepSync('pecot_hook_enabled を呼ぶ', () => hookEnabled(hookCase, 'true'))
    thenStepSync('無効を返す', () => {
      expect(result.exitCode).not.toBe(0)
    })
  })

  it('設定が true のとき、既定値が false でも有効を返す', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。設定ファイルで対象のキーが `true` の場合に、既定の値が `false` でも有効（終了コードが 0）と判定することを確認します。')
    const hookCase = givenStepSync('test-hook を true にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      writeFileSync(hooksConfig(hookCase).path, '{"test-hook": true}')
      return hookCase
    })
    const result = whenStepSync('pecot_hook_enabled を呼ぶ', () => hookEnabled(hookCase, 'false'))
    thenStepSync('既定値が false でも有効を返す', () => {
      expect(result.exitCode).toBe(0)
    })
  })

  it('キーが無いとき、既定値の true に従って有効を返す', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。設定ファイルに対象のキーが存在しない場合に、既定の値（`true`）に従って有効と判定することを確認します。')
    const hookCase = givenStepSync('other-hook を false にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      writeFileSync(hooksConfig(hookCase).path, '{"other-hook": false}')
      return hookCase
    })
    const result = whenStepSync('pecot_hook_enabled を呼ぶ', () => hookEnabled(hookCase, 'true'))
    thenStepSync('既定値の true に従って有効を返す', () => {
      expect(result.exitCode).toBe(0)
    })
  })

  it('キーが無いとき、既定値の false に従って無効を返す', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。設定ファイルに対象のキーが存在しない場合に、既定の値（`false`）に従って無効と判定することを確認します。')
    const hookCase = givenStepSync('other-hook を true にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      writeFileSync(hooksConfig(hookCase).path, '{"other-hook": true}')
      return hookCase
    })
    const result = whenStepSync('pecot_hook_enabled を呼ぶ', () => hookEnabled(hookCase, 'false'))
    thenStepSync('既定値の false に従って無効を返す', () => {
      expect(result.exitCode).not.toBe(0)
    })
  })

  it('ファイルが無いとき、既定値の true に従って有効を返す', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。設定ファイルが存在しない場合に、既定の値（`true`）に従って有効と判定することを確認します。')
    const hookCase = givenStepSync('設定のファイルが無い', () => {
      const hookCase = createHookCase()
      rmSync(hooksConfig(hookCase).path, { force: true })
      return hookCase
    })
    const result = whenStepSync('pecot_hook_enabled を呼ぶ', () => hookEnabled(hookCase, 'true'))
    thenStepSync('既定値の true に従って有効を返す', () => {
      expect(result.exitCode).toBe(0)
    })
  })

  it('ファイルが無いとき、既定値の false に従って無効を返す', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。設定ファイルが存在しない場合に、既定の値（`false`）に従って無効と判定することを確認します。')
    const hookCase = givenStepSync('設定のファイルが無い', () => {
      const hookCase = createHookCase()
      rmSync(hooksConfig(hookCase).path, { force: true })
      return hookCase
    })
    const result = whenStepSync('pecot_hook_enabled を呼ぶ', () => hookEnabled(hookCase, 'false'))
    thenStepSync('既定値の false に従って無効を返す', () => {
      expect(result.exitCode).not.toBe(0)
    })
  })

  it('構文エラーのとき、警告を出して既定値を使う', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。構文エラーのある設定ファイルを読んだ場合に、警告（`warning: failed to parse`）を標準エラー出力に表示し、既定の値（`true`）で有効と判定することを確認します。')
    const hookCase = givenStepSync('構文エラーの設定のファイルがある', () => {
      const hookCase = createHookCase()
      writeFileSync(hooksConfig(hookCase).path, '{invalid json}')
      return hookCase
    })
    const result = whenStepSync('pecot_hook_enabled を呼ぶ', () => {
      return hookEnabled(hookCase, 'true')
    })
    thenStepSync('警告を出して既定値を使う', () => {
      // return 0（既定値 true = 有効）
      expect(result.exitCode).toBe(0)
      // stderr に warning: で始まる行が含まれる
      expect(result.stderr).toContain('warning: failed to parse hooks-config.json')
    })
  })

  it('空ファイルのとき、既定値を使う', async () => {
    await explains('`pecot_hook_enabled` の判定のテストです。設定ファイルが空の場合に、既定の値（`true`）に従って有効と判定することを確認します。')
    const hookCase = givenStepSync('空の設定のファイルがある', () => {
      const hookCase = createHookCase()
      writeFileSync(hooksConfig(hookCase).path, '')
      return hookCase
    })
    const result = whenStepSync('pecot_hook_enabled を呼ぶ', () => hookEnabled(hookCase, 'true'))
    thenStepSync('既定値を使う', () => {
      expect(result.exitCode).toBe(0)
    })
  })
})

// 統合テスト: hooks-config.json によるスクリプト無効化
function runGhCheck(hookCase: HookCase, command: string, configPath: string): RunResult {
  return run(hookCase, path.join(coreDirectory, 'gh-command-check.sh'), [], { env: { HOOK_COMMAND: command, PECOT_HOOKS_CONFIG_PATH: configPath } })
}

describe('hooks-config.json によるスクリプトの無効化', () => {
  it('gh pr create のチェックを設定で無効にすると、通す', async () => {
    await explains('`hooks-config.json` によるスクリプトの無効化のテストです。`gh-pr-create-check` が `false` の場合に、`gh pr create` を拒否せず、標準出力に何も出力しないことを確認します。')
    const { hookCase, config } = givenStepSync('gh-pr-create-check を false にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      writeFileSync(config, '{"gh-pr-create-check": false}')
      return { hookCase, config }
    })
    const result = whenStepSync('gh-command-check.sh を動かす', () => {
      return runGhCheck(hookCase, 'gh pr create --title test', config)
    })
    thenStepSync('通す', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('gh issue create のチェックを設定で無効にすると、通す', async () => {
    await explains('`hooks-config.json` によるスクリプトの無効化のテストです。`gh-issue-create-check` が `false` の場合に、`gh issue create` を拒否せず、標準出力に何も出力しないことを確認します。')
    const { hookCase, config } = givenStepSync('gh-issue-create-check を false にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      writeFileSync(config, '{"gh-issue-create-check": false}')
      return { hookCase, config }
    })
    const result = whenStepSync('gh-command-check.sh を動かす', () => {
      return runGhCheck(hookCase, 'gh issue create --title test', config)
    })
    thenStepSync('通す', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('gh-stack-check を設定で無効にすると、gh stack を通す', async () => {
    await explains('`hooks-config.json` によるスクリプトの無効化のテストです。`gh-stack-check` が `false` の場合に、`gh stack submit` を拒否せず、標準出力に何も出力しないことを確認します。')
    const { hookCase, config } = givenStepSync('gh-stack-check を false にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      writeFileSync(config, '{"gh-stack-check": false}')
      return { hookCase, config }
    })
    const result = whenStepSync('gh-command-check.sh を動かす', () => {
      return runGhCheck(hookCase, 'gh stack submit', config)
    })
    thenStepSync('gh stack を通す', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('gh pr create だけを無効にしても、gh issue create はブロックする', async () => {
    await explains('`hooks-config.json` によるスクリプトの無効化のテストです。`gh-pr-create-check` だけが `false` の場合に、`gh issue create` は拒否され、標準出力に `gh issue create` が含まれることを確認します。')
    const { hookCase, config } = givenStepSync('gh-pr-create-check を false にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      writeFileSync(config, '{"gh-pr-create-check": false}')
      return { hookCase, config }
    })
    const result = whenStepSync('gh-command-check.sh を動かす', () => {
      return runGhCheck(hookCase, 'gh issue create --title test', config)
    })
    thenStepSync('gh issue create はブロックされる', () => {
      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain('gh issue create')
    })
  })

  it('gh issue create だけを無効にしても、gh pr create はブロックする', async () => {
    await explains('`hooks-config.json` によるスクリプトの無効化のテストです。`gh-issue-create-check` だけが `false` の場合に、`gh pr create` は拒否され、標準出力に `gh pr create` が含まれることを確認します。')
    const { hookCase, config } = givenStepSync('gh-issue-create-check を false にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      writeFileSync(config, '{"gh-issue-create-check": false}')
      return { hookCase, config }
    })
    const result = whenStepSync('gh-command-check.sh を動かす', () => {
      return runGhCheck(hookCase, 'gh pr create --title test', config)
    })
    thenStepSync('gh pr create はブロックされる', () => {
      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain('gh pr create')
    })
  })

  it('両方を無効にすると、どちらも通す', async () => {
    await explains('`hooks-config.json` によるスクリプトの無効化のテストです。2 つのキーがどちらも `false` の場合に、`gh pr create` と `gh issue create` のどちらも拒否しないことを確認します。')
    const { hookCase, config } = givenStepSync('gh-pr-create-check・gh-issue-create-check を false にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      writeFileSync(config, '{"gh-pr-create-check": false, "gh-issue-create-check": false}')
      return { hookCase, config }
    })
    const pr = whenStepSync('gh pr create のチェックを動かす', () => runGhCheck(hookCase, 'gh pr create --title test', config))
    const issue = whenStepSync('gh issue create のチェックを動かす', () => runGhCheck(hookCase, 'gh issue create --title test', config))
    thenStepSync('どちらも通す', () => {
      expect(pr.exitCode).toBe(0)
      expect(pr.stdout).toBe('')
      expect(issue.exitCode).toBe(0)
      expect(issue.stdout).toBe('')
    })
  })
})

// 統合テスト: 新規フック追加フロー
const NEW_HOOK_SCRIPT = `#!/bin/bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$CONFIG_DISPATCHER_PATH"
pecot_hook_enabled "new-test-hook" true || exit 0
echo "hook executed"
`

function runNewHook(hookCase: HookCase, configPath: string): RunResult {
  const script = path.join(hookCase.temporaryPath, 'new-hook.sh')
  writeFileSync(script, NEW_HOOK_SCRIPT)
  chmodSync(script, 0o755)
  return run(hookCase, 'bash', [script], { env: { PECOT_HOOKS_CONFIG_PATH: configPath, CONFIG_DISPATCHER_PATH: DISPATCHER } })
}

describe('新規フックの追加フロー', () => {
  it('設定で有効のとき、新しいフックが動く', async () => {
    await explains('新しいフックを追加する流れのテストです。設定で新しいフックのキーが `true` の場合に、フックが実行され、標準出力に `hook executed` を出力することを確認します。')
    const { hookCase, config } = givenStepSync('new-test-hook を true にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      writeFileSync(config, '{"new-test-hook": true}')
      return { hookCase, config }
    })
    const result = whenStepSync('新規フックのスクリプトを動かす', () => {
      return runNewHook(hookCase, config)
    })
    thenStepSync('新しいフックが動く', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout.trim()).toBe('hook executed')
    })
  })

  it('設定で無効のとき、新しいフックは早期に戻る', async () => {
    await explains('新しいフックを追加する流れのテストです。設定で新しいフックのキーが `false` の場合に、フックが本処理に進まず、標準出力に何も出力しないことを確認します。')
    const { hookCase, config } = givenStepSync('new-test-hook を false にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      writeFileSync(config, '{"new-test-hook": false}')
      return { hookCase, config }
    })
    const result = whenStepSync('新規フックのスクリプトを動かす', () => {
      return runNewHook(hookCase, config)
    })
    thenStepSync('新しいフックは早期に戻る', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('設定ファイルが無いとき、新しいフックは有効として動く', async () => {
    await explains('新しいフックを追加する流れのテストです。設定ファイルが存在しない場合に、新しいフックが有効として実行され、標準出力に `hook executed` を出力することを確認します。')
    const { hookCase, config } = givenStepSync('設定のファイルが無い', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      rmSync(config, { force: true })
      return { hookCase, config }
    })
    const result = whenStepSync('新規フックのスクリプトを動かす', () => {
      return runNewHook(hookCase, config)
    })
    thenStepSync('新しいフックは有効として動く', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout.trim()).toBe('hook executed')
    })
  })
})

// PLUGIN_HOOKS 解決テスト
const PLUGIN_HOOKS_SCRIPT = `#!/bin/bash
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$CONFIG_DISPATCHER_PATH"
echo "$PLUGIN_HOOKS"
`

// pluginRootValue が undefined のとき、CLAUDE_PLUGIN_ROOT を外す。
function runPluginHooks(hookCase: HookCase, configPath: string, pluginRootValue: string | undefined): RunResult {
  const script = path.join(hookCase.temporaryPath, 'check-plugin-hooks.sh')
  writeFileSync(script, PLUGIN_HOOKS_SCRIPT)
  chmodSync(script, 0o755)
  writeFileSync(configPath, '{}')
  return run(hookCase, 'bash', [script], {
    env: { PECOT_HOOKS_CONFIG_PATH: configPath, CONFIG_DISPATCHER_PATH: DISPATCHER, CLAUDE_PLUGIN_ROOT: pluginRootValue },
  })
}

describe('PLUGIN_HOOKS の解決', () => {
  it('CLAUDE_PLUGIN_ROOT から解決する', async () => {
    await explains('`PLUGIN_HOOKS` の解決のテストです。`CLAUDE_PLUGIN_ROOT` が設定されている場合に、`PLUGIN_HOOKS` が `<プラグインのルート>/hooks` になることを確認します。')
    const { hookCase, config, pluginRootValue } = givenStepSync('CLAUDE_PLUGIN_ROOT が設定されている', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      const pluginRootValue = path.join(hookCase.temporaryPath, 'my-plugin')
      return { hookCase, config, pluginRootValue }
    })
    const result = whenStepSync('PLUGIN_HOOKS を表示するスクリプトを動かす', () => {
      return runPluginHooks(hookCase, config, pluginRootValue)
    })
    thenStepSync('CLAUDE_PLUGIN_ROOT から解決される', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout.trim()).toBe(`${pluginRootValue}/hooks`)
    })
  })

  // SCRIPT_DIR は test_script のディレクトリ（tmp）で src/ を含まないため、cd "${SCRIPT_DIR%/src/*}" は tmp そのもの。
  it('CLAUDE_PLUGIN_ROOT が未設定のとき、SCRIPT_DIR のフォールバックで解決する', async () => {
    await explains('`PLUGIN_HOOKS` の解決のテストです。`CLAUDE_PLUGIN_ROOT` が設定されていない場合に、スクリプトの場所（`SCRIPT_DIR`）から解決した値が `PLUGIN_HOOKS` になることを確認します。')
    const { hookCase, config } = givenStepSync('CLAUDE_PLUGIN_ROOT が設定されていない', () => {
      const hookCase = createHookCase()
      const config = hooksConfig(hookCase).path
      return { hookCase, config }
    })
    const result = whenStepSync('PLUGIN_HOOKS を表示するスクリプトを動かす', () => {
      return runPluginHooks(hookCase, config, undefined)
    })
    thenStepSync('SCRIPT_DIR のフォールバックで解決される', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout.trim()).toBe(hookCase.temporaryPath)
    })
  })
})
