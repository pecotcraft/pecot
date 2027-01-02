/**
@module-tag component-integration
*/
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { GitCommandError } from '@pecot/workflow-core/infra/git.js'
import { OsError } from '@pecot/workflow-core/infra/os-error.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { installFakeExecutable, prependToPath } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { claudeWorktreeBranch, isWorktreeEnvironment } from '../claude-worktree.js'

testFeature('PW-MCP-SESSION_FINISH')

useIsolatedEnvironment()

// git の外で実物の git が返すのと同じ終了コードと stderr の git のテストダブル
function installGit(body = 'echo "fatal: not a git repository (or any of the parent directories): .git" >&2\nexit 128\n'): void {
  const bin = makeTemporaryDirectory('pecot-fake-git-')
  installFakeExecutable(bin, 'git', body)
  prependToPath(bin)
}

function thrownError(action: () => void): unknown {
  try {
    action()
  }
  catch (error: unknown) {
    return error
  }
  return new Error('例外が投げられなかった')
}

describe('isWorktreeEnvironment', () => {
  it('サブディレクトリでは、相対パスをプロセスの作業ディレクトリ基準で解決する（Python と同じ挙動）', async () => {
    await explains('サブの worktree かどうかを判定する `isWorktreeEnvironment` のテストです。git が git-dir を絶対パス、git-common-dir を相対パスで返すサブディレクトリの場合に、メインの worktree でも `true` になることを確認します。')
    const directory = givenStepSync('git-dir は絶対パス、git-common-dir は ../.git を返す git がある', () => {
      const created = makeTemporaryDirectory()
      installGit(`if [ "$2" = --git-dir ]; then echo '${path.join(created, '.git')}'; else echo ../.git; fi\n`)
      return created
    })
    const isInSubdirectory = whenStepSync('サブディレクトリで判定する', () => isWorktreeEnvironment(directory))
    thenStepSync('true になっている', () => {
      expect(isInSubdirectory).toBe(true)
    })
  })

  it('git リポジトリの外では、GitCommandError を投げる', async () => {
    await explains('サブの worktree かどうかを判定する `isWorktreeEnvironment` のテストです。git リポジトリの外で実行した場合に、git の標準エラー出力を持つ `GitCommandError` が発生することを確認します。')
    const directory = givenStepSync('git リポジトリの外のエラーを返す git がある', () => {
      installGit()
      return makeTemporaryDirectory()
    })
    const error = whenStepSync('判定する', () => thrownError(() => isWorktreeEnvironment(directory)))
    thenStepSync('git の標準エラー出力を持つ GitCommandError になっている', () => {
      expect(error).toBeInstanceOf(GitCommandError)
      expect(error instanceof GitCommandError ? error.stderr : '').toMatch(/^fatal: not a git repository/u)
    })
  })

  it('git が存在しなければ、OsError を投げる', async () => {
    await explains('サブの worktree かどうかを判定する `isWorktreeEnvironment` のテストです。`PATH` に git が存在しない場合は、`GitCommandError` ではなく `OsError` が発生することを確認します。')
    givenStepSync('PATH に git が存在しない', () => {
      setEnvironment({ PATH: makeTemporaryDirectory('pecot-nogit-') })
    })
    const error = whenStepSync('判定する', () => thrownError(() => isWorktreeEnvironment('.')))
    thenStepSync('OsError になっている', () => {
      expect(error).toBeInstanceOf(OsError)
    })
  })
})

describe('claudeWorktreeBranch', () => {
  it('git リポジトリの外では、undefined を返す', async () => {
    await explains('Claude Code の worktree のブランチを求める `claudeWorktreeBranch` のテストです。git リポジトリの外では、例外を投げずに `undefined` を返すことを確認します。')
    const directory = givenStepSync('git リポジトリの外のエラーを返す git がある', () => {
      installGit()
      return makeTemporaryDirectory()
    })
    const branch = whenStepSync('戻り先のブランチを求める', () => claudeWorktreeBranch(directory))
    thenStepSync('undefined になっている', () => {
      expect(branch).toBeUndefined()
    })
  })

  it.for([
    { name: 'bold-oak', existing: 'worktree-bold-oak', expected: 'worktree-bold-oak' },
    { name: 'team+task', existing: 'worktree-team/task', expected: 'worktree-team/task' },
    { name: 'no-branch', existing: 'worktree-other', expected: undefined },
  ])('.claude/worktrees/$name の中で、ローカルのブランチが $existing だけだと、$expected を返す', async (row) => {
    await explains('Claude Code の worktree のブランチを求める `claudeWorktreeBranch` のテストです。フォルダ名の `+` を `/` と読み替えた名前も候補にし、ローカルに存在する `worktree-<名前>` のブランチだけを返すことを確認します。')
    const directory = givenStepSync('worktree のルートとローカルのブランチを答える git がある', () => {
      const toplevel = path.join(makeTemporaryDirectory(), '.claude', 'worktrees', row.name)
      installGit(`if [ "$1" = rev-parse ]; then echo '${toplevel}'; exit 0; fi\n[ "$4" = 'refs/heads/${row.existing}' ]\n`)
      return makeTemporaryDirectory()
    })
    const branch = whenStepSync('戻り先のブランチを求める', () => claudeWorktreeBranch(directory))
    thenStepSync('ブランチが期待どおりになっている', () => {
      expect(branch).toBe(row.expected)
    })
  })

  it('.claude/worktrees の外の worktree では、ブランチを探さずに undefined を返す', async () => {
    await explains('Claude Code の worktree のブランチを求める `claudeWorktreeBranch` のテストです。worktree のルートが `.claude/worktrees` の直下でない場合は、`undefined` を返すことを確認します。')
    const directory = givenStepSync('別の場所の worktree のルートを答える git がある', () => {
      const toplevel = path.join(makeTemporaryDirectory(), 'elsewhere', 'worktrees', 'demo')
      installGit(`if [ "$1" = rev-parse ]; then echo '${toplevel}'; exit 0; fi\nexit 0\n`)
      return makeTemporaryDirectory()
    })
    const branch = whenStepSync('戻り先のブランチを求める', () => claudeWorktreeBranch(directory))
    thenStepSync('undefined になっている', () => {
      expect(branch).toBeUndefined()
    })
  })
})
