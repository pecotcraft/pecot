/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
/* eslint-disable unicorn/no-null -- 記録の JSON の eval の null */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { scenarioProject } from '../../src/domain/projects.js'
import type { ScenarioRecord } from '../../src/domain/record.js'
import { featureScenarios, listScenarios, readJsonFile, readRunRecords, readStream, scenarioDefinitions, writeAllureResult, writeScenarioRecord } from '../../src/infra/files.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { temporaryRepository } from '../_helpers/repository.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

const FEATURES = 'plugins/pecot-tools/features'
const RECORD: ScenarioRecord = {
  kind: 'assert',
  result: 'passed',
  commit: 'c0ffee',
  executed_at: '2026-12-08T00:00:00.000Z',
  read_files: { known: true, files: [{ path: 'a', blob: 'b' }] },
  eval: null,
}
const RULED = [
  '@system',
  'Feature: 機能',
  '',
  '  Scenario: 前の場面',
  '    Given 前提',
  '',
  '  @eval',
  '  Rule: 規則',
  '',
  '    Scenario: 規則の場面',
  '      Given 前提',
  '',
  '    @slow @scenario-a-003',
  '    Scenario: タグの場面',
  '      Given 前提',
  '',
].join('\n')

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-files-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  return directory
}

function repositoryRoot(files: Readonly<Record<string, string>>): string {
  const repository = temporaryRepository()
  onTestFinished(() => {
    repository.remove()
  })
  for (const [file, content] of Object.entries(files)) repository.write(file, content)
  return repository.root
}

describe('featureScenarios', () => {
  it('Rule の下の Scenario も行の順に返し、タグを Feature と Rule から受け継ぐ', async () => {
    await explains('.feature の Scenario の読み取りのテストです。Rule の下に Scenario がある場合に、行の順にすべてを返し、Feature・Rule のタグを受け継ぎ、@eval のタグを持つものを eval にすることを確認します。シナリオの識別子のタグは `id` にします。')
    const file = givenStepSync('Feature に @system、Rule に @eval のタグを持つ .feature がある', () => {
      const directory = temporaryDirectory()
      writeFileSync(path.join(directory, 'a.feature'), RULED)
      return path.join(directory, 'a.feature')
    })
    const entries = whenStepSync('Scenario を読む', () => featureScenarios(file, `${FEATURES}/a.feature`))
    thenStepSync('受け継いだタグと判定の手段と一緒に返す', () => {
      expect(entries).toEqual([
        { feature: `${FEATURES}/a.feature`, name: '前の場面', line: 4, kind: 'assert', tags: new Set(['@system']) },
        { feature: `${FEATURES}/a.feature`, name: '規則の場面', line: 10, kind: 'eval', tags: new Set(['@system', '@eval']) },
        { feature: `${FEATURES}/a.feature`, id: '@scenario-a-003', name: 'タグの場面', line: 14, kind: 'eval', tags: new Set(['@system', '@eval', '@slow', '@scenario-a-003']) },
      ])
    })
  })

  it('Feature の無いファイルは空を返す', async () => {
    await explains('.feature の Scenario の読み取りのテストです。コメントだけのファイルの場合に、空を返すことを確認します。')
    const file = givenStepSync('コメントだけの .feature がある', () => {
      const directory = temporaryDirectory()
      writeFileSync(path.join(directory, 'empty.feature'), '# まだ書いていない\n')
      return path.join(directory, 'empty.feature')
    })
    const entries = whenStepSync('Scenario を読む', () => featureScenarios(file, `${FEATURES}/empty.feature`))
    thenStepSync('空を返す', () => {
      expect(entries).toEqual([])
    })
  })
})

describe('listScenarios', () => {
  it('features の下の .feature から、@system と @system-integration の Scenario だけをパスと行の順に返す', async () => {
    await explains('シナリオの一覧のテストです。`features/` の下に入れ子のディレクトリ・@system の無い Scenario・node_modules の .feature・ほかのファイルがある場合を扱います。@system と @system-integration の Scenario だけをパスと行の順に返すことを確認します。')
    const root = givenStepSync('features の下に、@system と @component-integration の Scenario がある', () => repositoryRoot({
      [`${FEATURES}/b.feature`]: '@system\nFeature: 後\n\n  Scenario: 後の場面\n    Given 前提\n',
      [`${FEATURES}/a.feature`]: 'Feature: 前\n\n  @component-integration\n  Scenario: 結合\n    Given 前提\n\n  @system @eval\n  Scenario: 判定\n    Given 前提\n',
      [`${FEATURES}/nested/c.feature`]: '@system\nFeature: 入れ子\n\n  Scenario: 入れ子の場面\n    Given 前提\n',
      [`${FEATURES}/e.feature`]: '@system-integration\nFeature: 実物\n\n  Scenario: 実物の場面\n    Given 前提\n',
      [`${FEATURES}/node_modules/x/d.feature`]: '@system\nFeature: 依存\n\n  Scenario: 依存の場面\n    Given 前提\n',
      [`${FEATURES}/steps/a.ts`]: 'export {}\n',
    }))
    const scenarios = whenStepSync('pecot-tools のシナリオを一覧にする', () => listScenarios(root, scenarioProject('pecot-tools')))
    thenStepSync('@system と @system-integration の Scenario だけを、タグを除いて返す', () => {
      expect(scenarios).toEqual([
        { feature: `${FEATURES}/a.feature`, name: '判定', line: 8, kind: 'eval' },
        { feature: `${FEATURES}/b.feature`, name: '後の場面', line: 4, kind: 'assert' },
        { feature: `${FEATURES}/e.feature`, name: '実物の場面', line: 4, kind: 'assert' },
        { feature: `${FEATURES}/nested/c.feature`, name: '入れ子の場面', line: 4, kind: 'assert' },
      ])
    })
  })

  it('features のディレクトリが無いときは空を返す', async () => {
    await explains('シナリオの一覧のテストです。`features/` が project の tests に存在しない場合は、空を返すことを確認します。')
    const root = givenStepSync('空のディレクトリがある', () => temporaryDirectory())
    const scenarios = whenStepSync('シナリオを一覧にする', () => listScenarios(root, scenarioProject('pecot-tools')))
    thenStepSync('空を返す', () => {
      expect(scenarios).toEqual([])
    })
  })
})

describe('scenarioDefinitions', () => {
  it('@system と @system-integration の Scenario を、Background と And の step を含む Given・When・Then の並びで返す', async () => {
    await explains('Allure の結果に使う Scenario の定義のテストです。Background・`And`・`*` の step を持つ `.feature` の場合に、@system と @system-integration の Scenario だけを返すことを確認します。返す step の並びには、step の種類を補います。')
    const root = givenStepSync('Background と And の step を持つ .feature がある', () => repositoryRoot({
      [`${FEATURES}/a.feature`]: [
        'Feature: 機能',
        '',
        '  Background:',
        '    Given 共通の前提',
        '',
        '  @system',
        '  Scenario: 場面',
        '    Given 前提',
        '    When 操作する',
        '      """',
        '      入力',
        '      """',
        '    Then 結果になる',
        '    And 別の結果になる',
        '    * 補う',
        '',
        '  @component',
        '  Scenario: 部品',
        '    Given 前提',
        '',
        '  Rule: 決まり',
        '',
        '    @system-integration',
        '    Scenario: 実物',
        '      Given 実物の前提',
        '',
      ].join('\n'),
    }))
    const definitions = whenStepSync('pecot-tools の Scenario の定義を読む', () => scenarioDefinitions(root, scenarioProject('pecot-tools')))
    thenStepSync('@system と @system-integration の Scenario だけを、種類を補った step で返す', () => {
      expect(definitions).toEqual([{
        feature: `${FEATURES}/a.feature`,
        name: '場面',
        line: 7,
        kind: 'assert',
        featureName: '機能',
        tags: ['@system'],
        steps: [
          { keyword: 'Given', text: '共通の前提' },
          { keyword: 'Given', text: '前提' },
          { keyword: 'When', text: '操作する' },
          { keyword: 'Then', text: '結果になる' },
          { keyword: 'Then', text: '別の結果になる' },
          { keyword: 'Then', text: '補う' },
        ],
      }, {
        feature: `${FEATURES}/a.feature`,
        name: '実物',
        line: 24,
        kind: 'assert',
        featureName: '機能',
        tags: ['@system-integration'],
        steps: [
          { keyword: 'Given', text: '共通の前提' },
          { keyword: 'Given', text: '実物の前提' },
        ],
      }])
    })
  })

  it('Scenario Outline を、Examples の最初の行の step で 1 つの Scenario として返す', async () => {
    await explains('Allure の結果に使う Scenario の定義のテストです。名前に `<変数>` を含む `Scenario Outline` の場合に、`Examples` の行の数にかかわらず、置き換える前の名前の Scenario を 1 つだけ返すことを確認します。')
    const root = givenStepSync('Examples が 2 行の Scenario Outline を持つ .feature がある', () => repositoryRoot({
      [`${FEATURES}/a.feature`]: [
        '@system',
        'Feature: 機能',
        '',
        '  Scenario Outline: <値> を渡す',
        '    Given <値> がある',
        '    When 渡す',
        '      """',
        '      入力',
        '      """',
        '    Then 結果になる',
        '',
        '    Examples:',
        '      | 値 |',
        '      | 1  |',
        '      | 2  |',
        '',
      ].join('\n'),
    }))
    const definitions = whenStepSync('pecot-tools の Scenario の定義を読む', () => scenarioDefinitions(root, scenarioProject('pecot-tools')))
    thenStepSync('置き換える前の名前の Scenario を 1 つ、最初の行の step で返す', () => {
      expect(definitions).toEqual([{
        feature: `${FEATURES}/a.feature`,
        name: '<値> を渡す',
        line: 4,
        kind: 'assert',
        featureName: '機能',
        tags: ['@system'],
        steps: [
          { keyword: 'Given', text: '1 がある' },
          { keyword: 'When', text: '渡す' },
          { keyword: 'Then', text: '結果になる' },
        ],
      }])
    })
  })
})

describe('writeAllureResult', () => {
  it('無いディレクトリを作り、uuid の名前の結果のファイルを書く', async () => {
    await explains('Allure の結果のファイルを書く処理のテストです。書き先のディレクトリが存在しない場合に作成し、`<uuid>-result.json` に JSON を書くことを確認します。')
    const out = givenStepSync('存在しない書き先がある', () => path.join(temporaryDirectory(), 'allure-results'))
    const file = whenStepSync('結果を書く', () => writeAllureResult(out, { uuid: 'u1' }))
    thenStepSync('uuid の名前のファイルに JSON がある', () => {
      expect(file).toBe(path.join(out, 'u1-result.json'))
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ uuid: 'u1' })
    })
  })
})

const RECORD_FEATURE = `${FEATURES}/a.feature`

function at(executedAt: string): ScenarioRecord {
  return { ...RECORD, executed_at: executedAt }
}

describe('readRunRecords・writeScenarioRecord', () => {
  it('実行ごとに 1 つのファイルを書き、パスの順に読み戻す', async () => {
    await explains('実行の記録の読み書きのテストです。同じ .feature の 2 つの Scenario の記録を書いた場合に、`runs/<名前>/` の下に 1 回の実行ごとのファイルを整形して書くことを確認します。読み戻すと両方を返し、記録の無い .feature では空を返します。')
    const root = givenStepSync('空のディレクトリがある', () => temporaryDirectory())
    const result = whenStepSync('2 つの Scenario の記録を書いて読み戻す', () => {
      const later = writeScenarioRecord(root, RECORD_FEATURE, '@scenario-a-002', at('2026-12-09T00:00:00.000Z'))
      const earlier = writeScenarioRecord(root, RECORD_FEATURE, '@scenario-a-001', RECORD)
      return { earlier, later, text: readFileSync(path.join(root, earlier), 'utf8'), read: readRunRecords(root, RECORD_FEATURE), missing: readRunRecords(root, `${FEATURES}/b.feature`) }
    })
    thenStepSync('両方の記録をパスの順に読み戻し、記録の無いものは空になる', () => {
      const earlier = { schema: 4, feature: RECORD_FEATURE, scenario: '@scenario-a-001', ...RECORD }
      expect(result.text).toBe(`${JSON.stringify(earlier, undefined, 2)}\n`)
      expect(result.read).toEqual([
        { file: result.earlier, record: earlier },
        { file: result.later, record: { schema: 4, feature: RECORD_FEATURE, scenario: '@scenario-a-002', ...at('2026-12-09T00:00:00.000Z') } },
      ])
      expect(result.missing).toEqual([])
    })
  })

  it('同じ Scenario の記録は、main との分岐点に無いものだけを削除する', async () => {
    await explains('実行の記録の書き込みのテストです。同じ Scenario の記録が main との分岐点とこのブランチの両方にあるとき、新しい記録を足し、ブランチで書いた古い記録だけを削除することを確認します。ほかの Scenario の記録は残します。')
    const given = givenStepSync('main に 1 つ、ブランチに 1 つの記録と、別の Scenario の記録がある', () => {
      const repository = temporaryRepository()
      onTestFinished(() => {
        repository.remove()
      })
      const onMain = writeScenarioRecord(repository.root, RECORD_FEATURE, '@scenario-a-001', at('2026-12-01T00:00:00.000Z'))
      repository.commit('main')
      repository.git('switch', '--quiet', '--create', 'feature')
      const other = writeScenarioRecord(repository.root, RECORD_FEATURE, '@scenario-a-002', at('2026-12-02T00:00:00.000Z'))
      writeScenarioRecord(repository.root, RECORD_FEATURE, '@scenario-a-001', at('2026-12-03T00:00:00.000Z'))
      return { root: repository.root, onMain, other }
    })
    const written = whenStepSync('同じ Scenario の記録をもう一度書く', () => writeScenarioRecord(given.root, RECORD_FEATURE, '@scenario-a-001', at('2026-12-04T00:00:00.000Z')))
    thenStepSync('分岐点の記録と別の Scenario の記録と新しい記録が残る', () => {
      expect(readRunRecords(given.root, RECORD_FEATURE).map(found => found.file)).toEqual([given.onMain, given.other, written])
    })
  })

  it.each([
    { case: 'JSON として読めない記録', file: `${FEATURES}/runs/a/broken.json`, content: 'x\n', message: 'JSON のファイルを読めません: ' },
    { case: '記録の形でない JSON', file: `${FEATURES}/runs/a/broken.json`, content: '{}\n', message: `実行の記録の形ではありません: ${FEATURES}/runs/a/broken.json` },
    { case: 'runs の直下の記録', file: `${FEATURES}/runs/b.json`, content: '{}\n', message: `実行の記録を runs/ の直下に置けません。runs/<.feature の名前>/ の下の形にしてください: ${FEATURES}/runs/b.json` },
  ])('$case があると、例外にする', async ({ file, content, message }) => {
    await explains('実行の記録の読み込みのテストです。読めないファイル、形の違う JSON、`runs/` の直下の JSON がある場合に、読み飛ばさずに理由を含むエラーを投げることを確認します。')
    const root = givenStepSync('読めない記録を持つリポがある', () => repositoryRoot({ [file]: content }))
    const thrown = whenStepSync('記録を読む', () => thrownMessage(() => readRunRecords(root, RECORD_FEATURE)))
    thenStepSync('理由を含むエラーを投げる', () => {
      expect(thrown).toContain(message)
    })
  })
})

describe('readJsonFile', () => {
  it('JSON のファイルを読み、読めないときはファイルのパスを添えて例外にする', async () => {
    await explains('JSON のファイルの読み込みのテストです。JSON のファイルの場合に値を返し、壊れたファイルの場合にパスと理由を含むエラーを投げることを確認します。')
    const files = givenStepSync('JSON のファイルと壊れたファイルがある', () => {
      const directory = temporaryDirectory()
      writeFileSync(path.join(directory, 'good.json'), '{"a":1}\n')
      writeFileSync(path.join(directory, 'bad.json'), '{\n')
      return { good: path.join(directory, 'good.json'), bad: path.join(directory, 'bad.json') }
    })
    const read = whenStepSync('両方を読む', () => ({ value: readJsonFile(files.good), message: thrownMessage(() => readJsonFile(files.bad)) }))
    thenStepSync('値と、パスを含むエラーを返す', () => {
      expect(read.value).toEqual({ a: 1 })
      expect(read.message.startsWith(`JSON のファイルを読めません: ${files.bad}`)).toBe(true)
    })
  })
})

describe('readStream', () => {
  it('空行を除いて行ごとに読み、読めない行は行の番号を添えて例外にする', async () => {
    await explains('stream-json の読み込みのテストです。空行を含むファイルの場合に空行を除いた各行の値を返し、JSON でない行がある場合にその行の番号を含むエラーを投げることを確認します。')
    const files = givenStepSync('空行を含むファイルと、3 行目の壊れたファイルがある', () => {
      const directory = temporaryDirectory()
      writeFileSync(path.join(directory, 'good.jsonl'), '{"type":"system"}\n\n{"type":"result"}\n')
      writeFileSync(path.join(directory, 'bad.jsonl'), '{"type":"system"}\n\n{\n')
      return { good: path.join(directory, 'good.jsonl'), bad: path.join(directory, 'bad.jsonl') }
    })
    const read = whenStepSync('両方を読む', () => ({ lines: readStream(files.good), message: thrownMessage(() => readStream(files.bad)) }))
    thenStepSync('空行を除いた値と、行の番号を含むエラーを返す', () => {
      expect(read.lines).toEqual([{ type: 'system' }, { type: 'result' }])
      expect(read.message).toBe(`stream-json の 3 行目を JSON として読めません: ${files.bad}`)
    })
  })
})
