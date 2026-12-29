import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
import { featureStory, findUp, layerOf, loadItemTable, loadLayerTable, reportLabelsListener, severityOf } from '../src/vitest/report-labels.js'
import type { ItemTable, LayerRule } from '../src/vitest/report-labels.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'
import { explains } from '../src/vitest/explains.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')
const LIB_ROOT = path.resolve(import.meta.dirname, '..')
const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'report-labels')
const VITEST = path.join(path.dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')
const FIXTURE_DIRECTORY = 'libs/living-docs/tests/fixtures/report-labels'

const TABLE: ItemTable = {
  prefix: 'PT',
  plugin: 'pecot-tools',
  names: new Map([['PT-AWS-S3-LS', 'aws_s3_ls'], ['PT-AWS-STS-GET-CALLER-IDENTITY', 'aws_sts_get_caller_identity']]),
}
const FILE = 'plugins/pecot-tools/cli/tests/integration/tools-reject.test.ts'

// allure-vitest が書き出す直前の結果のうち、listener が読む欄だけを持つもの。
function testResult(parentSuite: string | undefined, ids: readonly string[], labels: readonly Label[] = []): TestResult {
  const tags = ids.map(id => ({ name: LabelName.TAG, value: id }))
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
    labels: [...(parentSuite === undefined ? [] : [{ name: LabelName.PARENT_SUITE, value: parentSuite }]), ...tags, ...labels],
    links: [],
  }
}

// allure-vitest と同じく、getProjectRoot() からのテストのファイルのパス。
const PARENT_SUITE = path.relative(getProjectRoot(), path.join(REPO_ROOT, FILE))

const HIERARCHY: ReadonlySet<string> = new Set(['epic', 'feature', 'story'])

function hierarchy(labels: readonly Label[]): Label[] {
  return labels.filter(label => HIERARCHY.has(label.name))
}

function severities(labels: readonly Label[]): string[] {
  return labels.filter(label => label.name === 'severity').map(label => label.value)
}

const LANE_LABELS: readonly Label[] = [{ name: 'project', value: 'pecot-tools' }, { name: 'lane', value: 'test-mcp' }]

const labelSchema = z.object({ name: z.string(), value: z.string() })
const childResultSchema = z.object({
  name: z.string(),
  status: z.string(),
  labels: z.array(labelSchema),
})

// 関数が投げた値を返す。投げなければ、投げなかったことを示すエラーを返す
function thrownBy(body: () => unknown): unknown {
  try {
    body()
  }
  catch (error: unknown) {
    return error
  }
  return new Error('did not throw')
}

function readChildResult(file: string): z.infer<typeof childResultSchema> {
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
  return childResultSchema.parse(data)
}

describe('featureStory', () => {
  it.for([
    { name: 'ID が無い', ids: [], file: FILE, expected: { feature: 'plugins/pecot-tools/cli/tests/integration', story: FILE } },
    { name: 'ルートの直下のファイルで ID が無い', ids: [], file: 'a.test.ts', expected: { feature: '.', story: 'a.test.ts' } },
    { name: '項目の ID が 1 つ', ids: ['PT-AWS-S3-LS-03'], file: FILE, expected: { feature: 'aws_s3_ls', story: 'PT-AWS-S3-LS-03' } },
    { name: '番号が 3 桁の項目の ID', ids: ['PT-AWS-S3-LS-103'], file: FILE, expected: { feature: 'aws_s3_ls', story: 'PT-AWS-S3-LS-103' } },
    { name: 'COMMON の後に項目の ID', ids: ['PT-COMMON-14', 'PT-AWS-S3-LS-03'], file: FILE, expected: { feature: 'aws_s3_ls', story: 'PT-AWS-S3-LS-03' } },
    { name: '項目の ID が 2 つ', ids: ['PT-AWS-STS-GET-CALLER-IDENTITY-01', 'PT-AWS-S3-LS-03'], file: FILE, expected: { feature: 'aws_sts_get_caller_identity', story: 'PT-AWS-STS-GET-CALLER-IDENTITY-01' } },
    { name: 'COMMON の ID だけが 2 つ', ids: ['PT-COMMON-02', 'PT-COMMON-14'], file: FILE, expected: { feature: 'pecot-tools 共通', story: 'PT-COMMON-02' } },
    { name: '定義書に無い ID', ids: ['PT-UNKNOWN-01'], file: FILE, expected: { feature: 'PT-UNKNOWN', story: 'PT-UNKNOWN-01' } },
    { name: '別の接頭辞の COMMON の ID', ids: ['PW-COMMON-01'], file: FILE, expected: { feature: 'PW-COMMON', story: 'PW-COMMON-01' } },
  ])('$name とき、feature と story を 1 組返す', async ({ name, ids, file, expected }) => {
    await explains(`\`feature\` と \`story\` の値を決める \`featureStory\` のテストです。渡した ID が「${name}」の場合に、決まった \`feature\` と \`story\` を 1 組返すことを確認します。`)
    const input = givenStepSync('テストのファイルと ID の並びと、定義書の項目の表がある', () => ({ ids, file }))
    const decided = whenStepSync('feature と story を決める', () => featureStory(input.ids, input.file, TABLE))
    thenStepSync('ID に応じた feature と story を 1 組返す', () => {
      expect(decided).toEqual(expected)
    })
  })

  it.for([
    { name: '項目の ID', ids: ['SM-ONE-02'], expected: { feature: 'SM-ONE', story: 'SM-ONE-02' } },
    { name: 'COMMON の ID', ids: ['SM-COMMON-01'], expected: { feature: 'SM-COMMON', story: 'SM-COMMON-01' } },
  ])('定義書の無い project の $name は、末尾の -NN を除いた項目の ID を feature にする', async ({ name, ids, expected }) => {
    await explains(`定義書の無い project の ID を扱う \`featureStory\` のテストです。${name}を渡した場合に、末尾の \`-NN\` を除いた項目の ID が \`feature\` になることを確認します。`)
    const input = givenStepSync('定義書の無い project のテストのファイルと ID の並びがある', () => ({ ids, file: 'libs/sample/tests/a.test.ts' }))
    const decided = whenStepSync('feature と story を決める', () => featureStory(input.ids, input.file, undefined))
    thenStepSync('末尾の -NN を除いた項目の ID を feature にして返す', () => {
      expect(decided).toEqual(expected)
    })
  })
})

describe('severityOf', () => {
  it.for([
    { name: 'githooks のテスト', project: 'githooks', lane: 'test-hooks', hasIds: false, expected: Severity.MINOR },
    { name: 'living-docs の ID を持つテスト', project: 'living-docs', lane: 'test-lib', hasIds: true, expected: Severity.MINOR },
    { name: 'docs-site の ID を持つテスト', project: 'docs-site', lane: 'test-lib', hasIds: true, expected: Severity.MINOR },
    { name: 'test-release のテストスイートのテスト', project: 'pecot-tools', lane: 'test-release', hasIds: false, expected: Severity.BLOCKER },
    { name: 'test-release のテストスイートの ID を持つテスト', project: 'pecot-workflow', lane: 'test-release', hasIds: true, expected: Severity.BLOCKER },
    { name: 'nx-release のテスト', project: 'nx-release', lane: 'test-lib', hasIds: false, expected: Severity.BLOCKER },
    { name: 'pecot-tools の ID を持つテスト', project: 'pecot-tools', lane: 'test-mcp', hasIds: true, expected: Severity.CRITICAL },
    { name: 'pecot-actions の ID を持つテスト', project: 'pecot-actions', lane: 'test-lib', hasIds: true, expected: Severity.CRITICAL },
    { name: 'pecot-tools の ID を持たないテスト', project: 'pecot-tools', lane: 'test-mcp', hasIds: false, expected: Severity.NORMAL },
    { name: 'text-rules のテスト', project: 'text-rules', lane: 'test-lib', hasIds: false, expected: Severity.NORMAL },
    { name: 'project とテストスイートの無いテスト', project: '', lane: '', hasIds: false, expected: Severity.NORMAL },
  ])('$name には、段階 $expected を返す', async ({ name, project, lane, hasIds, expected }) => {
    await explains(`テストの重大度を決める \`severityOf\` のテストです。${name}の場合に、表の上から読んで最初に当てはまる段階の \`${expected}\` を返すことを確認します。`)
    const input = givenStepSync('テストの project とテストスイートと、ID の有無がある', () => ({ project, lane, hasIds }))
    const severity = whenStepSync('重大度の段階を決める', () => severityOf(input.project, input.lane, input.hasIds))
    thenStepSync('表で最初に当てはまる段階を返す', () => {
      expect(severity).toBe(expected)
    })
  })
})

describe('loadItemTable', () => {
  it.for([
    { name: 'pecot-tools', project: 'plugins/pecot-tools', item: 'PT-AWS-S3-LS', expected: 'aws_s3_ls' },
    { name: 'pecot-workflow', project: 'plugins/pecot-workflow', item: 'PW-ISSUE-CHECK', expected: 'issue_check' },
  ])('$name の generated.json から、項目の ID で name を引ける表を作る', async ({ name, project, item, expected }) => {
    await explains(`定義書の項目の表を作る \`loadItemTable\` のテストです。${name} の \`interface/generated.json\` から、項目の ID で \`name\` を引ける表ができることを確認します。`)
    const directory = givenStepSync('generated.json を持つ project がある', () => path.join(REPO_ROOT, project))
    const table = whenStepSync('項目の表を作る', () => loadItemTable(directory))
    thenStepSync('項目の ID で name を引ける表を返す', () => {
      expect(table?.plugin).toBe(name)
      expect(table?.names.get(item)).toBe(expected)
    })
  })

  it.for([
    { name: '配列', content: [], message: 'がオブジェクトでない' },
    { name: 'entries の name が無い', content: { prefix: 'SM', plugin: 'sample', entries: [{ id: 'SM-ONE' }] }, message: 'に prefix・plugin・entries（id と name）が無い' },
  ])('generated.json が$name だと、ファイルの名前を添えて止める', async ({ name, content, message }) => {
    await explains(`定義書の項目の表を作る \`loadItemTable\` のテストです。\`generated.json\` が「${name}」の場合に、ファイルの名前を含むエラーで止まることを確認します。`)
    const project = givenStepSync('形の不正な generated.json を持つ一時の project がある', () => {
      const directory = mkdtempSync(path.join(tmpdir(), 'living-docs-report-labels-table-'))
      onTestFinished(() => {
        rmSync(directory, { recursive: true, force: true })
      })
      mkdirSync(path.join(directory, 'interface'))
      writeFileSync(path.join(directory, 'interface', 'generated.json'), JSON.stringify(content))
      return directory
    })
    const thrown = whenStepSync('項目の表を作る', () => thrownBy(() => loadItemTable(project)))
    thenStepSync('ファイルの名前を含むエラーで止まる', () => {
      expect(() => {
        throw thrown
      }).toThrow(`${path.join(project, 'interface', 'generated.json')} ${message}`)
    })
  })

  it('interface/generated.json の無い project では、表を返さない', async () => {
    await explains('定義書の項目の表を作る `loadItemTable` のテストです。`interface/generated.json` の無い project の場合に、`undefined` を返すことを確認します。')
    const directory = givenStepSync('interface/generated.json の無い project がある', () => LIB_ROOT)
    const table = whenStepSync('項目の表を作る', () => loadItemTable(directory))
    thenStepSync('表を返さない', () => {
      expect(table).toBeUndefined()
    })
  })
})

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
  it('ID を持つ結果に、ID の属する定義書の項目の name と ID を足す', async () => {
    await explains('結果を書き出す前に呼ぶ `reportLabelsListener` のテストです。要件の ID を持つ結果に、定義書の項目の `name` の `feature` と、ID の `story` が付くことを確認します。')
    const result = givenStepSync('COMMON の ID と項目の ID を持つ結果がある', () => testResult(PARENT_SUITE, ['PT-COMMON-14', 'PT-AWS-S3-LS-03']))
    whenStepSync('書き出す前の listener を呼び出す', () => {
      reportLabelsListener().beforeTestResultWrite?.(result)
    })
    thenStepSync('項目の name の feature と、ID の story を足す', () => {
      expect(hierarchy(result.labels)).toEqual([
        { name: LabelName.FEATURE, value: 'aws_s3_ls' },
        { name: LabelName.STORY, value: 'PT-AWS-S3-LS-03' },
      ])
    })
  })

  it('ID を持たない結果に、リポのルートからのディレクトリとファイルを足す', async () => {
    await explains('結果を書き出す前に呼ぶ `reportLabelsListener` のテストです。要件の ID を持たない結果に、リポのルートからのディレクトリとファイルのパスが付くことを確認します。')
    const result = givenStepSync('ID を持たない結果がある', () => testResult(PARENT_SUITE, []))
    whenStepSync('書き出す前の listener を呼び出す', () => {
      reportLabelsListener().beforeTestResultWrite?.(result)
    })
    thenStepSync('リポのルートからのディレクトリとファイルのパスを足す', () => {
      expect(hierarchy(result.labels)).toEqual([
        { name: LabelName.FEATURE, value: 'plugins/pecot-tools/cli/tests/integration' },
        { name: LabelName.STORY, value: FILE },
      ])
    })
  })

  it.for([
    { name: 'feature', label: { name: LabelName.FEATURE, value: 'given' } },
    { name: 'story', label: { name: LabelName.STORY, value: 'given' } },
  ])('$name を持つ結果には、足さない', async ({ name, label }) => {
    await explains(`結果を書き出す前に呼ぶ \`reportLabelsListener\` のテストです。\`${name}\` のラベルを既に持つ結果の場合に、ラベルを追加しないことを確認します。`)
    const result = givenStepSync('機能の階層のラベルを既に持つ結果がある', () => testResult(PARENT_SUITE, ['PT-AWS-S3-LS-03'], [label]))
    whenStepSync('書き出す前の listener を呼び出す', () => {
      reportLabelsListener().beforeTestResultWrite?.(result)
    })
    thenStepSync('機能の階層のラベルを足さない', () => {
      expect(hierarchy(result.labels)).toEqual([label])
    })
  })

  it.for([
    { name: 'pecot-tools の test-mcp で ID を持つ', project: 'pecot-tools', lane: 'test-mcp', ids: ['PT-AWS-S3-LS-03'], expected: Severity.CRITICAL },
    { name: 'pecot-tools の test-mcp で ID を持たない', project: 'pecot-tools', lane: 'test-mcp', ids: [], expected: Severity.NORMAL },
    { name: 'nx-release の test-lib で ID を持たない', project: 'nx-release', lane: 'test-lib', ids: [], expected: Severity.BLOCKER },
    { name: 'githooks の test-hooks で ID を持つ', project: 'githooks', lane: 'test-hooks', ids: ['PT-AWS-S3-LS-03'], expected: Severity.MINOR },
    { name: 'pecot-tools の test-release で ID を持つ', project: 'pecot-tools', lane: 'test-release', ids: ['PT-AWS-S3-LS-03'], expected: Severity.BLOCKER },
  ])('severity の無い結果が $name とき、結果の project・テストスイートと ID から決めた段階を 1 つ足す', async ({ name, project, lane, ids, expected }) => {
    await explains(`結果を書き出す前に呼ぶ \`reportLabelsListener\` のテストです。severity の無い、${name}結果に、結果のラベルから読んだ project とテストスイートで決めた \`${expected}\` が 1 つ付くことを確認します。`)
    const result = givenStepSync('severity が無く、project とテストスイートのラベルを持つ結果がある', () => testResult(PARENT_SUITE, ids, [{ name: 'project', value: project }, { name: 'lane', value: lane }]))
    whenStepSync('書き出す前の listener を呼び出す', () => {
      reportLabelsListener().beforeTestResultWrite?.(result)
    })
    thenStepSync('project とテストスイートと ID から決めた段階を 1 つ足す', () => {
      expect(severities(result.labels)).toEqual([expected])
    })
  })

  it('severity を持つ結果には、段階を足さず、テストに書いた段階を残す', async () => {
    await explains('結果を書き出す前に呼ぶ `reportLabelsListener` のテストです。テストに書いた `trivial` の severity を持つ結果の場合に、段階を追加せず `trivial` だけが残ることを確認します。')
    const result = givenStepSync('trivial の severity を持つ結果がある', () => testResult(PARENT_SUITE, ['PT-AWS-S3-LS-03'], [...LANE_LABELS, { name: LabelName.SEVERITY, value: Severity.TRIVIAL }]))
    whenStepSync('書き出す前の listener を呼び出す', () => {
      reportLabelsListener().beforeTestResultWrite?.(result)
    })
    thenStepSync('段階を足さず、trivial だけを残す', () => {
      expect(severities(result.labels)).toEqual([Severity.TRIVIAL])
    })
  })

  it('ID の形でない tag だけを持つ結果は、ID を持たない結果として扱う', async () => {
    await explains('結果を書き出す直前にラベルを足す `reportLabelsListener` のテストです。要件の識別子と `eval` の `tag` を持つ結果の `feature` が、テストのファイルのディレクトリになることを確認します。')
    const result = givenStepSync('要件の識別子と eval の tag を持つ結果がある', () => testResult(PARENT_SUITE, ['req-issue_check-001', 'eval']))
    whenStepSync('結果を書き出す直前の処理を呼ぶ', () => {
      reportLabelsListener().beforeTestResultWrite?.(result)
    })
    thenStepSync('feature にテストのファイルのディレクトリが入る', () => {
      expect(result.labels.filter(label => label.name === 'feature')).toEqual([{ name: LabelName.FEATURE, value: path.posix.dirname(FILE) }])
    })
  })

  it('feature と story を持つ結果にも、severity は足す', async () => {
    await explains('結果を書き出す前に呼ぶ `reportLabelsListener` のテストです。`feature` と `story` を既に持つ結果の場合も、severity が 1 つ付き、機能の階層のラベルは変わらないことを確認します。')
    const given: Label[] = [{ name: LabelName.FEATURE, value: 'given' }, { name: LabelName.STORY, value: 'given' }]
    const result = givenStepSync('feature と story を持つ結果がある', () => testResult(PARENT_SUITE, [], [...LANE_LABELS, ...given]))
    whenStepSync('書き出す前の listener を呼び出す', () => {
      reportLabelsListener().beforeTestResultWrite?.(result)
    })
    thenStepSync('severity を 1 つ足し、機能の階層のラベルを変えない', () => {
      expect(severities(result.labels)).toEqual([Severity.NORMAL])
      expect(hierarchy(result.labels)).toEqual(given)
    })
  })

  it('parentSuite を持たない結果には、足さない', async () => {
    await explains('結果を書き出す前に呼ぶ `reportLabelsListener` のテストです。`parentSuite` のラベルを持たない結果の場合に、ラベルを追加しないことを確認します。')
    const result = givenStepSync('parentSuite のラベルを持たない結果がある', () => testResult(undefined, ['PT-AWS-S3-LS-03']))
    whenStepSync('書き出す前の listener を呼び出す', () => {
      reportLabelsListener().beforeTestResultWrite?.(result)
    })
    thenStepSync('機能の階層のラベルを足さない', () => {
      expect(hierarchy(result.labels)).toEqual([])
    })
  })

  it('generated.json は、ID の無い結果では読まない', async () => {
    await explains('定義書の読み込みの回数についての `reportLabelsListener` のテストです。ID の無い結果を渡した場合に、`generated.json` を読まないことを確認します。')
    const loaded: string[] = []
    const listener = givenStepSync('定義書を読んだ project を記録する listener がある', () => reportLabelsListener((project) => {
      loaded.push(path.relative(REPO_ROOT, project))
      return loadItemTable(project)
    }))
    whenStepSync('ID の無い結果を渡す', () => {
      listener.beforeTestResultWrite?.(testResult(PARENT_SUITE, []))
    })
    thenStepSync('定義書を読まない', () => {
      expect(loaded).toEqual([])
    })
  })

  it('generated.json は、ID を持つ結果が続いても、project ごとに 1 回だけ読む', async () => {
    await explains('定義書の読み込みの回数についての `reportLabelsListener` のテストです。同じ project の、ID を持つ 2 つの結果を渡した場合に、`generated.json` を 1 回だけ読むことを確認します。')
    const loaded: string[] = []
    const listener = givenStepSync('定義書を読んだ project を記録する listener がある', () => reportLabelsListener((project) => {
      loaded.push(path.relative(REPO_ROOT, project))
      return loadItemTable(project)
    }))
    whenStepSync('ID を持つ 2 つの結果を順に渡す', () => {
      for (const ids of [['PT-AWS-S3-LS-03'], ['PT-COMMON-14']]) listener.beforeTestResultWrite?.(testResult(PARENT_SUITE, ids))
    })
    thenStepSync('定義書を project ごとに 1 回だけ読む', () => {
      expect(loaded).toEqual(['plugins/pecot-tools'])
    })
  })

  it('layer を持たない結果に、project のテストレベルの表で引いたテストレベルを足し、表は project ごとに 1 回だけ読む', async () => {
    await explains('テストレベルの表から `layer` を付ける `reportLabelsListener` のテストです。結果のファイルに当たる規則のテストレベルが付き、表の読み込みが project ごとに 1 回であることを確認します。')
    const loaded: string[] = []
    const listener = givenStepSync('テストレベルの表を差し替え、表を読んだ project を記録する listener がある', () => reportLabelsListener(loadItemTable, (project) => {
      loaded.push(path.relative(REPO_ROOT, project))
      return [{ layer: 'component', path: 'cli/' }, { layer: 'component-integration', path: 'cli/tests/integration/' }]
    }))
    const results = givenStepSync('layer を持たない 2 つの結果がある', () => [testResult(PARENT_SUITE, []), testResult(PARENT_SUITE, [])])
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

  it.for([
    { name: 'feature', label: { name: LabelName.FEATURE, value: 'given' } },
    { name: 'story', label: { name: LabelName.STORY, value: 'given' } },
  ])('$name を持つ結果にも、機能の階層は足さずに、表で引いた layer を足す', async ({ name, label }) => {
    await explains(`テストレベルの表から \`layer\` を付ける \`reportLabelsListener\` のテストです。\`${name}\` のラベルを既に持つ結果の場合に、機能の階層のラベルは変えずに、表のテストレベルの \`layer\` を追加することを確認します。`)
    const result = givenStepSync('機能の階層のラベルを既に持つ結果がある', () => testResult(PARENT_SUITE, [], [label]))
    whenStepSync('テストレベルの表を差し替えた listener を呼び出す', () => {
      reportLabelsListener(loadItemTable, () => [{ layer: 'component-integration', path: 'cli/tests/integration/' }]).beforeTestResultWrite?.(result)
    })
    thenStepSync('機能の階層を変えずに、表で引いた layer を足す', () => {
      expect(hierarchy(result.labels)).toEqual([label])
      expect(result.labels.filter(item => item.name === 'layer')).toEqual([{ name: LabelName.LAYER, value: 'component-integration' }])
    })
  })

  it.for([
    { name: 'layer を持つ結果', labels: [{ name: LabelName.LAYER, value: 'system' }], table: [{ layer: 'component', path: 'cli/' }], expected: [{ name: LabelName.LAYER, value: 'system' }] },
    { name: 'テストレベルの表の無い project の結果', labels: [], table: undefined, expected: [] },
    { name: '表のどの規則にも当たらない結果', labels: [], table: [{ layer: 'component', path: 'scripts/' }], expected: [] },
  ])('$name には、layer を足さない', async ({ name, labels, table, expected }) => {
    await explains(`テストレベルの表から \`layer\` を付ける \`reportLabelsListener\` のテストです。${name}の場合に、\`layer\` を追加しないことを確認します。`)
    const result = givenStepSync('layer を足す条件にそろわない結果がある', () => testResult(PARENT_SUITE, [], labels))
    whenStepSync('テストレベルの表を差し替えた listener を呼び出す', () => {
      reportLabelsListener(loadItemTable, () => table).beforeTestResultWrite?.(result)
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
    { name: '通る', status: Status.PASSED, file: 'outcomes.fixture.ts' },
    { name: '落ちる', status: Status.FAILED, file: 'outcomes.fixture.ts' },
    { name: '本体で skip する', status: Status.SKIPPED, file: 'outcomes.fixture.ts' },
    { name: 'beforeAll の後に動く', status: Status.SKIPPED, file: 'before-all.fixture.ts' },
  ])('「$name」の結果は、epic・feature・story を 1 つずつ持つ', async ({ name, status, file }) => {
    await explains(`子の vitest を Allure の reporter 付きで実行したときの結果のテストです。「${name}」の結果が、epic・feature・story のラベルを 1 つずつ持つことを確認します。`)
    const results = givenStepSync('子の vitest を Allure の reporter 付きで実行した結果がある', () => childResults())
    const found = whenStepSync('名前で結果を探し、ラベルを添付する', () => {
      const matched = results.find(result => result.name === name)
      attachJson(`「${name}」の結果のラベル`, matched?.labels)
      return matched
    })
    thenStepSync('状態が合い、epic・feature・story を 1 つずつ持つ', () => {
      expect(found?.status).toBe(status)
      expect(hierarchy(found?.labels ?? [])).toEqual([
        { name: 'epic', value: 'fixture-project' },
        { name: LabelName.FEATURE, value: FIXTURE_DIRECTORY },
        { name: LabelName.STORY, value: `${FIXTURE_DIRECTORY}/${file}` },
      ])
    })
  })

  it('COMMON の ID の後に項目の ID を持つ結果は、項目の ID で feature と story を 1 組持つ', async () => {
    await explains('子の vitest を Allure の reporter 付きで実行したときの結果のテストです。COMMON の ID と項目の ID を持つ結果が、項目の ID の `feature` と `story` を持つことを確認します。')
    const results = givenStepSync('子の vitest を Allure の reporter 付きで実行した結果がある', () => childResults())
    const found = whenStepSync('名前で結果を探し、ラベルを添付する', () => {
      const matched = results.find(result => result.name === 'COMMON の ID の後に項目の ID を持つ')
      attachJson('結果のラベル', matched?.labels)
      return matched
    })
    thenStepSync('項目の ID の feature と story を 1 組持つ', () => {
      expect(hierarchy(found?.labels ?? [])).toEqual([
        { name: 'epic', value: 'fixture-project' },
        { name: LabelName.FEATURE, value: 'SM-ONE' },
        { name: LabelName.STORY, value: 'SM-ONE-02' },
      ])
    })
  })

  it.for([
    { name: '通る', expected: Severity.BLOCKER },
    { name: '落ちる', expected: Severity.BLOCKER },
    { name: '本体で skip する', expected: Severity.BLOCKER },
    { name: 'beforeAll の後に動く', expected: Severity.BLOCKER },
    { name: 'COMMON の ID の後に項目の ID を持つ', expected: Severity.BLOCKER },
    { name: 'テストに段階を書く', expected: Severity.TRIVIAL },
  ])('「$name」の結果は、severity を 1 つだけ持つ', async ({ name, expected }) => {
    await explains(`子の vitest を Allure の reporter 付きで実行したときの結果のテストです。「${name}」の結果が、severity のラベルを \`${expected}\` の 1 つだけ持つことを確認します。`)
    const results = givenStepSync('子の vitest を Allure の reporter 付きで実行した結果がある', () => childResults())
    const found = whenStepSync('名前で結果を探し、ラベルを添付する', () => {
      const matched = results.find(result => result.name === name)
      attachJson(`「${name}」の結果のラベル`, matched?.labels)
      return matched
    })
    thenStepSync('severity を 1 つだけ持つ', () => {
      expect(severities(found?.labels ?? [])).toEqual([expected])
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
