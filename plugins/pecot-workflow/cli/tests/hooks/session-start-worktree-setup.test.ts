/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// session-start-worktree-setup.sh のテスト。Claude Code が作る worktree（.claude/worktrees/<name>）でだけ setup を流す。
// 流すのは main worktree の worktree-config.json の setup_command で、成功したら git の管理ディレクトリに印を置く。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase, hooksConfig } from './_helpers/environment.js'
import type { HookCase } from './_helpers/environment.js'
import { gitOrThrow, gitRepository } from './_helpers/git.js'
import { runHookEntry } from './_helpers/run.js'
import type { RunResult } from './_helpers/run.js'
import { readOutput } from '../../../../../libs/interface-spec/src/vitest/attach.js'
import { explains } from '../_helpers/explains.js'
import { stepSync } from '../_helpers/step.js'

const ENTRY = 'session-start-worktree-setup.sh'
const COUNT_FILE = 'setup-count.txt'
const COUNTING_SETUP = `echo ran >> ${COUNT_FILE}`

interface Layout {
  readonly main: string
  readonly worktree: string
}

function writeWorktreeConfig(main: string, config: Readonly<Record<string, unknown>>): void {
  mkdirSync(path.join(main, '.pecot', 'config'), { recursive: true })
  writeFileSync(path.join(main, '.pecot', 'config', 'worktree-config.json'), JSON.stringify({ version: 3, links: [], ...config }))
}

const COUNTING_CONFIG = { setup_command: COUNTING_SETUP }

// main worktree と、その下の .claude/worktrees/bold-oak の worktree を作る
function claudeWorktree(hookCase: HookCase, config: Readonly<Record<string, unknown>>): Layout {
  return stepSync('Claude Code の worktree を用意する', () => {
    const main = gitRepository(hookCase, 'main')
    writeWorktreeConfig(main, config)
    const worktree = path.join(main, '.claude', 'worktrees', 'bold-oak')
    gitOrThrow(hookCase, main, ['worktree', 'add', '-q', '-b', 'worktree-bold-oak', worktree])
    return { main, worktree }
  })
}

function startSession(hookCase: HookCase, cwd: string, source = 'startup'): RunResult {
  return runHookEntry(hookCase, ENTRY, { hook_event_name: 'SessionStart', source, cwd, session_id: 's1' }, { cwd })
}

function gitPath(hookCase: HookCase, worktree: string, name: string): string {
  return gitOrThrow(hookCase, worktree, ['rev-parse', '--path-format=absolute', '--git-path', name]).stdout.trim()
}

function runCount(directory: string): number {
  const file = path.join(directory, COUNT_FILE)
  return existsSync(file) ? readOutput(file).split('\n').filter(line => line !== '').length : 0
}

describe('session-start-worktree-setup.sh', () => {
  it('.claude/worktrees/<name> の最初のセッション開始で、worktree のルートで setup を流し、印を置く', async () => {
    await explains('`session-start-worktree-setup.sh` のテストです。`.claude/worktrees/<name>` で最初にセッションを開始した場合に、worktree のルートで setup を実行し、完了の印を置くことを確認します。')
    const hookCase = createHookCase()
    hooksConfig(hookCase)
    const { worktree } = claudeWorktree(hookCase, COUNTING_CONFIG)

    const result = stepSync('.claude/worktrees の worktree で初めてセッションを開始する', () => startSession(hookCase, worktree))

    stepSync('setup を流し印を置いたことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain(`note: ran the worktree setup command: ${COUNTING_SETUP}`)
      expect(runCount(worktree)).toBe(1)
      expect(existsSync(gitPath(hookCase, worktree, 'pecot-worktree-setup'))).toBe(true)
    })
  })

  it('印があると、もう一度は流さない', async () => {
    await explains('`session-start-worktree-setup.sh` のテストです。完了の印がすでにある worktree で 2 回目のセッションを開始した場合に、setup を再び実行せず、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    hooksConfig(hookCase)
    const { worktree } = claudeWorktree(hookCase, COUNTING_CONFIG)

    stepSync('最初のセッションを開始する', () => {
      startSession(hookCase, worktree)
    })
    const second = stepSync('2 回目のセッションを開始する', () => startSession(hookCase, worktree, 'resume'))

    stepSync('setup を流し直さないことを確かめる', () => {
      expect(second.exitCode).toBe(0)
      expect(second.stdout).toBe('')
      expect(runCount(worktree)).toBe(1)
    })
  })

  it('setup が失敗すると、印を置かずに warning とログのパスを出し、次のセッション開始でもう一度流す', async () => {
    await explains('`session-start-worktree-setup.sh` のテストです。setup が失敗した場合は、印を置かず、警告とログのパスを出力し、次のセッション開始で setup を再び実行することを確認します。')
    const hookCase = createHookCase()
    hooksConfig(hookCase)
    const { worktree } = claudeWorktree(hookCase, { setup_command: `${COUNTING_SETUP}; echo broken >&2; exit 3` })

    const first = stepSync('失敗する setup のセッションを開始する', () => startSession(hookCase, worktree))
    const log = stepSync('ログのパスを求める', () => gitPath(hookCase, worktree, 'pecot-worktree-setup.log'))

    stepSync('警告とログを出し印を置かないことを確かめる', () => {
      expect(first.exitCode).toBe(0)
      expect(first.stdout).toContain('warning: the worktree setup command failed (exit 3)')
      expect(first.stdout).toContain(`log: ${log}`)
      expect(readOutput(log)).toContain('broken')
      expect(existsSync(gitPath(hookCase, worktree, 'pecot-worktree-setup'))).toBe(false)
    })

    stepSync('次のセッションを開始する', () => {
      startSession(hookCase, worktree, 'resume')
    })
    stepSync('setup をもう一度流したことを確かめる', () => {
      expect(runCount(worktree)).toBe(2)
    })
  })

  it('setup_command_timeout を超えると、打ち切って印を置かずに warning を出す', async () => {
    await explains('`session-start-worktree-setup.sh` のテストです。setup が `setup_command_timeout` を超えた場合に、実行を打ち切り、印を置かずに警告を出力することを確認します。')
    const hookCase = createHookCase()
    hooksConfig(hookCase)
    const { worktree } = claudeWorktree(hookCase, { setup_command: 'sleep 5', setup_command_timeout: 1 })

    const result = stepSync('timeout 付きの setup のセッションを開始する', () => startSession(hookCase, worktree))

    stepSync('setup_command_timeout で打ち切り、警告を出し印を置かないことを確かめる', () => {
      expect(result.stdout).toContain('warning: the worktree setup command timed out after 1 seconds: sleep 5')
      expect(existsSync(gitPath(hookCase, worktree, 'pecot-worktree-setup'))).toBe(false)
    })
  })

  it.for([
    { name: 'setup_command_timeout が無い', config: { setup_command: 'sleep 5' } },
    { name: 'setup_command_timeout がフックの上限より長い', config: { setup_command: 'sleep 5', setup_command_timeout: 1000 } },
  ])('$name と、フックの上限で打ち切って warning を出す', async ({ config }) => {
    await explains('`session-start-worktree-setup.sh` のテストです。`setup_command_timeout` が無い場合と、フックの上限より長い場合に、フックの上限の秒数で setup を打ち切り、警告を出力することを確認します。')
    const hookCase = createHookCase()
    hooksConfig(hookCase)
    const { worktree } = claudeWorktree(hookCase, config)

    const result = stepSync('上限を 1 秒にしてセッションを開始する', () => runHookEntry(
      hookCase,
      ENTRY,
      { hook_event_name: 'SessionStart', source: 'startup', cwd: worktree, session_id: 's1' },
      { cwd: worktree, env: { PECOT_WORKTREE_SETUP_LIMIT: '1' } },
    ))

    stepSync('フックの上限で打ち切り、警告を出し印を置かないことを確かめる', () => {
      expect(result.stdout).toContain('warning: the worktree setup command timed out after 1 seconds: sleep 5')
      expect(existsSync(gitPath(hookCase, worktree, 'pecot-worktree-setup'))).toBe(false)
    })
  })

  it('.claude/worktrees の外のサブ worktree では流さない', async () => {
    await explains('`session-start-worktree-setup.sh` のテストです。`.claude/worktrees` の外にある worktree でセッションを開始した場合に、setup を実行せず、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    hooksConfig(hookCase)
    const worktree = stepSync('.claude/worktrees の外の worktree を用意する', () => {
      const main = gitRepository(hookCase, 'main')
      writeWorktreeConfig(main, { setup_command: COUNTING_SETUP })
      const created = path.join(hookCase.temporaryPath, 'wt1', 'main')
      gitOrThrow(hookCase, main, ['worktree', 'add', '-q', '-b', 'wt1', created])
      return created
    })

    const result = stepSync('.claude/worktrees の外の worktree でセッションを開始する', () => startSession(hookCase, worktree))

    stepSync('外の worktree で setup を流さないことを確かめる', () => {
      expect(result.stdout).toBe('')
      expect(runCount(worktree)).toBe(0)
    })
  })

  it('main worktree では流さない', async () => {
    await explains('`session-start-worktree-setup.sh` のテストです。main の worktree でセッションを開始した場合に、setup を実行せず、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    hooksConfig(hookCase)
    const { main } = claudeWorktree(hookCase, COUNTING_CONFIG)

    const result = stepSync('main の worktree でセッションを開始する', () => startSession(hookCase, main))

    stepSync('main の worktree で setup を流さないことを確かめる', () => {
      expect(result.stdout).toBe('')
      expect(runCount(main)).toBe(0)
    })
  })

  it('compact のセッション開始では流さない', async () => {
    await explains('`session-start-worktree-setup.sh` のテストです。`source` が `compact` のセッション開始の場合に、setup を実行せず、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    hooksConfig(hookCase)
    const { worktree } = claudeWorktree(hookCase, COUNTING_CONFIG)

    const result = stepSync('compact でセッションを開始する', () => startSession(hookCase, worktree, 'compact'))

    stepSync('compact で setup を流さないことを確かめる', () => {
      expect(result.stdout).toBe('')
      expect(runCount(worktree)).toBe(0)
    })
  })

  it('worktree-config.json に setup_command が無いと、何もしない', async () => {
    await explains('`session-start-worktree-setup.sh` のテストです。`worktree-config.json` に `setup_command` が無い場合に、何も実行せず、印も置かないことを確認します。')
    const hookCase = createHookCase()
    hooksConfig(hookCase)
    const { worktree } = claudeWorktree(hookCase, {})

    const result = stepSync('setup_command の無い設定でセッションを開始する', () => startSession(hookCase, worktree))

    stepSync('setup_command が無いと何もしないことを確かめる', () => {
      expect(result.stdout).toBe('')
      expect(existsSync(gitPath(hookCase, worktree, 'pecot-worktree-setup'))).toBe(false)
    })
  })

  it('hooks-config.json で worktree-setup を切ると、流さない', async () => {
    await explains('`session-start-worktree-setup.sh` のテストです。`hooks-config.json` で `worktree-setup` を `false` にした場合は、setup を実行せず、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    stepSync('worktree-setup を無効にした設定を置く', () => {
      hooksConfig(hookCase).write({ 'worktree-setup': false })
    })
    const { worktree } = claudeWorktree(hookCase, COUNTING_CONFIG)

    const result = stepSync('worktree-setup を無効にした設定でセッションを開始する', () => startSession(hookCase, worktree))

    stepSync('無効な設定で setup を流さないことを確かめる', () => {
      expect(result.stdout).toBe('')
      expect(runCount(worktree)).toBe(0)
    })
  })
})
