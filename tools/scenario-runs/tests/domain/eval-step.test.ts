/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { stepInput, stepKind, unusedInputs } from '../../src/domain/eval-step.js'
import type { StepKind } from '../../src/domain/eval-step.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

describe('stepKind', () => {
  it('種類の決まらない step を、直前の step と同じ種類にする', async () => {
    await explains('@eval の Scenario の step の種類を決める処理のテストです。`*` の step とその後の And のように種類が Unknown の step は、直前の step の種類を引き継ぐことを確認します。')
    const types = givenStepSync('Given・*・And・When・Then・* の順に step がある', () => ['Context', 'Unknown', 'Unknown', 'Action', 'Outcome', 'Unknown'])
    const kinds = whenStepSync('順に種類を求める', () => {
      const found: (StepKind | undefined)[] = []
      for (const type of types) found.push(stepKind(type, found.at(-1)))
      return found
    })
    thenStepSync('* と And が、直前の step の種類になる', () => {
      expect(kinds).toEqual(['Context', 'Context', 'Context', 'Action', 'Outcome', 'Outcome'])
    })
  })

  it('直前の step が無い * には、種類を決めない', async () => {
    await explains('@eval の Scenario の step の種類を決める処理のテストです。Scenario の先頭の `*` のように、引き継ぐ種類が無いときは undefined を返すことを確認します。')
    const type = givenStepSync('先頭の step が * になっている', () => 'Unknown')
    const kind = whenStepSync('種類を求める', () => stepKind(type, undefined))
    thenStepSync('種類が決まらない', () => {
      expect(kind).toBeUndefined()
    })
  })
})

describe('stepInput', () => {
  it.for([
    { name: 'doc string だけがある', documentString: 'doc string の文', files: [], expected: 'doc string の文' },
    { name: '入力のファイルだけがある', documentString: undefined, files: ['利用者が依頼する'], expected: 'ファイルの文' },
    { name: 'どちらも無い', documentString: undefined, files: ['別の step'], expected: undefined },
  ])('$name とき、step に渡す文を返す', async ({ documentString, files, expected }) => {
    await explains('@eval の step に渡す文を選ぶ処理のテストです。doc string か入力のファイルのどちらかにある文を返し、どちらにも無ければ undefined を返すことを確認します。')
    const contents = givenStepSync('step の入力がある', () => new Map(files.map(text => [text, 'ファイルの文'])))
    const input = whenStepSync('step に渡す文を求める', () => stepInput('利用者が依頼する', documentString, contents))
    thenStepSync('期待した文を返す', () => {
      expect(input).toBe(expected)
    })
  })

  it('doc string と入力のファイルの両方があると、エラーにする', async () => {
    await explains('@eval の step に渡す文を選ぶ処理のテストです。どちらの文を使うかが決まらない、両方がある step をエラーにすることを確認します。')
    const contents = givenStepSync('同じ step の文が、入力のファイルにもある', () => new Map([['利用者が依頼する', 'ファイルの文']]))
    const message = whenStepSync('step に渡す文を求める', () => thrownMessage(() => stepInput('利用者が依頼する', 'doc string の文', contents)))
    thenStepSync('両方にあることを示すエラーになる', () => {
      expect(message).toContain('両方にあります: 利用者が依頼する')
    })
  })
})

describe('unusedInputs', () => {
  it('Scenario のどの step とも一致しない文を返す', async () => {
    await explains('入力のファイルの使い忘れを見つける処理のテストです。Then の文だけを変更した場合に、変更の前の文を返すことを確認します。')
    const contents = givenStepSync('変更の前の Then の文が、steps.json にある', () => new Map([['利用者が依頼する', '依頼'], ['計画が届く', '採点の定義']]))
    const unused = whenStepSync('Scenario の step と比べる', () => unusedInputs(contents, [{ text: '利用者が依頼する' }, { text: '計画が投稿される' }]))
    thenStepSync('変更の前の Then の文を返す', () => {
      expect(unused).toEqual(['計画が届く'])
    })
  })
})
