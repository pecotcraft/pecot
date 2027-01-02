/**
@module-tag component-integration
*/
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
import { featureOf, layerOf, reportLabelsListener } from '../src/vitest/report-labels.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'report-labels')
const VITEST = path.join(path.dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')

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

// このファイルの中のタグとして vitest に読み取らせないため、連結して作成する。
const TAG = ['@module', 'tag'].join('-')

// source を書いた一時のテストのファイル。source が無ければ、存在しないファイルのパスを返す。
function testFile(source: string | undefined): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'living-docs-report-labels-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  const file = path.join(directory, 'a.test.ts')
  if (source !== undefined) writeFileSync(file, source)
  return file
}

// allure-vitest と同じく、getProjectRoot() からのテストのファイルのパス。
function parentSuite(file: string): string {
  return path.relative(getProjectRoot(), file)
}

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

describe('reportLabelsListener', () => {
  it('layer を持たない結果に、テストのファイルのタグのテストレベルを追加し、ファイルは 1 回だけ読む', async () => {
    await explains('テストのファイルのタグから `layer` を付ける `reportLabelsListener` のテストです。同じファイルの 2 つの結果にタグのテストレベルが付き、ファイルの読み込みが 1 回であることを確認します。')
    const file = givenStepSync('タグでコンポーネント統合テストを指定したファイルがある', () => testFile(`/**\n${TAG} component-integration\n*/\n`))
    const results = givenStepSync('layer を持たない 2 つの結果がある', () => [testResult(parentSuite(file)), testResult(parentSuite(file))])
    whenStepSync('1 つ目の結果を渡した後でファイルを削除し、2 つ目の結果を渡す', () => {
      const listener = reportLabelsListener()
      for (const result of results) {
        listener.beforeTestResultWrite?.(result)
        rmSync(file, { force: true })
      }
    })
    thenStepSync('どちらの結果にも、タグのテストレベルを追加する', () => {
      expect(results.map(result => result.labels.filter(label => label.name === 'layer'))).toEqual([
        [{ name: LabelName.LAYER, value: 'component-integration' }],
        [{ name: LabelName.LAYER, value: 'component-integration' }],
      ])
    })
  })

  it.for<{ name: string, source: string | undefined, hasSuite: boolean, labels: Label[] }>([
    { name: 'layer を持つ結果', source: `// ${TAG} component\n`, hasSuite: true, labels: [{ name: LabelName.LAYER, value: 'system' }] },
    { name: 'タグの無いファイルの結果', source: 'it(\'例\', () => {})\n', hasSuite: true, labels: [] },
    { name: '存在しないファイルの結果', source: undefined, hasSuite: true, labels: [] },
    { name: 'parentSuite を持たない結果', source: `// ${TAG} component\n`, hasSuite: false, labels: [] },
  ])('$name には、layer を追加しない', async ({ name, source, hasSuite, labels }) => {
    await explains(`テストのファイルのタグから \`layer\` を付ける \`reportLabelsListener\` のテストです。${name}の場合に、\`layer\` を追加しないことを確認します。`)
    const result = givenStepSync('layer を追加する条件に合わない結果がある', () => testResult(hasSuite ? parentSuite(testFile(source)) : undefined, labels))
    whenStepSync('結果を listener に渡す', () => {
      reportLabelsListener().beforeTestResultWrite?.(result)
    })
    thenStepSync('layer が変わらない', () => {
      expect(result.labels.filter(label => label.name === 'layer')).toEqual(labels)
    })
  })
})

describe('layerOf', () => {
  it.for([
    { name: '複数行のコメントにタグがあるファイル', source: `/**\n${TAG} component-integration\n*/\nimport 'vitest'\n`, expected: 'component-integration' },
    { name: '行コメントにタグがあるファイル', source: `// ${TAG} system\n`, expected: 'system' },
    { name: 'タグの無いファイル', source: 'it(\'例\', () => {})\n', expected: undefined },
    { name: '存在しないファイル', source: undefined, expected: undefined },
  ])('$name からは、$expected を返す', async ({ name, source, expected }) => {
    await explains(`テストのファイルのタグからテストレベルを読む \`layerOf\` のテストです。${name}の場合に、\`${String(expected)}\` を返すことを確認します。`)
    const file = givenStepSync('テストのファイルのパスがある', () => testFile(source))
    const layer = whenStepSync('テストレベルを読む', () => layerOf(file))
    thenStepSync('タグのテストレベルを返し、タグが無ければ undefined を返す', () => {
      expect(layer).toBe(expected)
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
    const file = givenStepSync('テストのファイルのパスがある', () => testFile(source))
    const feature = whenStepSync('機能の識別子を読む', () => featureOf(file))
    thenStepSync('testFeature に指定した識別子を返し、指定が無ければ undefined を返す', () => {
      expect(feature).toBe(expected)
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
