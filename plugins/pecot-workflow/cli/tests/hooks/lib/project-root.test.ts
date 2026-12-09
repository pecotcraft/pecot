/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// lib/core/project-root.sh の解決順のテスト。
// 入力 JSON の .cwd → CLAUDE_PROJECT_DIR → プロセスの pwd の順に試す。
// GIT_* を外した `git rev-parse --show-toplevel` が成功した最初の値を export し、どれも git 外なら変更しない。
import { mkdirSync, realpathSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { EnvironmentOverrides, HookCase } from '../_helpers/environment.js'
import { gitRepository } from '../_helpers/git.js'
import { coreDirectory } from '../_helpers/paths.js'
import { runShell } from '../_helpers/run.js'
import { jsonDumps } from '../_helpers/text.js'
import { explains } from '../../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

const UNSET = '<unset>'
const PROJECT_ROOT_SH = path.join(coreDirectory, 'project-root.sh')

interface ResolveOptions {
  readonly cwd: string
  // undefined のとき、CLAUDE_PROJECT_DIR を外す
  readonly projectDirectory: string | undefined
  readonly extraEnvironment?: EnvironmentOverrides
}

// project-root.sh を source した後の CLAUDE_PROJECT_DIR を返す（未設定は UNSET）。
function resolve(hookCase: HookCase, payload: unknown, options: ResolveOptions): string {
  const inputJson = payload === undefined ? '' : jsonDumps(payload)
  const result = runShell(hookCase, 'source "$1" "$2"; printf "%s" "${CLAUDE_PROJECT_DIR-$3}"', [PROJECT_ROOT_SH, inputJson, UNSET], {
    cwd: options.cwd,
    env: { CLAUDE_PROJECT_DIR: options.projectDirectory, ...options.extraEnvironment },
  })
  if (result.exitCode !== 0) throw new Error(`bash が ${String(result.exitCode)} で終わりました: ${result.stderr}`)
  return result.stdout
}

function real(target: string): string {
  return realpathSync(target)
}

describe('project-root.sh', () => {
  it('tool の cwd がサブディレクトリのとき、そのリポの toplevel に解決する', async () => {
    await explains('`project-root.sh`（`CLAUDE_PROJECT_DIR` を解決するスクリプト）のテストです。ツールの `cwd` がリポジトリのサブディレクトリの場合に、そのリポジトリのルートに解決することを確認します。')
    const { hookCase, repository, sub, session } = givenStepSync('サブディレクトリを持つツールのリポとセッションのリポがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase, 'tool-repo')
      const sub = path.join(repository, 'a', 'b')
      mkdirSync(sub, { recursive: true })
      const session = gitRepository(hookCase, 'session-repo')
      return { hookCase, repository, sub, session }
    })
    const resolved = whenStepSync('サブディレクトリの cwd を project-root.sh で解決する', () => resolve(hookCase, { cwd: sub }, { cwd: hookCase.temporaryPath, projectDirectory: session }))
    thenStepSync('そのリポの toplevel に解決される', () => {
      expect(resolved).toBe(real(repository))
    })
  })

  it('cwd が git の外のとき、CLAUDE_PROJECT_DIR にフォールバックする', async () => {
    await explains('`project-root.sh` のテストです。`cwd` が git リポジトリの外の場合に、`CLAUDE_PROJECT_DIR` のリポジトリのルートにフォールバックすることを確認します。')
    const { hookCase, session, sub, loose } = givenStepSync('セッションのリポと git の外のディレクトリがある', () => {
      const hookCase = createHookCase()
      const session = gitRepository(hookCase, 'session-repo')
      const sub = path.join(session, 'sub')
      mkdirSync(sub)
      const loose = path.join(hookCase.temporaryPath, 'loose')
      mkdirSync(loose)
      return { hookCase, session, sub, loose }
    })
    const resolved = whenStepSync('git の外の cwd を project-root.sh で解決する', () => resolve(hookCase, { cwd: loose }, { cwd: hookCase.temporaryPath, projectDirectory: sub }))
    thenStepSync('CLAUDE_PROJECT_DIR のリポの toplevel にフォールバックされる', () => {
      expect(resolved).toBe(real(session))
    })
  })

  it('cwd と CLAUDE_PROJECT_DIR のどちらも無いとき、プロセスの pwd にフォールバックする', async () => {
    await explains('`project-root.sh` のテストです。入力の `cwd` と `CLAUDE_PROJECT_DIR` のどちらもない場合に、プロセスの現在のディレクトリのリポジトリのルートにフォールバックすることを確認します。')
    const { hookCase, repository, sub } = givenStepSync('サブディレクトリを持つ pwd のリポがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase, 'pwd-repo')
      const sub = path.join(repository, 'deep')
      mkdirSync(sub)
      return { hookCase, repository, sub }
    })
    const resolved = whenStepSync('cwd と CLAUDE_PROJECT_DIR の無い状態で解決する', () => resolve(hookCase, { session_id: 's' }, { cwd: sub, projectDirectory: undefined }))
    thenStepSync('プロセスの pwd のリポの toplevel にフォールバックされる', () => {
      expect(resolved).toBe(real(repository))
    })
  })

  it('すべて git の外のとき、CLAUDE_PROJECT_DIR は未設定のままにする', async () => {
    await explains('`project-root.sh` のテストです。すべての候補が git リポジトリの外の場合に、`CLAUDE_PROJECT_DIR` を未設定のままにすることを確認します。')
    const { hookCase, loose } = givenStepSync('git の外のディレクトリがある', () => {
      const hookCase = createHookCase()
      const loose = path.join(hookCase.temporaryPath, 'loose')
      mkdirSync(loose)
      return { hookCase, loose }
    })
    const resolved = whenStepSync('すべて git の外の状態で解決する', () => resolve(hookCase, { cwd: loose }, { cwd: loose, projectDirectory: undefined }))
    thenStepSync('CLAUDE_PROJECT_DIR は未設定のままになっている', () => {
      expect(resolved).toBe(UNSET)
    })
  })

  it('すべて git の外のとき、渡された CLAUDE_PROJECT_DIR を保つ', async () => {
    await explains('`project-root.sh` のテストです。すべての候補が git リポジトリの外の場合に、渡された `CLAUDE_PROJECT_DIR` の値を変更しないことを確認します。')
    const { hookCase, loose, given } = givenStepSync('git の外のディレクトリが 2 つある', () => {
      const hookCase = createHookCase()
      const loose = path.join(hookCase.temporaryPath, 'loose')
      mkdirSync(loose)
      const given = path.join(hookCase.temporaryPath, 'given')
      mkdirSync(given)
      return { hookCase, loose, given }
    })
    const resolved = whenStepSync('すべて git の外で CLAUDE_PROJECT_DIR を渡して解決する', () => resolve(hookCase, { cwd: loose }, { cwd: loose, projectDirectory: given }))
    thenStepSync('渡された CLAUDE_PROJECT_DIR が保たれる', () => {
      expect(resolved).toBe(given)
    })
  })

  it('入力が空のとき、CLAUDE_PROJECT_DIR を使う', async () => {
    await explains('`project-root.sh` のテストです。入力が空の場合に、`CLAUDE_PROJECT_DIR` のリポジトリのルートを使うことを確認します。')
    const { hookCase, session } = givenStepSync('セッションのリポがある', () => {
      const hookCase = createHookCase()
      return { hookCase, session: gitRepository(hookCase, 'session-repo') }
    })
    const resolved = whenStepSync('空の入力で解決する', () => resolve(hookCase, undefined, { cwd: hookCase.temporaryPath, projectDirectory: session }))
    thenStepSync('CLAUDE_PROJECT_DIR のリポの toplevel が使われる', () => {
      expect(resolved).toBe(real(session))
    })
  })

  it('GIT_DIR が export されていても、漏らさない', async () => {
    await explains('`project-root.sh` のテストです。環境変数 `GIT_DIR` と `GIT_WORK_TREE` が設定されていても、その値の影響を受けず、`cwd` のリポジトリのルートに解決することを確認します。')
    // pre-push 等で GIT_DIR が export されていても cwd 側の toplevel を返す。
    const { hookCase, repository, other } = givenStepSync('ツールのリポと別のリポがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase, 'tool-repo')
      const other = gitRepository(hookCase, 'other-repo')
      return { hookCase, repository, other }
    })
    const resolved = whenStepSync('GIT_DIR を export した状態で解決する', () => resolve(hookCase, { cwd: repository }, {
      cwd: hookCase.temporaryPath,
      projectDirectory: undefined,
      extraEnvironment: { GIT_DIR: path.join(other, '.git'), GIT_WORK_TREE: other },
    }))
    thenStepSync('GIT_DIR に影響されず cwd のリポの toplevel に解決される', () => {
      expect(resolved).toBe(real(repository))
    })
  })
})
