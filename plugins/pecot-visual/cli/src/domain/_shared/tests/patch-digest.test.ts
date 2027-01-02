/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { digestPatch, sortPatchDigests } from '../patch-digest.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

describe('digestPatch', () => {
  it('パッチの内容の SHA-256 を、hash として返す', async () => {
    await explains('パッチファイルのダイジェストを作成する `digestPatch` のテストです。ファイル名と内容を渡した場合に、内容の SHA-256 を `hash` に持つ、ファイル名とのペアを返すことを確認します。')
    const content = givenStepSync('内容が abc のパッチファイルがある', () => new TextEncoder().encode('abc'))
    const digest = whenStepSync('パッチのダイジェストを作成する', () => digestPatch('a+1.0.0.patch', content))
    thenStepSync('ファイル名と内容の SHA-256 のペアを返す', () => {
      expect(digest).toEqual({
        file: 'a+1.0.0.patch',
        hash: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      })
    })
  })
})

describe('sortPatchDigests', () => {
  it('ダイジェストを file の昇順に並べ、元の配列は変更しない', async () => {
    await explains('パッチのダイジェストを並べ替える `sortPatchDigests` のテストです。`file` の昇順に並べ替えた配列を返し、渡した元の配列は変更しないことを確認します。')
    const input = givenStepSync('file が b と a の順に並んだダイジェストの配列がある', () => [{ file: 'b', hash: '2' }, { file: 'a', hash: '1' }])
    const sorted = whenStepSync('ダイジェストを並べ替える', () => sortPatchDigests(input))
    thenStepSync('file の昇順に並べ、元の配列は変更しない', () => {
      expect(sorted.map(digest => digest.file)).toEqual(['a', 'b'])
      expect(input.map(digest => digest.file)).toEqual(['b', 'a'])
    })
  })
})
