// reviewer-clone-allow コアスクリプトと claude-bash-guards 経由の自動許可のテスト。
// レビューの定型 clone だけが、自動許可（core は exit 10、adapters は allow JSON）になる。
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase, hooksConfig, claudeProjectDirectory } from '../_helpers/environment.js'
import type { EnvironmentOverrides, HookCase } from '../_helpers/environment.js'
import { adapterDirectory, coreDirectory } from '../_helpers/paths.js'
import { run, runHookScript } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { jsonDumps } from '../_helpers/text.js'
import { explains } from '../../_helpers/explains.js'
import { stepSync } from '../../_helpers/step.js'

const ENVELOPE_CMD = 'git clone --depth 1 https://github.com/foo/bar .pecot/work/788/reviewer/bar'
const ALLOW_SCRIPT = path.join(coreDirectory, 'reviewer-clone-allow.sh')
const CLAUDE_BASH_GUARDS_SCRIPT = path.join(adapterDirectory, 'claude-bash-guards.sh')

function runCore(hookCase: HookCase, command: string, extraEnvironment: EnvironmentOverrides = {}): RunResult {
  return run(hookCase, 'bash', [ALLOW_SCRIPT], { env: { HOOK_COMMAND: command, ...extraEnvironment } })
}

function runAdapter(hookCase: HookCase, stdin: string): RunResult {
  return runHookScript(hookCase, CLAUDE_BASH_GUARDS_SCRIPT, stdin)
}

function copilotStdin(command: string): string {
  return jsonDumps({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } })
}

// hooks-config を空の設定で用意する。
function setUpCore(hookCase: HookCase): void {
  hooksConfig(hookCase).write({})
}

describe('reviewer-clone-allow.sh', () => {
  describe('core: 定型の clone を許可する', () => {
    it('https の URL を渡すと、exit 10 で自動許可の文言を返す', async () => {
      await explains('`reviewer-clone-allow.sh`（レビューの定型の `git clone` を自動で許可するスクリプト）のテストです。https の URL を渡した場合に、終了コード 10 で、標準出力に `allowed automatically` を含む文言を返すことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, ENVELOPE_CMD)
      })
      stepSync('exit 10 で自動許可の文言を返すことを確かめる', () => {
        expect(result.exitCode).toBe(10)
        expect(result.stdout).toContain('allowed automatically')
      })
    })

    it('git@ 形式の URL を渡すと、exit 10 を返す', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。`git@` 形式の URL を渡した場合に、自動許可を表す終了コード 10 を返すことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, 'git clone git@github.com:foo/bar.git .pecot/work/12/reviewer/bar')
      })
      stepSync('exit 10 を返すことを確かめる', () => {
        expect(result.exitCode).toBe(10)
      })
    })

    it('オプションが無いとき、exit 10 を返す', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。オプションを付けない `git clone` の場合に、自動許可を表す終了コード 10 を返すことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, 'git clone https://github.com/foo/bar .pecot/work/3/reviewer/bar')
      })
      stepSync('exit 10 を返すことを確かめる', () => {
        expect(result.exitCode).toBe(10)
      })
    })

    it('末尾のスラッシュと名前のドットがあっても、exit 10 を返す', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。clone 先の末尾にスラッシュがあり、名前にドットを含む場合でも、自動許可を表す終了コード 10 を返すことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, 'git clone https://github.com/foo/bar.js .pecot/work/788/reviewer/bar.js/')
      })
      stepSync('exit 10 を返すことを確かめる', () => {
        expect(result.exitCode).toBe(10)
      })
    })

    it('等号つきのオプションでも、exit 10 を返す', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。`--depth=1` のように等号で値を指定したオプションを付けた場合でも、自動許可を表す終了コード 10 を返すことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        const command = 'git clone --depth=1 --branch=v1.0 https://github.com/foo/bar .pecot/work/788/reviewer/bar'
        return runCore(hookCase, command)
      })
      stepSync('exit 10 を返すことを確かめる', () => {
        expect(result.exitCode).toBe(10)
      })
    })
  })

  describe('core: 許可リスト内のオプション', () => {
    it.for([
      { label: '--branch の空白区切り', command: 'git clone --branch main https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '--single-branch', command: 'git clone --single-branch https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '--no-tags', command: 'git clone --no-tags https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '--quiet', command: 'git clone --quiet https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '--filter の等号つき', command: 'git clone --filter=blob:none https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '--filter の空白区切り', command: 'git clone --filter tree:0 https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '--depth と --single-branch の併用', command: 'git clone --depth 1 --single-branch https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
    ])('許可リスト内のオプション（$label）を付けても、exit 10 を返す', async (row) => {
      await explains(`\`reviewer-clone-allow.sh\` のテストです。許可リスト内のオプション（${row.label}）を付けた場合に、自動許可を表す終了コード 10 を返すことを確認します。`)
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, row.command)
      })
      stepSync('exit 10 を返すことを確かめる', () => {
        expect(result.exitCode).toBe(10)
      })
    })
  })

  describe('core: 許可リスト外のオプション', () => {
    it.for([
      { label: '--upload-pack', command: 'git clone --upload-pack=/bin/sh https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '--template', command: 'git clone --template=/etc/passwd https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '--separate-git-dir', command: 'git clone --separate-git-dir=/tmp/x https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '--recurse-submodules', command: 'git clone --recurse-submodules https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
      { label: '許可リストにない --verbose', command: 'git clone --verbose https://github.com/foo/bar .pecot/work/788/reviewer/bar' },
    ])('許可リスト外のオプション（$label）を付けると、許可せず何も出力しない', async (row) => {
      await explains(`\`reviewer-clone-allow.sh\` のテストです。許可リスト外のオプション（${row.label}）を付けた場合に、許可せず、標準出力に何も出力しないことを確認します。`)
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, row.command)
      })
      stepSync('許可せず何も出力しないことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toBe('')
      })
    })
  })

  describe('core: clone 先の書き方', () => {
    it('clone 先が ./ で始まるとき、exit 10 を返す', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。clone 先が `./` で始まる場合に、自動許可を表す終了コード 10 を返すことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, 'git clone https://github.com/foo/bar ./.pecot/work/788/reviewer/bar')
      })
      stepSync('exit 10 を返すことを確かめる', () => {
        expect(result.exitCode).toBe(10)
      })
    })

    it('clone 先がプロジェクト配下の絶対パスのとき、exit 10 を返す', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。clone 先がプロジェクト配下の絶対パスの場合に、自動許可を表す終了コード 10 を返すことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        const command = 'git clone https://github.com/foo/bar /workspaces/proj/.pecot/work/788/reviewer/bar'
        return runCore(hookCase, command, { HOOK_WORKING_DIR: '/workspaces/proj' })
      })
      stepSync('exit 10 を返すことを確かめる', () => {
        expect(result.exitCode).toBe(10)
      })
    })

    it('clone 先がプロジェクトの外の絶対パスのとき、許可せず何も出力しない', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。clone 先がプロジェクト外の絶対パスの場合に、許可せず、標準出力に何も出力しないことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        const command = 'git clone https://github.com/foo/bar /tmp/.pecot/work/788/reviewer/bar'
        return runCore(hookCase, command, { HOOK_WORKING_DIR: '/workspaces/proj' })
      })
      stepSync('許可せず何も出力しないことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toBe('')
      })
    })
  })

  describe('core: 定型の外', () => {
    it.for([
      { label: 'clone 先が reviewer 配下でない', command: 'git clone https://github.com/foo/bar .pecot/work/788/lib/bar' },
      { label: 'clone 先が /tmp 配下', command: 'git clone https://github.com/foo/bar /tmp/bar' },
      { label: 'clone 先が相対の名前だけ', command: 'git clone https://github.com/foo/bar bar' },
      { label: '&& でコマンドを連結している', command: `${ENVELOPE_CMD} && rm -rf important` },
      { label: '; でコマンドを連結している', command: 'git clone https://github.com/foo/bar .pecot/work/788/reviewer/bar; ls' },
      { label: 'コマンド置換を含む', command: 'git clone $(echo url) .pecot/work/788/reviewer/bar' },
      { label: 'clone 先に .. を含む', command: 'git clone https://github.com/foo/bar .pecot/work/788/reviewer/../escape' },
      { label: 'Issue 番号が数字でない', command: 'git clone https://github.com/foo/bar .pecot/work/abc/reviewer/bar' },
      { label: 'clone 以外のコマンド', command: 'git checkout main' },
    ])('コマンドが定型の外（$label）のとき、許可せず何も出力しない', async (row) => {
      await explains(`\`reviewer-clone-allow.sh\` のテストです。コマンドが定型の外（${row.label}）の場合に、許可せず、標準出力に何も出力しないことを確認します。`)
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, row.command)
      })
      stepSync('許可せず何も出力しないことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toBe('')
      })
    })

    it('コマンドが複数行のとき、許可せず何も出力しない', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。コマンドが複数行の場合に、許可せず、標準出力に何も出力しないことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, `${ENVELOPE_CMD}\nrm -rf important`)
      })
      stepSync('許可せず何も出力しないことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toBe('')
      })
    })
  })

  describe('core: HOOK_COMMAND と設定', () => {
    it('HOOK_COMMAND が空文字のとき、exit 2 で必須の旨を stderr に出す', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。環境変数 `HOOK_COMMAND` が空文字の場合に、終了コード 2 で終了し、標準エラー出力へ必須である旨を出力することを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return runCore(hookCase, '')
      })
      stepSync('exit 2 で必須の旨を stderr に出すことを確かめる', () => {
        expect(result.exitCode).toBe(2)
        expect(result.stdout).toBe('')
        expect(result.stderr).toContain('HOOK_COMMAND environment variable is required')
      })
    })

    it('HOOK_COMMAND が未設定のとき、exit 2 で必須の旨を stderr に出す', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。環境変数 `HOOK_COMMAND` が設定されていない場合に、終了コード 2 で終了し、標準エラー出力へ必須である旨を出力することを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        setUpCore(hookCase)
        return run(hookCase, 'bash', [ALLOW_SCRIPT], { env: { HOOK_COMMAND: undefined } })
      })
      stepSync('exit 2 で必須の旨を stderr に出すことを確かめる', () => {
        expect(result.exitCode).toBe(2)
        expect(result.stderr).toContain('HOOK_COMMAND environment variable is required')
      })
    })

    it('設定で無効にしたとき、許可せず何も出力しない', async () => {
      await explains('`reviewer-clone-allow.sh` のテストです。設定で `reviewer-clone-allow` が `false` の場合は、許可せず、標準出力に何も出力しないことを確認します。')
      const result = stepSync('reviewer-clone-allow.sh を動かす', () => {
        const hookCase = createHookCase()
        hooksConfig(hookCase).write({ 'reviewer-clone-allow': false })
        return runCore(hookCase, ENVELOPE_CMD)
      })
      stepSync('許可せず何も出力しないことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toBe('')
      })
    })
  })

  describe('claude-bash-guards: allow JSON と deny ガード', () => {
    it('定型の clone のとき、allow を返す', async () => {
      await explains('`claude-bash-guards.sh` 経由の自動許可のテストです。レビューの定型の `git clone` を渡した場合に、`allow` の判定と `PreToolUse` のイベント名を出力することを確認します。')
      const result = stepSync('claude-bash-guards.sh を動かす', () => {
        const hookCase = createHookCase()
        claudeProjectDirectory(hookCase)
        setUpCore(hookCase)
        return runAdapter(hookCase, jsonDumps({ tool_input: { command: ENVELOPE_CMD } }))
      })
      stepSync('allow を返すことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toContain('"permissionDecision": "allow"')
        expect(result.stdout).toContain('"hookEventName": "PreToolUse"')
      })
    })

    it('git-no-verify-check を有効にして --no-verify つきの commit のとき、deny が優先され allow は出ない', async () => {
      await explains('`claude-bash-guards.sh` 経由の自動許可のテストです。`git-no-verify-check` を有効にして `--no-verify` つきの `git commit` を渡した場合に、`deny` の判定を優先し、`allow` は出力しないことを確認します。')
      const result = stepSync('claude-bash-guards.sh を動かす', () => {
        const hookCase = createHookCase()
        claudeProjectDirectory(hookCase)
        hooksConfig(hookCase).write({ 'git-no-verify-check': true })
        return runAdapter(hookCase, jsonDumps({ tool_input: { command: 'git commit --no-verify -m x' } }))
      })
      stepSync('deny が優先され allow は出ないことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toContain('"permissionDecision": "deny"')
        expect(result.stdout).not.toContain('"permissionDecision": "allow"')
      })
    })

    it('無害なコマンドのとき、何も出力しない', async () => {
      await explains('`claude-bash-guards.sh` 経由の自動許可のテストです。無害なコマンド（`ls -la`）を渡した場合に、標準出力に何も出力しないことを確認します。')
      const result = stepSync('claude-bash-guards.sh を動かす', () => {
        const hookCase = createHookCase()
        claudeProjectDirectory(hookCase)
        setUpCore(hookCase)
        return runAdapter(hookCase, jsonDumps({ tool_input: { command: 'ls -la' } }))
      })
      stepSync('何も出力しないことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toBe('')
      })
    })

    it('定型の形に && が付くと、allow が出ない', async () => {
      await explains('`claude-bash-guards.sh` 経由の自動許可のテストです。定型の `git clone` に `&& rm -rf important` を連結した場合に、`allow` の判定を出力しないことを確認します。')
      const result = stepSync('claude-bash-guards.sh を動かす', () => {
        const hookCase = createHookCase()
        claudeProjectDirectory(hookCase)
        setUpCore(hookCase)
        return runAdapter(hookCase, jsonDumps({ tool_input: { command: `${ENVELOPE_CMD} && rm -rf important` } }))
      })
      stepSync('allow が出ないことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).not.toContain('permissionDecision')
      })
    })
  })

  describe('Copilot CLI の snake_case の入力', () => {
    it('定型の clone のとき、allow を返す', async () => {
      await explains('Copilot CLI の入力（snake_case のキー）のテストです。レビューの定型の `git clone` を渡した場合に、`allow` の判定を出力することを確認します。')
      const result = stepSync('claude-bash-guards.sh を動かす', () => {
        const hookCase = createHookCase()
        claudeProjectDirectory(hookCase)
        setUpCore(hookCase)
        return runAdapter(hookCase, copilotStdin(ENVELOPE_CMD))
      })
      stepSync('allow を返すことを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toContain('"permissionDecision": "allow"')
      })
    })

    it('git-no-verify-check を有効にして --no-verify つきの commit のとき、deny が優先される', async () => {
      await explains('Copilot CLI の入力（snake_case のキー）のテストです。`git-no-verify-check` を有効にして `--no-verify` つきの `git commit` を渡した場合に、`deny` の判定を優先することを確認します。')
      const result = stepSync('claude-bash-guards.sh を動かす', () => {
        const hookCase = createHookCase()
        claudeProjectDirectory(hookCase)
        hooksConfig(hookCase).write({ 'git-no-verify-check': true })
        return runAdapter(hookCase, copilotStdin('git commit --no-verify -m x'))
      })
      stepSync('deny が優先されることを確かめる', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toContain('"permissionDecision": "deny"')
      })
    })
  })
})
