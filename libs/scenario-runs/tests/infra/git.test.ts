/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { byCodePoint } from '../../src/domain/record.js'
import { filesChangedFromMain, filesDifferingFromHead, findRepositoryRoot, headBlobs, headCommit, isOnBranch, repositoryFiles, workingTreeBlobs } from '../../src/infra/git.js'
import { explains } from '../_helpers/explains.js'
import { temporaryRepository } from '../_helpers/repository.js'
import type { TemporaryRepository } from '../_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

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
  it('リポのルート・HEAD の commit・HEAD の blob の SHA を返す', async () => {
    await explains('git の読み取りのテストです。リポの下のディレクトリから呼んだ場合に、リポのルート・HEAD の commit・HEAD のすべてのファイルの blob の SHA を返すことを確認します。')
    const repository = givenStepSync('ファイルを commit したリポがある', () => repositoryWithFiles())
    const read = whenStepSync('下のディレクトリからルートと HEAD を読む', () => ({
      root: findRepositoryRoot(path.join(repository.root, 'dir')),
      commit: headCommit(repository.root),
      blobs: headBlobs(repository.root),
    }))
    thenStepSync('ルートと HEAD の値を返す', () => {
      expect(read.root).toBe(repository.git('rev-parse', '--show-toplevel').trim())
      expect(read.commit).toBe(repository.git('rev-parse', 'HEAD').trim())
      expect(read.blobs.get('dir/name with space.md')).toBe(blobOf(repository, 'dir/name with space.md'))
      expect(new Set(read.blobs.keys())).toEqual(new Set(['.gitignore', 'changed.md', 'deleted.md', 'dir/name with space.md', 'kept.md']))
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

  it('HEAD と違うファイルは、変えたもの・消したもの・HEAD に無いものを返す', async () => {
    await explains('HEAD との比較のテストです。変えたファイル・消したファイル・HEAD に無いファイル・変えていないファイルを渡した場合に、変えていないファイル以外を返すことを確認します。')
    const repository = givenStepSync('リポに変えたファイル・消したファイル・新しいファイルがある', () => {
      const created = repositoryWithFiles()
      created.write('changed.md', 'after\n')
      created.write('new.md', 'new\n')
      rmSync(path.join(created.root, 'deleted.md'))
      return created
    })
    const differing = whenStepSync('HEAD と比べる', () => filesDifferingFromHead(repository.root, ['kept.md', 'changed.md', 'deleted.md', 'new.md']))
    thenStepSync('変えていないファイル以外を返す', () => {
      expect(differing).toEqual(['changed.md', 'deleted.md', 'new.md'])
    })
  })

  it('main との分岐点から変わったファイルと、ブランチの上の commit を求める', async () => {
    await explains('main との差分の読み取りのテストです。main から分けたブランチに commit と未追跡のファイルがある場合に、分岐点から変わったファイルを返し、ブランチの上の commit だけを main に無い commit と判定することを確認します。')
    const given = givenStepSync('main から分けたブランチに commit と未追跡のファイルがあり、main も先に進んでいる', () => {
      const repository = repositoryWithFiles()
      const onMain = repository.git('rev-parse', 'HEAD').trim()
      repository.git('switch', '--quiet', '--create', 'feature')
      repository.write('changed.md', 'after\n')
      const onBranch = repository.commit('branch')
      repository.git('switch', '--quiet', 'main')
      repository.write('main-only.md', 'main\n')
      repository.commit('main')
      repository.git('switch', '--quiet', 'feature')
      repository.write('new.md', 'new\n')
      return { repository, onMain, onBranch }
    })
    const read = whenStepSync('変わったファイルと commit の場所を求める', () => ({
      changed: filesChangedFromMain(given.repository.root).toSorted(byCodePoint),
      onBranch: isOnBranch(given.repository.root, given.onBranch),
      onMain: isOnBranch(given.repository.root, given.onMain),
    }))
    thenStepSync('ブランチの変更だけを返し、ブランチの commit だけを true にする', () => {
      expect(read).toEqual({ changed: ['changed.md', 'new.md'], onBranch: true, onMain: false })
    })
  })
})
