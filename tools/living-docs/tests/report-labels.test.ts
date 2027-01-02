import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { LabelName, Severity, Stage, Status } from 'allure-js-commons'
import type { Label, TestResult } from 'allure-js-commons'
import { getProjectRoot, stringifyEnvInfo } from 'allure-js-commons/sdk/reporter'
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { z } from 'zod'
import { osName } from '../src/vitest/allure-reporter.js'
import { attachJson, attachOutput } from '../src/vitest/attach.js'
import { featureOf, findUp, layerOf, loadLayerTable, reportLabelsListener } from '../src/vitest/report-labels.js'
import type { LayerRule } from '../src/vitest/report-labels.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')
const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'report-labels')
const VITEST = path.join(path.dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')

const FILE = 'plugins/pecot-tools/cli/tests/integration/tools-reject.test.ts'

// allure-vitest が書き出す直前の結果のうち、listener が読む欄だけを持つもの。
function testResult(parentSuite: string | undefined, labels: readonly Label[] = []): TestResult {
  return {
    uuid: 'uuid',
    name: 'name',
    fullName: 'fullName',
    historyId: 'historyId',
    status: Status.PASSED,
    statusDetails: {},
    stage: Stage.FINISHED,
    steps: [],
    attachments: [],
    parameters: [],
    labels: [...(parentSuite === undefined ? [] : [{ name: LabelName.PARENT_SUITE, value: parentSuite }]), ...labels],
    links: [],
  }
}

// allure-vitest と同じく、getProjectRoot() からのテストのファイルのパス。
const PARENT_SUITE = path.relative(getProjectRoot(), path.join(REPO_ROOT, FILE))

const labelSchema = z.object({ name: z.string(), value: z.string() })
const childResultSchema = z.object({
  name: z.string(),
  status: z.string(),
  labels: z.array(labelSchema),
})

// テストレポートを作成するときに付けるラベルと、振る舞いの項目の ID を記録するラベル
const UNRECORDED: ReadonlySet<string> = new Set(['epic', 'category', 'story', 'severity', 'tag'])

function readChildResult(file: string): z.infer<typeof childResultSchema> {
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
  return childResultSchema.parse(data)
}

describe('findUp', () => {
  it.for([
    { name: 'project.json', file: 'project.json', expected: 'plugins/pecot-tools' },
    { name: 'nx.json', file: 'nx.json', expected: '.' },
  ])('テストのファイルのディレクトリから上へたどり、$name を持つ最初のディレクトリを返す', async ({ name, file, expected }) => {
    await explains(`上位のディレクトリを探す \`findUp\` のテストです。テストのファイルのディレクトリから上へ探し、\`${name}\` を持つ最初のディレクトリを返すことを確認します。`)
    const start = givenStepSync('テストのファイルのディレクトリがある', () => path.join(REPO_ROOT, 'plugins/pecot-tools/cli/tests/integration'))
    const found = whenStepSync('上のディレクトリへたどってファイルを探す', () => findUp(start, file))
    thenStepSync('ファイルを持つ最初のディレクトリを返す', () => {
      expect(found).toBe(path.join(REPO_ROOT, expected))
    })
  })

  it('どこにも無いと、undefined を返す', async () => {
    await explains('上位のディレクトリを探す `findUp` のテストです。探すファイルがどの上位のディレクトリにも存在しない場合に、`undefined` を返すことを確認します。')
    const name = givenStepSync('どの上位のディレクトリにも無いファイルの名前がある', () => 'no-such-file-for-report-labels.json')
    const found = whenStepSync('上のディレクトリへたどってファイルを探す', () => findUp(REPO_ROOT, name))
    thenStepSync('undefined を返す', () => {
      expect(found).toBeUndefined()
    })
  })
})

describe('reportLabelsListener', () => {
  it('layer を持たない結果に、project のテストレベルの表で引いたテストレベルを足し、表は project ごとに 1 回だけ読む', async () => {
    await explains('テストレベルの表から `layer` を付ける `reportLabelsListener` のテストです。結果のファイルに当たる規則のテストレベルが付き、表の読み込みが project ごとに 1 回であることを確認します。')
    const loaded: string[] = []
    const listener = givenStepSync('テストレベルの表を差し替え、表を読んだ project を記録する listener がある', () => reportLabelsListener((project) => {
      loaded.push(path.relative(REPO_ROOT, project))
      return [{ layer: 'component', path: 'cli/' }, { layer: 'component-integration', path: 'cli/tests/integration/' }]
    }))
    const results = givenStepSync('layer を持たない 2 つの結果がある', () => [testResult(PARENT_SUITE), testResult(PARENT_SUITE)])
    whenStepSync('2 つの結果を順に listener に渡す', () => {
      for (const result of results) listener.beforeTestResultWrite?.(result)
    })
    thenStepSync('表で引いた layer を足し、表を project ごとに 1 回だけ読む', () => {
      expect(results.map(result => result.labels.filter(label => label.name === 'layer'))).toEqual([
        [{ name: LabelName.LAYER, value: 'component-integration' }],
        [{ name: LabelName.LAYER, value: 'component-integration' }],
      ])
      expect(loaded).toEqual(['plugins/pecot-tools'])
    })
  })

  it.for<{ name: string, suite?: string | undefined, labels: Label[], table: LayerRule[] | undefined, expected: Label[] }>([
    { name: 'layer を持つ結果', labels: [{ name: LabelName.LAYER, value: 'system' }], table: [{ layer: 'component', path: 'cli/' }], expected: [{ name: LabelName.LAYER, value: 'system' }] },
    { name: 'テストレベルの表の無い project の結果', labels: [], table: undefined, expected: [] },
    { name: '表のどの規則にも当たらない結果', labels: [], table: [{ layer: 'component', path: 'scripts/' }], expected: [] },
    { name: 'project.json のあるディレクトリの外のファイルの結果', suite: path.join(path.parse(REPO_ROOT).root, 'outside/a.test.ts'), labels: [], table: [{ layer: 'component', path: 'outside/' }], expected: [] },
    { name: 'parentSuite を持たない結果', suite: undefined, labels: [], table: [{ layer: 'component', path: 'cli/' }], expected: [] },
  ])('$name には、layer を足さない', async ({ name, labels, table, expected, ...rest }) => {
    await explains(`テストレベルの表から \`layer\` を付ける \`reportLabelsListener\` のテストです。${name}の場合に、\`layer\` を追加しないことを確認します。`)
    const result = givenStepSync('layer を足す条件にそろわない結果がある', () => testResult('suite' in rest ? rest.suite : PARENT_SUITE, labels))
    whenStepSync('テストレベルの表を差し替えた listener を呼び出す', () => {
      reportLabelsListener(() => table).beforeTestResultWrite?.(result)
    })
    thenStepSync('layer を足さない', () => {
      expect(result.labels.filter(label => label.name === 'layer')).toEqual(expected)
    })
  })
})

describe('layerOf', () => {
  const table: LayerRule[] = [
    { layer: 'component', path: 'cli/' },
    { layer: 'component-integration', path: 'cli/tests/' },
    { layer: 'system', path: 'cli/tests/parity.test.ts' },
  ]

  it.for([
    { name: 'ディレクトリの規則だけに当たるファイル', file: 'cli/src/a.test.ts', expected: 'component' },
    { name: '長いディレクトリの規則にも当たるファイル', file: 'cli/tests/b.test.ts', expected: 'component-integration' },
    { name: 'ファイルの規則に当たるファイル', file: 'cli/tests/parity.test.ts', expected: 'system' },
    { name: 'ファイルの規則と名前の先頭だけが同じファイル', file: 'cli/tests/parity.test.ts.bak', expected: 'component-integration' },
  ])('$name には、当たる規則のうちパスの長いもののテストレベルを返す', async ({ name, file, expected }) => {
    await explains(`テストレベルの表からテストレベルを引く \`layerOf\` のテストです。${name}の場合に、テストレベル \`${expected}\` を返すことを確認します。`)
    const target = givenStepSync('テストレベルの表の規則に当たるファイルがある', () => file)
    const layer = whenStepSync('表からテストレベルを引く', () => layerOf(table, target))
    thenStepSync('当たる規則のうちパスの長いもののテストレベルを返す', () => {
      expect(layer).toBe(expected)
    })
  })

  it('どの規則にも当たらないファイルには、undefined を返す', async () => {
    await explains('テストレベルの表からテストレベルを引く `layerOf` のテストです。ディレクトリの名前の先頭だけが同じファイルのように、どの規則にも当たらない場合に `undefined` を返すことを確認します。')
    const target = givenStepSync('どの規則にも当たらないファイルがある', () => 'cli-extra/a.test.ts')
    const layer = whenStepSync('表からテストレベルを引く', () => layerOf(table, target))
    thenStepSync('undefined を返す', () => {
      expect(layer).toBeUndefined()
    })
  })
})

describe('featureOf', () => {
  it.for([
    { name: 'testFeature を呼ぶファイル', source: 'import { it } from \'vitest\'\n\ntestFeature(\'CI-WORKFLOW-RELEASE\')\n', expected: 'CI-WORKFLOW-RELEASE' },
    { name: '二重引用符で testFeature を呼ぶファイル', source: 'testFeature("CI-WORKFLOW-RELEASE");\n', expected: 'CI-WORKFLOW-RELEASE' },
    { name: 'testFeature を呼ばないファイル', source: 'it(\'例\', () => {})\n', expected: undefined },
    { name: '無いファイル', source: undefined, expected: undefined },
  ])('$name からは、$expected を返す', async ({ name, source, expected }) => {
    await explains(`テストのファイルから機能の識別子を読む \`featureOf\` のテストです。${name}の場合に、\`${String(expected)}\` を返すことを確認します。`)
    const file = givenStepSync('テストのファイルのパスがある', () => {
      const directory = mkdtempSync(path.join(tmpdir(), 'living-docs-feature-of-'))
      onTestFinished(() => {
        rmSync(directory, { recursive: true, force: true })
      })
      const created = path.join(directory, 'a.test.ts')
      if (source !== undefined) writeFileSync(created, source)
      return created
    })
    const feature = whenStepSync('機能の識別子を読む', () => featureOf(file))
    thenStepSync('testFeature に指定した識別子を返し、指定が無ければ undefined を返す', () => {
      expect(feature).toBe(expected)
    })
  })
})

describe('loadLayerTable', () => {
  it('コメントと空行と、2 つに分かれない行を読み飛ばし、規則を書いた順に返す', async () => {
    await explains('project の root の `test-levels.txt` を読む `loadLayerTable` のテストです。`#` の行・空行・欄の数の違う行を除き、残りの行をテストレベルとパスの規則として返すことを確認します。')
    const directory = givenStepSync('コメント・空行・欄の数の違う行を含むテストレベルの表を書いた一時のディレクトリがある', () => {
      const created = mkdtempSync(path.join(tmpdir(), 'living-docs-layer-table-'))
      onTestFinished(() => {
        rmSync(created, { recursive: true, force: true })
      })
      writeFileSync(path.join(created, 'test-levels.txt'), '# テストレベルの表\n\ncomponent src/\n  component-integration   tests/a.test.ts  \ncomponent\nsystem tests/b.test.ts extra\n')
      return created
    })
    const table = whenStepSync('テストレベルの表を読む', () => loadLayerTable(directory))
    thenStepSync('規則の行だけを書いた順に返す', () => {
      expect(table).toEqual([{ layer: 'component', path: 'src/' }, { layer: 'component-integration', path: 'tests/a.test.ts' }])
    })
  })

  it('test-levels.txt の無い project では、表を返さない', async () => {
    await explains('project の root の `test-levels.txt` を読む `loadLayerTable` のテストです。ファイルが存在しない場合に `undefined` を返すことを確認します。')
    const directory = givenStepSync('test-levels.txt の無い project がある', () => FIXTURES)
    const table = whenStepSync('テストレベルの表を読む', () => loadLayerTable(directory))
    thenStepSync('表を返さない', () => {
      expect(table).toBeUndefined()
    })
  })
})

const child: { root?: string, directory?: string, results?: z.infer<typeof childResultSchema>[] } = {}

function childResults(): z.infer<typeof childResultSchema>[] {
  if (child.results === undefined) throw new Error('子の vitest を動かしていない')
  return child.results
}

describe('子の vitest の結果', () => {
  beforeAll(() => {
    const root = mkdtempSync(path.join(tmpdir(), 'living-docs-report-labels-'))
    child.root = root
    const result = spawnSync(process.execPath, [VITEST, 'run', '--config', path.join(FIXTURES, 'vitest.config.mjs')], {
      cwd: FIXTURES,
      encoding: 'utf8',
      env: { ...process.env, CI: 'true', NO_COLOR: '1', NX_TASK_TARGET_PROJECT: 'fixture-project', NX_TASK_TARGET_TARGET: 'test-release', REPORT_LABELS_ROOT: root },
    })
    attachOutput('vitest run（report-labels の fixture）', result.status ?? undefined, result.stdout, result.stderr)
    const directory = path.join(root, 'test-results', 'test-release', 'allure-results')
    child.directory = directory
    child.results = readdirSync(directory)
      .filter(file => file.endsWith('-result.json'))
      .map(file => readChildResult(path.join(directory, file)))
  })

  afterAll(() => {
    if (child.root !== undefined) rmSync(child.root, { recursive: true, force: true })
  })

  it.for([
    { name: '通る', status: Status.PASSED, file: 'outcomes.fixture.ts', features: [] },
    { name: '落ちる', status: Status.FAILED, file: 'outcomes.fixture.ts', features: [] },
    { name: '本体で skip する', status: Status.SKIPPED, file: 'outcomes.fixture.ts', features: [] },
    { name: 'beforeAll の後に動く', status: Status.SKIPPED, file: 'before-all.fixture.ts', features: ['CI-WORKFLOW-RELEASE'] },
    { name: '振る舞いの項目の ID を指定する', status: Status.PASSED, file: 'outcomes.fixture.ts', features: [] },
  ])('「$name」の結果は、テストのファイルのパスと、ファイルに指定した機能を持ち、ほかの階層・重大度・ID のラベルを持たない', async ({ name, status, file, features }) => {
    await explains(`子の vitest を Allure の reporter 付きで実行したときの結果のテストです。「${name}」の結果に、テストのファイルのパスが 1 つだけ記録され、\`testFeature\` で指定した機能も、指定したファイルの結果だけに記録されることを確認します。ほかの階層と重大度は、テストレポートを作成するときに付けるので、結果に無いことも確認します。`)
    const results = givenStepSync('子の vitest を Allure の reporter 付きで実行した結果がある', () => childResults())
    const found = whenStepSync('名前で結果を探し、ラベルを添付する', () => {
      const matched = results.find(result => result.name === name)
      attachJson(`「${name}」の結果のラベル`, matched?.labels)
      return matched
    })
    thenStepSync('状態・ファイルのパス・機能が合い、ほかの階層・重大度・ID のラベルが無い', () => {
      expect(found?.status).toBe(status)
      expect(found?.labels.filter(label => label.name === 'parentSuite').map(label => path.basename(label.value))).toEqual([file])
      expect(found?.labels.filter(label => label.name === 'feature').map(label => label.value)).toEqual(features)
      expect(found?.labels.filter(label => UNRECORDED.has(label.name))).toEqual([])
    })
  })

  it('テストのコードに指定した重大度は、結果に残る', async () => {
    await explains('子の vitest を Allure の reporter 付きで実行したときの結果のテストです。テストの本体で `trivial` の重大度を指定した結果が、その重大度だけを持つことを確認します。')
    const results = givenStepSync('子の vitest を Allure の reporter 付きで実行した結果がある', () => childResults())
    const found = whenStepSync('名前で結果を探し、ラベルを添付する', () => {
      const matched = results.find(result => result.name === 'テストに段階を書く')
      attachJson('結果のラベル', matched?.labels)
      return matched
    })
    thenStepSync('重大度が trivial の 1 つだけになる', () => {
      expect(found?.labels.filter(label => label.name === 'severity')).toEqual([{ name: 'severity', value: Severity.TRIVIAL }])
    })
  })

  it('結果のディレクトリに、OS と Node.js の版を書いた environment.properties を置く', async () => {
    await explains('子の vitest を Allure の reporter 付きで実行したときの、結果のディレクトリのテストです。`environment.properties` に、`OS` と `Node.js` の版だけが allure-js-commons と同じ形で書かれていることを確認します。')
    const directory = givenStepSync('子の vitest を Allure の reporter 付きで実行した結果のディレクトリがある', () => {
      if (child.directory === undefined) throw new Error('子の vitest を動かしていない')
      return child.directory
    })
    const text = whenStepSync('environment.properties を読み、中身を添付する', () => {
      const content = readFileSync(path.join(directory, 'environment.properties'), 'utf8')
      attachJson('environment.properties', content)
      return content
    })
    thenStepSync('OS と Node.js の版だけを書いている', () => {
      expect(text).toBe(stringifyEnvInfo({ 'OS': osName(), 'Node.js': process.version }))
    })
  })

  it('どの結果も、Node.js の版のラベルを 1 つだけ持つ', async () => {
    await explains('子の vitest を Allure の reporter 付きで実行したときの結果のテストです。すべての結果が、`Node.js` のラベルを、動かした Node.js の版の 1 つだけ持つことを確認します。')
    const results = givenStepSync('子の vitest を Allure の reporter 付きで実行した結果がある', () => childResults())
    whenStepSync('結果ごとの Node.js のラベルを集めて添付する', () => {
      attachJson('結果ごとの Node.js のラベル', results.map(result => ({ name: result.name, labels: result.labels.filter(label => label.name === 'Node.js') })))
    })
    thenStepSync('どの結果も、動かした Node.js の版のラベルを 1 つだけ持つ', () => {
      expect(results.length).toBeGreaterThan(0)
      for (const result of results) {
        expect({ name: result.name, versions: result.labels.filter(label => label.name === 'Node.js').map(label => label.value) }).toEqual({ name: result.name, versions: [process.version] })
      }
    })
  })
})
