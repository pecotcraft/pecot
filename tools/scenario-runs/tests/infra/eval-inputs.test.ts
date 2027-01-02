/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { readEvalInputs } from '../../src/infra/eval-inputs.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

// features/pw-skill-pr.feature のパスと、support/eval/pw-skill-pr/ のファイルを用意する
function featureWithInputs(files: Readonly<Record<string, string>>): string {
  const features = mkdtempSync(path.join(tmpdir(), 'scenario-runs-inputs-'))
  onTestFinished(() => {
    rmSync(features, { recursive: true, force: true })
  })
  const directory = path.join(features, 'support/eval/pw-skill-pr')
  if (Object.keys(files).length > 0) mkdirSync(directory, { recursive: true })
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(directory, name), content)
  return path.join(features, 'pw-skill-pr.feature')
}

describe('readEvalInputs', () => {
  it('steps.json の step の文ごとに、ファイルの中身を返す', async () => {
    await explains('@eval の step の入力のファイルを読む処理のテストです。step の文ごとにファイルの中身を返し、doc string と同じ文にするため末尾の改行を 1 つだけ除くことを確認します。')
    const feature = givenStepSync('依頼の文と採点の定義のファイルがある', () => featureWithInputs({
      'steps.json': JSON.stringify({ '利用者が PR の作成を依頼する': 'request.md', 'PR が Issue を閉じる': 'closes.md' }),
      'request.md': 'PR を作ってください\n',
      'closes.md': '---\ntype: regex\n---\n\n',
    }))
    const inputs = whenStepSync('入力のファイルを読む', () => readEvalInputs(feature))
    thenStepSync('step の文ごとの中身を返す', () => {
      expect([...inputs.contents]).toEqual([['利用者が PR の作成を依頼する', 'PR を作ってください'], ['PR が Issue を閉じる', '---\ntype: regex\n---\n']])
    })
  })

  it('ディレクトリが無いと、空を返す', async () => {
    await explains('@eval の step の入力のファイルを読む処理のテストです。doc string だけを使う .feature では、入力のファイルが無くてもエラーにならないことを確認します。')
    const feature = givenStepSync('入力のファイルのディレクトリが無い', () => featureWithInputs({}))
    const inputs = whenStepSync('入力のファイルを読む', () => readEvalInputs(feature))
    thenStepSync('空を返す', () => {
      expect(inputs.contents.size).toBe(0)
    })
  })

  it.for([
    { name: 'steps.json に記載したファイルが無い', files: { 'steps.json': '{"依頼する": "request.md"}' }, message: 'steps.json のファイルがありません: request.md' },
    { name: 'steps.json に記載していないファイルがある', files: { 'steps.json': '{}', 'request.md': '依頼' }, message: 'steps.json に記載していないファイルがあります: request.md' },
    { name: 'steps.json が配列になっている', files: { 'steps.json': '[]' }, message: 'オブジェクトで書いてください' },
    { name: 'steps.json が無い', files: { 'request.md': '依頼' }, message: 'JSON のファイルを読めません' },
  ])('$name と、エラーにする', async ({ files, message }) => {
    await explains('@eval の step の入力のファイルを読む処理のテストです。step の文とファイルの対応が決まらない場合に、原因を示すエラーになることを確認します。')
    const feature = givenStepSync('対応が決まらない入力のファイルがある', () => featureWithInputs(files))
    const thrown = whenStepSync('入力のファイルを読む', () => thrownMessage(() => readEvalInputs(feature)))
    thenStepSync('原因を示すエラーになる', () => {
      expect(thrown).toContain(message)
    })
  })
})
