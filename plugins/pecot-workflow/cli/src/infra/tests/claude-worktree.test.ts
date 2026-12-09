import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { GitCommandError } from '@pecot/workflow-core/infra/git.js'
import { OsError } from '@pecot/workflow-core/infra/os-error.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { createGitRepository, gitForTest } from '../../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { claudeWorktreeBranch, isWorktreeEnvironment } from '../claude-worktree.js'

useIsolatedEnvironment()

function thrownError(action: () => void): unknown {
  try {
    action()
  }
  catch (error: unknown) {
    return error
  }
  return new Error('例外が投げられなかった')
}

// メインの worktree と、その外に置いたサブの worktree
function repositoryWithWorktree(files: Readonly<Record<string, string>>): { readonly repository: string, readonly worktree: string } {
  const repository = createGitRepository(files)
  const worktree = path.join(makeTemporaryDirectory(), 'elsewhere')
  gitForTest(repository, ['worktree', 'add', '-q', '-b', 'other', worktree])
  return { repository, worktree }
}

describe('isWorktreeEnvironment', () => {
  it('メインの worktree では false、サブの worktree では true を返す（実 git）', async () => {
    await explains('サブの worktree かどうかを判定する `isWorktreeEnvironment` のテストです。メインの worktree のパスでは `false`、サブの worktree のパスでは `true` を返すことを確認します。')
    const { repository, worktree } = givenStepSync('メインの worktree と、サブの worktree がある', () => repositoryWithWorktree({ 'README.md': 'x' }))
    const isInMain = whenStepSync('メインの worktree で判定する', () => isWorktreeEnvironment(repository))
    const isInSub = whenStepSync('サブの worktree で判定する', () => isWorktreeEnvironment(worktree))
    thenStepSync('メインでは false、サブでは true になっている', () => {
      expect(isInMain).toBe(false)
      expect(isInSub).toBe(true)
    })
  })

  it('サブディレクトリでは、相対パスをプロセスの作業ディレクトリ基準で解決する（Python と同じ挙動）', async () => {
    await explains('サブの worktree かどうかを判定する `isWorktreeEnvironment` のテストです。サブディレクトリを渡した場合に、git が返す相対パスをプロセスの作業ディレクトリで解決するため、メインの worktree でも `true` になることを確認します。')
    const { repository, worktree } = givenStepSync('サブディレクトリを持つメインの worktree と、サブの worktree がある', () => repositoryWithWorktree({ 'sub/a.txt': 'x' }))
    // git-dir は絶対パス、git-common-dir は ../.git になり、解決先が食い違うのでメイン WT のサブディレクトリでも true になる
    const isInMain = whenStepSync('メインの worktree のサブディレクトリで判定する', () => isWorktreeEnvironment(path.join(repository, 'sub')))
    const isInSub = whenStepSync('サブの worktree のサブディレクトリで判定する', () => isWorktreeEnvironment(path.join(worktree, 'sub')))
    thenStepSync('どちらも true になっている', () => {
      expect(isInMain).toBe(true)
      expect(isInSub).toBe(true)
    })
  })

  it('git リポジトリの外では、GitCommandError を投げる', async () => {
    await explains('サブの worktree かどうかを判定する `isWorktreeEnvironment` のテストです。git リポジトリの外で実行した場合に、git の標準エラー出力を持つ `GitCommandError` が発生することを確認します。')
    const directory = givenStepSync('git リポジトリの外のディレクトリがある', () => makeTemporaryDirectory())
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
  it('Claude Code が作成した .claude/worktrees/<name> では、worktree-<name> を返す', async () => {
    await explains('Claude Code の worktree のブランチを求める `claudeWorktreeBranch` のテストです。`.claude/worktrees/<name>` の worktree では、ブランチを切り替えても `worktree-<name>` を返すことを確認します。')
    const worktree = givenStepSync('.claude/worktrees の下に worktree があり、機能ブランチに移してある', () => {
      const repository = createGitRepository()
      const added = path.join(repository, '.claude', 'worktrees', 'bold-oak')
      gitForTest(repository, ['worktree', 'add', '-q', '-b', 'worktree-bold-oak', added])
      gitForTest(added, ['switch', '-q', '-c', 'feature/x'])
      return added
    })
    const branch = whenStepSync('戻り先のブランチを求める', () => claudeWorktreeBranch(worktree))
    thenStepSync('worktree-bold-oak になっている', () => {
      expect(branch).toBe('worktree-bold-oak')
    })
  })

  it('.claude/worktrees のフォルダ名の + を / に戻したブランチがあれば、その名前を返す', async () => {
    await explains('Claude Code の worktree のブランチを求める `claudeWorktreeBranch` のテストです。フォルダ名が `team+task` の場合に、`+` を `/` に戻した `worktree-team/task` のブランチがあれば、その名前を返すことを確認します。')
    const worktree = givenStepSync('フォルダ名に + を含む worktree がある', () => {
      const repository = createGitRepository()
      const added = path.join(repository, '.claude', 'worktrees', 'team+task')
      gitForTest(repository, ['worktree', 'add', '-q', '-b', 'worktree-team/task', added])
      return added
    })
    const branch = whenStepSync('戻り先のブランチを求める', () => claudeWorktreeBranch(worktree))
    thenStepSync('+ を / に戻した worktree-team/task となっている', () => {
      expect(branch).toBe('worktree-team/task')
    })
  })

  it('.claude/worktrees/<name> でも、worktree-<name> のブランチが存在しなければ undefined を返す', async () => {
    await explains('Claude Code の worktree のブランチを求める `claudeWorktreeBranch` のテストです。`.claude/worktrees/<name>` の worktree で、`worktree-<name>` のブランチが存在しない場合に、`undefined` を返すことを確認します。')
    const worktree = givenStepSync('worktree-<name> でないブランチ名の worktree がある', () => {
      const repository = createGitRepository()
      const added = path.join(repository, '.claude', 'worktrees', 'bold-oak')
      gitForTest(repository, ['worktree', 'add', '-q', '-b', 'renamed', added])
      return added
    })
    const branch = whenStepSync('戻り先のブランチを求める', () => claudeWorktreeBranch(worktree))
    thenStepSync('undefined になっている', () => {
      expect(branch).toBeUndefined()
    })
  })

  it('git リポジトリの外では、undefined を返す', async () => {
    await explains('Claude Code の worktree のブランチを求める `claudeWorktreeBranch` のテストです。git リポジトリの外では、例外を投げずに `undefined` を返すことを確認します。')
    const directory = givenStepSync('git リポジトリの外のディレクトリがある', () => makeTemporaryDirectory())
    const branch = whenStepSync('戻り先のブランチを求める', () => claudeWorktreeBranch(directory))
    thenStepSync('undefined になっている', () => {
      expect(branch).toBeUndefined()
    })
  })

  it.for([
    { name: 'wt2', parent: 'wt2' },
    { name: 'base', parent: 'base' },
    { name: 'elsewhere', parent: 'elsewhere' },
  ])('置き場所の親の名前が $name の worktree では、undefined を返す', async (row) => {
    await explains(`Claude Code の worktree のブランチを求める \`claudeWorktreeBranch\` のテストです。\`.claude/worktrees\` の外の、親の名前が \`${row.parent}\` の worktree では、親の名前によらず \`undefined\` を返すことを確認します。`)
    const worktree = givenStepSync('.claude/worktrees の外に worktree がある', () => {
      const repository = createGitRepository()
      const added = path.join(makeTemporaryDirectory(), row.parent, 'myrepo')
      gitForTest(repository, ['worktree', 'add', '-q', '-b', row.parent, added])
      return added
    })
    const branch = whenStepSync('戻り先のブランチを求める', () => claudeWorktreeBranch(worktree))
    thenStepSync('undefined になっている', () => {
      expect(branch).toBeUndefined()
    })
  })

  it('メインの worktree では、undefined を返す', async () => {
    await explains('Claude Code の worktree のブランチを求める `claudeWorktreeBranch` のテストです。メインの worktree のパスを渡した場合に、`undefined` を返すことを確認します。')
    const repository = givenStepSync('メインの worktree がある', () => createGitRepository())
    const branch = whenStepSync('戻り先のブランチを求める', () => claudeWorktreeBranch(repository))
    thenStepSync('undefined になっている', () => {
      expect(branch).toBeUndefined()
    })
  })
})
