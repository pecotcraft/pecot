/**
@module-tag system-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { byCodePoint } from '../../src/domain/record.js'
import { repositoryFiles, workingTreeBlobs } from '../../src/infra/git.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { temporaryRepository } from '../_helpers/repository.js'
import type { TemporaryRepository } from '../_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

function repositoryWithFiles(): TemporaryRepository {
  const repository = temporaryRepository()
  onTestFinished(() => {
    repository.remove()
  })
  repository.write('.gitignore', 'ignored.txt\n')
  repository.write('kept.md', 'kept\n')
  repository.write('changed.md', 'before\n')
  repository.write('deleted.md', 'deleted\n')
  repository.write('dir/name with space.md', 'space\n')
  repository.commit('initial')
  return repository
}

function blobOf(repository: TemporaryRepository, file: string): string {
  return repository.git('rev-parse', `HEAD:${file}`).trim()
}

describe('git', () => {
  it('commit した直後の作業ツリーのファイルは、commit したファイルと同じになる', async () => {
    await explains('作業ツリーのファイルの一覧のテストです。commit の後に変更が無い場合に、commit したファイルだけを返すことを確認します。')
    const repository = givenStepSync('リポに、commit していない変更が無い', repositoryWithFiles)
    const files = whenStepSync('作業ツリーのファイルを求める', () => repositoryFiles(repository.root))
    thenStepSync('commit したファイルだけを返す', () => {
      expect(files.toSorted(byCodePoint)).toEqual(['.gitignore', 'changed.md', 'deleted.md', 'dir/name with space.md', 'kept.md'])
    })
  })

  it('作業ツリーのファイルは、無視するもの・リンクを除き、消したものと未追跡のものを含む', async () => {
    await explains('作業ツリーのファイルの一覧のテストです。未追跡・無視・シンボリックリンク・消したファイルがある場合に、無視するファイルとリンクを除き、消したファイルと未追跡のファイルを含めて返すことを確認します。')
    const repository = givenStepSync('リポに未追跡・無視・リンク・消したファイルがある', () => {
      const created = repositoryWithFiles()
      created.write('new.md', 'new\n')
      created.write('ignored.txt', 'ignored\n')
      symlinkSync('kept.md', path.join(created.root, 'link.md'))
      rmSync(path.join(created.root, 'deleted.md'))
      return created
    })
    const files = whenStepSync('作業ツリーのファイルを求める', () => repositoryFiles(repository.root))
    thenStepSync('無視とリンクを除いて返す', () => {
      expect(files.toSorted(byCodePoint)).toEqual(['.gitignore', 'changed.md', 'deleted.md', 'dir/name with space.md', 'kept.md', 'new.md'])
    })
  })

  it('作業ツリーの blob の SHA は、普通のファイルだけを求める', async () => {
    await explains('作業ツリーの blob の SHA のテストです。変えたファイル・無いファイル・シンボリックリンクを渡した場合に、普通のファイルだけの blob の SHA を返すことを確認します。')
    const repository = givenStepSync('リポに変えたファイルとリンクがある', () => {
      const created = repositoryWithFiles()
      created.write('changed.md', 'after\n')
      symlinkSync('kept.md', path.join(created.root, 'link.md'))
      return created
    })
    const blobs = whenStepSync('blob の SHA を求める', () => ({
      some: workingTreeBlobs(repository.root, ['kept.md', 'changed.md', 'missing.md', 'link.md']),
      none: workingTreeBlobs(repository.root, ['missing.md']),
    }))
    thenStepSync('普通のファイルの今の内容の SHA を返す', () => {
      expect(blobs.some).toEqual(new Map([
        ['kept.md', blobOf(repository, 'kept.md')],
        ['changed.md', repository.git('hash-object', 'changed.md').trim()],
      ]))
      expect(blobs.none).toEqual(new Map())
    })
  })
})
