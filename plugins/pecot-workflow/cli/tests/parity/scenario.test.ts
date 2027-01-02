/**
@module-tag component
*/
// 器の前提の確認。Node の build は要らない。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { kindOf, parseScenario } from './scenario.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const MINIMAL = `id: pr-show-ok
tool: pr_show
arguments: { pr_ref: acme/demo#1 }
`

// 例外を投げる処理を実行し、投げられた値を返す。投げなければ undefined を返す。
function captureError(action: () => unknown): unknown {
  try {
    action()
  }
  catch (error: unknown) {
    return error
  }
  return undefined
}

describe('parseScenario', () => {
  it('省略したキーには、既定値が設定される', async () => {
    await explains('シナリオの読み込みのテストです。省略した `setup` などのキーに、既定のリポジトリ設定や既定のディレクトリといった既定値が設定されることを確認します。')
    const text = givenStepSync('setup などのキーを省略したシナリオの入力がある', () => MINIMAL)
    const scenario = whenStepSync('シナリオを読み込む', () => parseScenario('pr-show-ok', text))
    thenStepSync('省略したキーに既定値が設定されている', () => {
      expect(scenario.tool).toBe('pr_show')
      expect(scenario.arguments).toEqual({ pr_ref: 'acme/demo#1' })
      expect(scenario.setup.repo).toEqual({ owner: 'acme', name: 'demo', host: 'ghes.example.com', branch: 'main', commits: [], branches: [], tags: [], files: {} })
      expect(scenario.setup.cwd).toBe('.')
      expect(scenario.setup.ghToken).toBeUndefined()
    })
  })

  it('arguments を省略すると、空のオブジェクトになる', async () => {
    await explains('シナリオの `arguments` の読み込みのテストです。`arguments` を省略したシナリオが、空のオブジェクトを渡すシナリオとして読み込まれることを確認します。')
    const text = givenStepSync('arguments を省略したシナリオの入力がある', () => 'id: pr-show-usage\ntool: pr_show\n')
    const scenario = whenStepSync('シナリオを読み込む', () => parseScenario('pr-show-usage', text))
    thenStepSync('arguments が空のオブジェクトになっている', () => {
      expect(scenario.arguments).toEqual({})
    })
  })

  it.each([
    ['id がファイル名と違う', 'pr-show-ok', MINIMAL.replace('pr-show-ok', 'pr-show-usage'), 'id がファイル名と違います'],
    ['id がツール名と kind の形でない', 'pr-show', MINIMAL.replace('pr-show-ok', 'pr-show'), 'id は'],
    ['未知の kind', 'pr-show-bad', MINIMAL.replace('pr-show-ok', 'pr-show-bad'), 'id は'],
    ['id が別のツールの名前で始まる', 'pr-read-ok', MINIMAL.replace('pr-show-ok', 'pr-read-ok'), 'id は'],
    ['tool が無い', 'pr-show-ok', 'id: pr-show-ok\n', 'tool が必要です'],
    ['未知のトップのキー', 'pr-show-ok', `${MINIMAL}extra: 1\n`, 'ルート に未知のキー'],
    ['CLI の形の command', 'pr-show-ok', `${MINIMAL}command: { path: [pr, show] }\n`, 'ルート に未知のキー'],
    ['GitHub の応答の github', 'pr-show-ok', `${MINIMAL}github: []\n`, 'ルート に未知のキー'],
    ['files の値が文字列でない', 'pr-show-ok', `${MINIMAL}setup:\n  repo:\n    files: { a: 1 }\n`, 'setup.repo.files.a'],
    ['branches に文字列', 'pr-show-ok', `${MINIMAL}setup:\n  repo:\n    branches: [release]\n`, 'name と commits を持つオブジェクト'],
    ['env の値が文字列でない', 'pr-show-ok', `${MINIMAL}setup:\n  env: { A: 1 }\n`, 'setup.env.A'],
  ])('形式に誤りがあると、例外が発生する: %s', async (_label, id, text, message) => {
    await explains(`シナリオの形式の検証のテストです。\`id\` の不一致や未知のキー、値の型の誤りなど、形式に誤りがある入力を読み込むと、\`${message}\` を含む例外が発生することを確認します。`)
    const input = givenStepSync('形式に誤りのあるシナリオの入力がある', () => text)
    const error = whenStepSync('シナリオを読み込む', () => captureError(() => parseScenario(id, input)))
    thenStepSync('誤りを示す文言を含む例外が発生する', () => {
      expect(error).toBeInstanceOf(Error)
      expect(error).toHaveProperty('message', expect.stringContaining(message))
    })
  })
})

describe('kindOf', () => {
  it('id のツール名の次の語を kind として返し、該当する語が存在しない場合は undefined を返す', async () => {
    await explains('シナリオの種別を求める `kindOf` のテストです。`project-get-state-x` では `state`、`project-list-ok` では `ok`、判定できない `pr-show-bad` では `undefined` を返すことを確認します。')
    const scenarios = givenStepSync('id が project-get-state-x・project-list-ok・pr-show-bad の 3 つのシナリオがある', () => [
      { id: 'project-get-state-x', tool: 'project_get' },
      { id: 'project-list-ok', tool: 'project_list' },
      { id: 'pr-show-bad', tool: 'pr_show' },
    ])
    const kinds = whenStepSync('3 つのシナリオの種別を求める', () => scenarios.map(scenario => kindOf(scenario)))
    thenStepSync('種別が state・ok・undefined になっている', () => {
      expect(kinds).toEqual(['state', 'ok', undefined])
    })
  })
})
