/**
@module-tag component-integration
*/
// infra/slidev-project/fs.ts の、既存のプロジェクトの置き換えと、ディレクトリの内外の判定の test。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp の一時ディレクトリ配下だけ */
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import { isInsideDirectory, replaceProjectDirectory } from '../fs.js'

testFeature('PV-MCP-SLIDE_CREATE')

const temporaryRoot = useTemporaryDirectory('pecotv-slidev-project-fs-')

afterEach(() => {
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

function makeProject(name: string, content: string): string {
  const directory = temporaryRoot('work', name)
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'slides.md'), content, 'utf8')
  return directory
}

describe('replaceProjectDirectory', () => {
  it('既存のプロジェクトを新しいものに置き換え、退避したディレクトリを残さない', async () => {
    await explains('`replaceProjectDirectory` のテストです。既存のプロジェクトがある場合に、新しい内容に置き換わり、退避に使ったディレクトリが残らないことを確認します。')
    const { staging, destination } = givenStepSync('既存のプロジェクトと、組み立て済みの一時ディレクトリがある', () => ({
      staging: makeProject('.talk.creating', 'new'),
      destination: makeProject('talk', 'old'),
    }))
    const leftover = await whenStep('置き換える', async () => await replaceProjectDirectory(staging, destination))
    thenStepSync('新しい内容だけが残る', () => {
      expect(leftover).toBeUndefined()
      expect(readFileSync(path.join(destination, 'slides.md'), 'utf8')).toBe('new')
      expect(readdirSync(temporaryRoot('work'))).toEqual(['talk'])
    })
  })

  it('新しいプロジェクトの移動に失敗すると、既存のプロジェクトを元の場所に戻す', async () => {
    await explains('`replaceProjectDirectory` の失敗のテストです。組み立て済みのディレクトリが存在しない場合に、既存のプロジェクトの場所と内容が元に戻ることを確認します。')
    const destination = givenStepSync('既存のプロジェクトだけがある', () => makeProject('talk', 'old'))
    const rejected = await whenStep('存在しない一時ディレクトリで置き換える', () => rejectionOf(replaceProjectDirectory(temporaryRoot('work', '.missing'), destination)))
    thenStepSync('失敗し、既存のプロジェクトが元のまま残る', () => {
      expect(rejected).toBeInstanceOf(Error)
      expect(readFileSync(path.join(destination, 'slides.md'), 'utf8')).toBe('old')
      expect(readdirSync(temporaryRoot('work'))).toEqual(['talk'])
    })
  })
})

interface InsideCase {
  readonly name: string
  readonly target: string
  readonly expected: boolean
}

const INSIDE_CASES: readonly InsideCase[] = [
  { name: '同じディレクトリ', target: 'talk', expected: true },
  { name: '中のディレクトリ', target: 'talk/theme', expected: true },
  { name: '名前の先頭が同じ別のディレクトリ', target: 'talk-theme', expected: false },
  { name: '親のディレクトリ', target: '.', expected: false },
  { name: '外から中を指す symlink', target: 'link-into-talk', expected: true },
  { name: '中から外を指す symlink', target: 'talk/link-to-outside', expected: true },
]

describe('isInsideDirectory', () => {
  it.for(INSIDE_CASES)('$name は、$expected と判定する', async ({ name, target, expected }) => {
    await explains(`\`isInsideDirectory\` のテストです。対象が${name}の場合に、\`${String(expected)}\` を返すことを確認します。`)
    const base = givenStepSync('プロジェクトと、名前が似たディレクトリと、両方向の symlink がある', () => {
      mkdirSync(temporaryRoot('work', 'talk', 'theme'), { recursive: true })
      mkdirSync(temporaryRoot('work', 'talk-theme'), { recursive: true })
      symlinkSync(temporaryRoot('work', 'talk', 'theme'), temporaryRoot('work', 'link-into-talk'))
      symlinkSync(temporaryRoot('work', 'talk-theme'), temporaryRoot('work', 'talk', 'link-to-outside'))
      return temporaryRoot('work')
    })
    const isInside = await whenStep('中にあるかを判定する', async () => await isInsideDirectory(path.join(base, 'talk'), path.join(base, target)))
    thenStepSync('期待した判定になる', () => {
      expect(isInside).toBe(expected)
    })
  })
})
