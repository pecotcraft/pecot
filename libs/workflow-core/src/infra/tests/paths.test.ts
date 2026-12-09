/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
import { mkdirSync, rmdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { ProjectRootNotFoundError } from '../../domain/errors.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../tests/_helpers/environment.js'
import { createGitRepository } from '../../../tests/_helpers/git-repository.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import {
  ACTIVE_PROJECT_FILENAME,
  PECOT_DIR,
  PECOT_GITIGNORE_FILENAME,
  CONFIG_DIR,
  HOOKS_CONFIG_FILENAME,
  projectRoot,
  resolveRealPath,
  STATE_DIR,
  WORK_DIR,
} from '../paths.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

useIsolatedEnvironment()

describe('パス定数', () => {
  it('.pecot 配下の各定数は、決まった相対パスの値になる', async () => {
    await explains('`.pecot` 配下のパス定数のテストです。`PECOT_DIR` や `STATE_DIR` などの各定数が、決められた相対パスの文字列になることを確認します。')
    const constants = givenStepSync('.pecot 配下のパス定数がある', () => ({
      PECOT_DIR,
      STATE_DIR,
      WORK_DIR,
      CONFIG_DIR,
      HOOKS_CONFIG_FILENAME,
      ACTIVE_PROJECT_FILENAME,
      PECOT_GITIGNORE_FILENAME,
    }))
    const values = whenStepSync('各定数の値を読む', () => ({ ...constants }))
    thenStepSync('各定数が決まった相対パスの文字列になる', () => {
      expect(values.PECOT_DIR).toBe('.pecot')
      expect(values.STATE_DIR).toBe('.pecot/state')
      expect(values.WORK_DIR).toBe('.pecot/work')
      expect(values.CONFIG_DIR).toBe('.pecot/config')
      expect(values.HOOKS_CONFIG_FILENAME).toBe('.pecot/config/hooks-config.json')
      expect(values.ACTIVE_PROJECT_FILENAME).toBe('.pecot/config/projects/.active')
      expect(values.PECOT_GITIGNORE_FILENAME).toBe('.pecot/.gitignore')
    })
  })
})

describe('projectRoot', () => {
  it('CLAUDE_PROJECT_DIR が設定されている場合は、その値をプロジェクトルートにする', async () => {
    await explains('プロジェクトルートを返す `projectRoot` のテストです。環境変数 `CLAUDE_PROJECT_DIR` を設定した場合に、その値を返すことを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    givenStepSync('CLAUDE_PROJECT_DIR にそのディレクトリを設定している', () => {
      setEnvironment({ CLAUDE_PROJECT_DIR: directory })
    })
    const root = whenStepSync('プロジェクトルートを求める', () => projectRoot())
    thenStepSync('設定したディレクトリを返す', () => {
      expect(root).toBe(directory)
    })
  })

  it('CLAUDE_PROJECT_DIR は、git のルートより優先する', async () => {
    await explains('`projectRoot` のテストです。`CLAUDE_PROJECT_DIR` と git のルートの両方が存在する場合に、`CLAUDE_PROJECT_DIR` の値を返すことを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    const repository = givenStepSync('git のリポジトリがある', () => createGitRepository())
    givenStepSync('CLAUDE_PROJECT_DIR に一時ディレクトリを設定している', () => {
      setEnvironment({ CLAUDE_PROJECT_DIR: directory })
    })
    const root = whenStepSync('git のリポジトリを cwd にしてプロジェクトルートを求める', () => projectRoot({ cwd: repository }))
    thenStepSync('CLAUDE_PROJECT_DIR の値を返す', () => {
      expect(root).toBe(directory)
    })
  })

  it('環境変数が存在しない場合は、git のルートを返す', async () => {
    await explains('`projectRoot` のテストです。`CLAUDE_PROJECT_DIR` を設定していない場合に、`cwd` を含む git リポジトリのルートを返すことを確認します。')
    const repository = givenStepSync('git のリポジトリがある', () => createGitRepository())
    const root = whenStepSync('git のリポジトリを cwd にしてプロジェクトルートを求める', () => projectRoot({ cwd: repository }))
    thenStepSync('git のリポジトリのルートを返す', () => {
      expect(root).toBe(repository)
    })
  })

  it('cwd を指定しない場合は、呼び出し元の作業ディレクトリを基準にする', async () => {
    await explains('`projectRoot` のテストです。`cwd` を指定せず、git リポジトリの中で実行した場合は、そのリポジトリのルートを返すことを確認します。')
    const repository = givenStepSync('git のリポジトリがある', () => createGitRepository())
    const previous = process.cwd()
    try {
      givenStepSync('作業ディレクトリがそのリポジトリの中にある', () => {
        process.chdir(repository)
      })
      const root = whenStepSync('cwd を指定せずにプロジェクトルートを求める', () => projectRoot())
      thenStepSync('作業ディレクトリのリポジトリのルートを返す', () => {
        expect(root).toBe(repository)
      })
    }
    finally {
      process.chdir(previous)
    }
  })

  it('git の外で環境変数も存在しない場合は、ProjectRootNotFoundError を発生させる', async () => {
    await explains('`projectRoot` のテストです。git リポジトリの外で `CLAUDE_PROJECT_DIR` も設定していない場合に、対処法を示すメッセージを持つ `ProjectRootNotFoundError` が発生することを確認します。')
    const directory = givenStepSync('git の外の一時ディレクトリがある', () => makeTemporaryDirectory())
    const outcome = whenStepSync('そのディレクトリを cwd にしてプロジェクトルートを求める', () => outcomeOf(() => projectRoot({ cwd: directory })))
    thenStepSync('対処法を示すメッセージの ProjectRootNotFoundError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(ProjectRootNotFoundError)
      expect(() => replay(outcome)).toThrow('project root not found: run inside a git repository or set the CLAUDE_PROJECT_DIR environment variable')
    })
  })

  it('作業ディレクトリが削除されている場合は、git のルートを得られず ProjectRootNotFoundError を発生させる', async () => {
    await explains('`projectRoot` のテストです。作業ディレクトリが削除された状態で呼び出した場合に、`ProjectRootNotFoundError` が発生することを確認します。')
    const removed = givenStepSync('作業ディレクトリにするディレクトリがある', () => {
      const created = path.join(makeTemporaryDirectory(), 'removed')
      mkdirSync(created)
      return created
    })
    const previous = process.cwd()
    try {
      givenStepSync('作業ディレクトリがそのディレクトリになっている', () => {
        process.chdir(removed)
      })
      whenStepSync('作業ディレクトリを削除する', () => {
        rmdirSync(removed)
      })
      const outcome = whenStepSync('プロジェクトルートを求める', () => outcomeOf(() => projectRoot()))
      thenStepSync('ProjectRootNotFoundError を発生させる', () => {
        expect(() => replay(outcome)).toThrow(ProjectRootNotFoundError)
      })
    }
    finally {
      process.chdir(previous)
    }
  })

  it('CLAUDE_PROJECT_DIR の末尾のスラッシュ・重複したスラッシュ・. を、正規化して返す', async () => {
    await explains('`projectRoot` のテストです。`CLAUDE_PROJECT_DIR` が `/a//b/./c/` の場合に、`/a/b/c` に正規化して返すことを確認します。')
    givenStepSync('CLAUDE_PROJECT_DIR に重複したスラッシュと . と末尾のスラッシュを含むパスを設定している', () => {
      setEnvironment({ CLAUDE_PROJECT_DIR: '/a//b/./c/' })
    })
    const root = whenStepSync('プロジェクトルートを求める', () => projectRoot())
    thenStepSync('正規化したパスを返す', () => {
      expect(root).toBe('/a/b/c')
    })
  })

  it('環境変数 GIT_DIR が別の場所を指していても、cwd を基準に解決する', async () => {
    await explains('`projectRoot` のテストです。`GIT_DIR` が存在しないパスを指していても、`cwd` を基準にした git のルートを返すことを確認します。')
    const repository = givenStepSync('git のリポジトリがある', () => createGitRepository())
    givenStepSync('GIT_DIR に存在しないパスを設定している', () => {
      setEnvironment({ GIT_DIR: path.join(repository, 'nonexistent.git') })
    })
    const root = whenStepSync('git のリポジトリを cwd にしてプロジェクトルートを求める', () => projectRoot({ cwd: repository }))
    thenStepSync('cwd を基準にした git のルートを返す', () => {
      expect(root).toBe(repository)
    })
  })
})

describe('projectRoot（cwd が無くなっているとき）', () => {
  it('指定した cwd が存在しない場合は、ProjectRootNotFoundError を発生させる', async () => {
    await explains('`projectRoot` のテストです。存在しない `cwd` を指定し、git のルートも得られない場合に、`ProjectRootNotFoundError` が発生することを確認します。')
    const removed = givenStepSync('存在しないディレクトリのパスがある', () => path.join(makeTemporaryDirectory(), 'removed'))
    const outcome = whenStepSync('存在しないディレクトリを cwd にしてプロジェクトルートを求める', () => outcomeOf(() => projectRoot({ cwd: removed })))
    thenStepSync('ProjectRootNotFoundError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(ProjectRootNotFoundError)
    })
  })
})

describe('resolveRealPath', () => {
  it('存在しないパスは、存在する最も深い親ディレクトリの実パスに、残りをそのままつなぐ', async () => {
    await explains('実パスを解決する `resolveRealPath` のテストです。シンボリックリンクの下に存在しないパスを指定した場合に、リンク先の実パスに残りの部分をつないだパスを返すことを確認します。')
    const root = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    const link = path.join(root, 'link')
    givenStepSync('実ディレクトリを指すシンボリックリンクがある', () => {
      mkdirSync(path.join(root, 'real'))
      symlinkSync(path.join(root, 'real'), link)
    })
    const resolved = whenStepSync('リンクの下の存在しないパスの実パスを求める', () => resolveRealPath(path.join(link, 'not', 'yet')))
    thenStepSync('リンク先の実パスに残りの部分をつないだパスを返す', () => {
      expect(resolved).toBe(path.join(root, 'real', 'not', 'yet'))
    })
  })

  it('シンボリックリンクが循環している場合は、ELOOP のエラーを発生させる', async () => {
    await explains('`resolveRealPath` のテストです。シンボリックリンクが循環している場合に、`ELOOP` を含む例外が発生することを確認します。')
    const root = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    givenStepSync('互いを指して循環するシンボリックリンクがある', () => {
      symlinkSync(path.join(root, 'b'), path.join(root, 'a'))
      symlinkSync(path.join(root, 'a'), path.join(root, 'b'))
    })
    const outcome = whenStepSync('循環するリンクの実パスを求める', () => outcomeOf(() => resolveRealPath(path.join(root, 'a'))))
    thenStepSync('ELOOP を含む例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(/ELOOP/u)
    })
  })
})
