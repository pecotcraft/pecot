import { rm } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { step, stepSync } from '../../interface-spec/src/vitest/step.ts'
import { cdbGetAll, openCaseFrames } from '../lib/rules/no-omitted-argument/case-frames.ts'
import { writeCdb } from './helpers/cdb.ts'
import { explains } from './helpers/explains.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

const RECORD = ['直す/なおす:動1', 'なおす', '直す/なおす', '直受1', 'ガ', '5:8 137:4', '時間:3', 'ヲ', '21462:3486 4797:2203 ', '', 'ト＊', '5520:2', '補文:3', 'ガ', '9:9', '', ''].join('\0')

describe('openCaseFrames', () => {
  let directory: string | undefined

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  async function dictionary(): Promise<string> {
    const created = await temporaryDirectory()
    directory = created
    const data = Buffer.from(`ほかの記録${RECORD}`, 'utf8')
    const offset = Buffer.byteLength('ほかの記録', 'utf8')
    await writeIn(created, 'cf.dat', data)
    // 同じ表に入る語を増やし、ハッシュの違う語を飛ばして探す場合も通す
    const others = Array.from({ length: 2000 }, (_, index): [string, string] => [`語${String(index)}/ご`, String(index)])
    writeCdb(path.join(created, 'cf.db'), [['直す/なおす', `${String(offset)}:${String(data.length - offset)}`], ['重複/ちょうふく', '1'], ['重複/ちょうふく', '2'], ...others])
    return created
  }

  it('述語の用法ごとに、格と用例を読み、格の印の＊を外して最初の並びだけを残す', async () => {
    await explains('京都大学格フレームを読む `openCaseFrames` のテストです。`cf.db` の位置から `cf.dat` の用法を読み、格ごとの用例を返すことを確認します。')
    const caseFrames = openCaseFrames(await step('格フレームの辞書を用意する', () => dictionary()))
    const first = stepSync('述語の格フレームを読む', () => caseFrames.framesOf('直す/なおす'))
    const second = stepSync('同じ述語の格フレームをもう一度読む', () => caseFrames.framesOf('直す/なおす'))
    stepSync('用法と格と用例を比べる', () => {
      expect(second).toBe(first)
      expect(first).toEqual(new Map([['直す/なおす:動1', new Map([
        ['ガ', ['5:8', '137:4']],
        ['ヲ', ['21462:3486', '4797:2203']],
        ['ト', ['5520:2']],
      ])]]))
      expect(caseFrames.framesOf('無い/ない')).toEqual(new Map())
    })
  })

  it('CDB の同じキーの値をすべて返し、無いキーには空を返す', async () => {
    await explains('CDB を読む `cdbGetAll` のテストです。同じキーの値を書いた順にすべて返し、存在しないキーには空の配列を返すことを確認します。')
    const file = path.join(await step('格フレームの辞書を用意する', () => dictionary()), 'cf.db')
    stepSync('キーの値を比べる', () => {
      expect(cdbGetAll(file, '重複/ちょうふく')).toEqual(['1', '2'])
      expect(cdbGetAll(file, '語1999/ご')).toEqual(['1999'])
      expect(cdbGetAll(file, '無い語/ないご')).toEqual([])
    })
  })
})
