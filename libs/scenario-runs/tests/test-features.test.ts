import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import type { ProfileRun } from '../src/infra/cucumber.js'
import { testFeatures } from '../src/test-features.js'
import { explains } from './_helpers/explains.js'
import { temporaryRepository } from './_helpers/repository.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { thrownMessage } from './_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

const FEATURES = 'plugins/pecot-tools/cli/tests/features'
const CONFIG = `${FEATURES}/cucumber.mjs`
const GHERKIN = [
  'Feature: f',
  '',
  '  @system',
  '  Scenario: 確かめる',
  '    Given g',
  '',
  '  @system @eval',
  '  Scenario: 判定する',
  '    Given g',
  '',
  '  @component-integration',
  '  Scenario: 部品を確かめる',
  '    Given g',
  '',
].join('\n')
const ASSERT_AT = `${FEATURES}/a.feature:4`
const EVAL_AT = `${FEATURES}/a.feature:8`

interface FakeRunner {
  readonly runs: ProfileRun[]
  readonly run: (run: ProfileRun) => number
}

// cucumber-js の起動の代わりに、渡した値を控え、statuses の順に終了コードを返す
function fakeRunner(statuses: readonly number[] = []): FakeRunner {
  const runs: ProfileRun[] = []
  return {
    runs,
    run: (run) => {
      runs.push(run)
      return statuses[runs.length - 1] ?? 0
    },
  }
}

function repositoryWith(features: Readonly<Record<string, string>>): TemporaryRepository {
  const repository = temporaryRepository()
  onTestFinished(() => {
    repository.remove()
    vi.restoreAllMocks()
  })
  repository.write('README.md', 'x\n')
  for (const [name, content] of Object.entries(features)) repository.write(`${FEATURES}/${name}`, content)
  repository.commit('initial')
  return repository
}

function rootOf(repository: TemporaryRepository): string {
  return repository.git('rev-parse', '--show-toplevel').trim()
}

describe('testFeatures --project', () => {
  it('再実行の対象の assert の Scenario だけを default の profile に渡し、その終了コードを返す', async () => {
    await explains('シナリオの実行のテストです。記録の無い assert と @eval の Scenario がある場合に、assert の Scenario だけを default の profile に渡すことを確認します。渡すときは `<feature>:<line>` を使います。`@system` のタグとリポのルートで実行し、その終了コードを返します。')
    const repository = givenStepSync('記録の無い assert と @eval の Scenario がある', () => repositoryWith({ 'a.feature': GHERKIN }))
    const runner = givenStepSync('終了コード 5 を返す cucumber-js の代わりがある', () => fakeRunner([5]))
    const code = whenStepSync('pecot-tools のシナリオを実行する', () => testFeatures(['--project', 'pecot-tools'], repository.root, runner.run))
    thenStepSync('assert の Scenario だけを渡して終了コードを返す', () => {
      expect(code).toBe(5)
      expect(runner.runs).toEqual([{ config: CONFIG, profile: 'default', tags: '@system', paths: [ASSERT_AT], cwd: rootOf(repository) }])
    })
  })

  it('--release は @eval の Scenario を eval の profile に分けて渡し、失敗した方の終了コードを返す', async () => {
    await explains('シナリオの実行のテストです。`--release` を付けた場合に、assert の Scenario と @eval の Scenario を分けて渡すことを確認します。assert は default の profile に、@eval は eval の profile に渡します。終了コードは 0 でない値を返します。')
    const repository = givenStepSync('assert と @eval の Scenario がある', () => repositoryWith({ 'a.feature': GHERKIN }))
    const runner = givenStepSync('eval の profile だけ終了コード 1 を返す cucumber-js の代わりがある', () => fakeRunner([0, 1]))
    const code = whenStepSync('--release で実行する', () => testFeatures(['--project', 'pecot-tools', '--release'], repository.root, runner.run))
    thenStepSync('2 つの profile に分けて渡し、1 を返す', () => {
      expect(code).toBe(1)
      expect(runner.runs).toEqual([
        { config: CONFIG, profile: 'default', tags: '@system', paths: [ASSERT_AT], cwd: rootOf(repository) },
        { config: CONFIG, profile: 'eval', tags: '@system', paths: [EVAL_AT], cwd: rootOf(repository) },
      ])
    })
  })

  it('--all は記録に関わらず assert の Scenario をすべて渡す', async () => {
    await explains('シナリオの実行のテストです。`--all` を付けた場合に、記録と関わりなく、@eval を除くすべての @system の Scenario を default の profile に渡すことを確認します。')
    const repository = givenStepSync('2 つの .feature に assert の Scenario がある', () => repositoryWith({ 'a.feature': GHERKIN, 'b.feature': '@system\nFeature: b\n\n  Scenario: 後\n    Given g\n' }))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const code = whenStepSync('--all で実行する', () => testFeatures(['--project', 'pecot-tools', '--all'], repository.root, runner.run))
    thenStepSync('assert の Scenario をすべて渡す', () => {
      expect(code).toBe(0)
      expect(runner.runs.map(run => [run.profile, run.paths])).toEqual([['default', [ASSERT_AT, `${FEATURES}/b.feature:4`]]])
    })
  })

  it('<feature>:<line> は cwd から読んで、その Scenario だけを渡す', async () => {
    await explains('シナリオの実行のテストです。`<feature>:<line>` を指定した場合に、パスを cwd から読んでリポのルートからのパスにし、その Scenario だけを渡すことを確認します。`--release` を付ければ @eval の Scenario も指定できます。')
    const repository = givenStepSync('assert と @eval の Scenario がある', () => repositoryWith({ 'a.feature': GHERKIN }))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const code = whenStepSync('features のディレクトリから 2 つの Scenario を指定して実行する', () => testFeatures(['--project', 'pecot-tools', '--release', 'a.feature:8', 'a.feature:4'], path.join(repository.root, FEATURES), runner.run))
    thenStepSync('指定した Scenario を profile に分けて渡す', () => {
      expect(code).toBe(0)
      expect(runner.runs.map(run => [run.profile, run.paths])).toEqual([['default', [ASSERT_AT]], ['eval', [EVAL_AT]]])
    })
  })

  it('再実行の対象が無いときは、cucumber-js を起動せずに 0 を返す', async () => {
    await explains('シナリオの実行のテストです。@system の Scenario が無い場合に、cucumber-js を起動せず、対象が無いことを標準出力に書いて終了コード 0 を返すことを確認します。')
    const repository = givenStepSync('シナリオの無いリポがある', () => repositoryWith({}))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const written = givenStepSync('標準出力を控える', () => {
      const chunks: string[] = []
      vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        chunks.push(String(chunk))
        return true
      })
      return chunks
    })
    const code = whenStepSync('pecot-tools のシナリオを実行する', () => testFeatures(['--project', 'pecot-tools'], repository.root, runner.run))
    thenStepSync('起動せずに 0 を返す', () => {
      expect(code).toBe(0)
      expect(runner.runs).toEqual([])
      expect(written).toEqual(['pecot-tools: 再実行するシナリオはありません\n'])
    })
  })
})

describe('testFeatures --features', () => {
  it('ディレクトリの cucumber.mjs を default の profile で、--release では eval の profile でも実行する', async () => {
    await explains('シナリオの実行のテストです。`--features` を指定した場合に、そのディレクトリの `cucumber.mjs` を default の profile に渡すことを確認します。paths は profile のすべてを渡し、`--release` を付けると eval の profile にも渡します。')
    const cwd = givenStepSync('libs/scenario-runs にいる', () => path.resolve(import.meta.dirname, '..'))
    const runner = givenStepSync('default が 2 を返す cucumber-js の代わりがある', () => fakeRunner([2, 0]))
    const codes = whenStepSync('--release の有り無しで実行する', () => [
      testFeatures(['--features', 'tests/features'], cwd, runner.run),
      testFeatures(['--features', 'tests/features', '--release'], cwd, runner.run),
    ])
    thenStepSync('profile ごとに渡し、0 でない終了コードを返す', () => {
      const config = path.join(cwd, 'tests/features/cucumber.mjs')
      expect(codes).toEqual([2, 0])
      expect(runner.runs).toEqual([
        { config, profile: 'default', tags: '@system', paths: [], cwd },
        { config, profile: 'default', tags: '@system', paths: [], cwd },
        { config, profile: 'eval', tags: '@system', paths: [], cwd },
      ])
    })
  })
})

describe('testFeatures の失敗', () => {
  it.each([
    { case: '--features と --project のどちらも無い', arguments_: [], message: '--features か --project を指定してください。' },
    { case: '--features に --project', arguments_: ['--features', 'x', '--project', 'pecot-tools'], message: '--features には --release だけを付けられます。' },
    { case: '--features に --all', arguments_: ['--features', 'x', '--all'], message: '--features には --release だけを付けられます。' },
    { case: '--features に Scenario', arguments_: ['--features', 'x', 'a.feature:4'], message: '--features には --release だけを付けられます。' },
    { case: '--all と Scenario', arguments_: ['--project', 'pecot-tools', '--all', 'a.feature:4'], message: '--all と <feature>:<line> は一緒に指定できません' },
    { case: 'シナリオを持たない project', arguments_: ['--project', 'workflow-core'], message: 'シナリオを持つ project ではありません: workflow-core' },
    { case: '行の無い Scenario', arguments_: ['--project', 'pecot-tools', 'a.feature'], message: 'Scenario は <feature>:<line> で指定してください: a.feature' },
    { case: 'features の外', arguments_: ['--project', 'pecot-tools', '../../../../../README.feature:1'], message: 'pecot-tools の plugins/pecot-tools/cli/tests/features の下の .feature ではありません' },
    { case: 'Scenario の無い行', arguments_: ['--project', 'pecot-tools', 'a.feature:5'], message: 'その行に Scenario がありません: a.feature:5' },
    { case: '--release の無い @eval', arguments_: ['--project', 'pecot-tools', 'a.feature:8'], message: `@eval の Scenario は --release を付けて指定してください: ${EVAL_AT}` },
    { case: '@system の無い Scenario', arguments_: ['--project', 'pecot-tools', 'a.feature:12'], message: '@system の Scenario ではありません。@component・@component-integration は pecot-tools:test-features で実行します: a.feature:12' },
  ])('引数が違うとき（$case）は、cucumber-js を起動せず、例外にする', async ({ arguments_, message }) => {
    await explains('シナリオの実行の引数の確認のテストです。オプションの組み合わせ・project・Scenario の指定が違う場合に、cucumber-js を起動せず、理由を含むエラーを投げることを確認します。')
    const repository = givenStepSync('assert と @eval の Scenario がある', () => repositoryWith({ 'a.feature': GHERKIN }))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const thrown = whenStepSync('違う引数で実行する', () => thrownMessage(() => testFeatures(arguments_, path.join(repository.root, FEATURES), runner.run)))
    thenStepSync('理由を含むエラーを投げ、起動しない', () => {
      expect(thrown).toContain(message)
      expect(runner.runs).toEqual([])
    })
  })
})
