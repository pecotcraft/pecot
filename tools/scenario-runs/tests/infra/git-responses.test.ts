/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
// git の出力を読む処理を、git のテストダブルで確かめる。実物の git とのやり取りは git.test.ts が確かめる
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished } from 'vitest'

import { installFakeResponses, printNul, unexpectedFakeCalls } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import type { FakeResponse } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { repositoryFiles, workingTreeBlobs } from '../../src/infra/git.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

const KEPT = 'a'.repeat(40)
const CHANGED = 'b'.repeat(40)

interface Prepared {
  readonly root: string
  readonly bin: string
}

// 普通のファイル 2 つとリンク 1 つを持つディレクトリと、決めた引数にだけ応答する git
function directoryWithGit(responses: readonly FakeResponse[]): Prepared {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-git-'))
  const before = process.env['PATH']
  onTestFinished(() => {
    process.env['PATH'] = before
    rmSync(directory, { recursive: true, force: true })
  })
  const [root, bin] = [path.join(directory, 'repository'), path.join(directory, 'bin')]
  mkdirSync(root)
  mkdirSync(bin)
  writeFileSync(path.join(root, 'kept.md'), 'kept\n')
  writeFileSync(path.join(root, 'changed.md'), 'after\n')
  symlinkSync('kept.md', path.join(root, 'link.md'))
  installFakeResponses(bin, 'git', responses)
  process.env['PATH'] = `${bin}${path.delimiter}${before ?? ''}`
  return { root, bin }
}

describe('git の出力の読み取り', () => {
  it('git が返したファイルの一覧から、リンクを除き、重複をまとめ、作業ツリーに無いファイルを残す', async () => {
    await explains('作業ツリーのファイルの一覧のテストです。git がリンク・重複したパス・削除したファイルを返す場合に、リンクだけを除き、同じパスを 1 つにまとめて返すことを確認します。')
    const { root, bin } = givenStepSync('リンクと重複と削除したファイルを返す git がある', () => directoryWithGit([
      { pattern: '\'ls-files -z --cached --others --exclude-standard\'', body: printNul(['kept.md', 'link.md', 'kept.md', 'deleted.md']) },
    ]))
    const files = whenStepSync('作業ツリーのファイルを求める', () => repositoryFiles(root))
    thenStepSync('リンクと重複を除いて返す', () => {
      expect(files).toEqual(['kept.md', 'deleted.md'])
      expect(unexpectedFakeCalls(bin, 'git')).toEqual([])
    })
  })

  it('普通のファイルのパスだけを git に渡し、返った SHA を渡した順にパスと対にする', async () => {
    await explains('作業ツリーの blob の SHA のテストです。リンクと存在しないファイルを含む一覧を渡した場合に、普通のファイルだけを git に渡し、返った SHA をパスと対にすることを確認します。')
    const { root, bin } = givenStepSync('標準入力のパスを確かめて SHA を返す git がある', () => directoryWithGit([
      { pattern: '\'hash-object --stdin-paths\'', body: `[ "$(cat)" = "$(printf 'kept.md\\nchanged.md')" ] || exit 98\nprintf '%s\\n' ${KEPT} ${CHANGED}` },
    ]))
    const blobs = whenStepSync('blob の SHA を求める', () => workingTreeBlobs(root, ['kept.md', 'link.md', 'missing.md', 'changed.md']))
    thenStepSync('普通のファイルの SHA だけを返す', () => {
      expect(blobs).toEqual(new Map([['kept.md', KEPT], ['changed.md', CHANGED]]))
      expect(unexpectedFakeCalls(bin, 'git')).toEqual([])
    })
  })

  it('普通のファイルが 1 つも無いと、git を起動せずに空の対応を返す', async () => {
    await explains('作業ツリーの blob の SHA のテストです。存在しないファイルとリンクだけを渡した場合に、git を起動せずに空の対応を返すことを確認します。')
    const { root, bin } = givenStepSync('どの引数にも応答しない git がある', () => directoryWithGit([]))
    const blobs = whenStepSync('blob の SHA を求める', () => workingTreeBlobs(root, ['link.md', 'missing.md']))
    thenStepSync('git を起動せずに空の対応を返す', () => {
      expect(blobs).toEqual(new Map())
      expect(unexpectedFakeCalls(bin, 'git')).toEqual([])
    })
  })
})
