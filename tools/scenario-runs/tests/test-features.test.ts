/**
@module-tag component-integration
*/
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import type { ProfileRun } from '../src/infra/cucumber.js'
import { testFeatures } from '../src/test-features.js'
import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { temporaryRepository } from './_helpers/repository.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { thrownMessage } from './_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

const FEATURES = 'plugins/pecot-tools/features'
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
  it('普段の実行は、@eval の無い Scenario をすべて default の profile に渡し、終了コードを返す', async () => {
    await explains('シナリオの実行のテストです。2 つの .feature に assert と @eval の Scenario がある場合を扱います。記録と関わりなく、@eval の無いすべての @system の Scenario を `<feature>:<line>` で default の profile へ渡すことを確認します。終了コードは cucumber-js のものを返します。')
    const repository = givenStepSync('2 つの .feature に assert の Scenario と @eval の Scenario がある', () => repositoryWith({ 'a.feature': GHERKIN, 'b.feature': '@system\nFeature: b\n\n  Scenario: 後\n    Given g\n' }))
    const runner = givenStepSync('終了コード 1 を返す cucumber-js の代わりがある', () => fakeRunner([1]))
    const code = whenStepSync('pecot-tools のシナリオを実行する', () => testFeatures(['--project', 'pecot-tools'], repository.root, runner.run))
    thenStepSync('@eval の無い Scenario をすべて default の profile だけに渡し、1 を返す', () => {
      expect(code).toBe(1)
      expect(runner.runs).toEqual([
        { config: CONFIG, profile: 'default', tags: '@system or @system-integration', paths: [ASSERT_AT, `${FEATURES}/b.feature:4`], cwd: rootOf(repository) },
      ])
    })
  })

  it('--eval --all は記録とスキルの変更に関わらず @eval の Scenario をすべて eval の profile に渡す', async () => {
    await explains('eval の実行のテストです。`--eval --all` を付けた場合に、記録とスキルのディレクトリの変更と関わりなく、すべての @eval の Scenario を eval の profile に渡すことを確認します。')
    const repository = givenStepSync('assert と @eval の Scenario がある', () => repositoryWith({ 'a.feature': GHERKIN }))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const code = whenStepSync('--eval --all で実行する', () => testFeatures(['--project', 'pecot-tools', '--eval', '--all'], repository.root, runner.run))
    thenStepSync('@eval の Scenario だけを eval の profile に渡す', () => {
      expect(code).toBe(0)
      expect(runner.runs.map(run => [run.profile, run.paths])).toEqual([['eval', [EVAL_AT]]])
    })
  })

  it('<feature>:<line> で @system-integration の Scenario を指定すると、default の profile に渡す', async () => {
    await explains('シナリオの実行のテストです。`@system-integration` の Scenario を `<feature>:<line>` で指定すると、default の profile に渡すことを確認します。')
    const repository = givenStepSync('@system-integration の Scenario がある', () => repositoryWith({ 'b.feature': '@system-integration\nFeature: b\n\n  Scenario: 実物の場面\n    Given g\n' }))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const code = whenStepSync('features のディレクトリから @system-integration の Scenario を指定して実行する', () => testFeatures(['--project', 'pecot-tools', 'b.feature:4'], path.join(repository.root, FEATURES), runner.run))
    thenStepSync('指定した Scenario を default の profile に渡す', () => {
      expect(code).toBe(0)
      expect(runner.runs.map(run => [run.profile, run.paths])).toEqual([['default', [`${FEATURES}/b.feature:4`]]])
    })
  })

  it('<feature>:<line> は cwd から読んで、その Scenario だけを渡す', async () => {
    await explains('シナリオの実行のテストです。`<feature>:<line>` を指定した場合に、パスを cwd から読んでリポのルートからのパスにし、その Scenario だけを渡すことを確認します。@eval の Scenario は `--eval` を付けて指定します。')
    const repository = givenStepSync('assert と @eval の Scenario がある', () => repositoryWith({ 'a.feature': GHERKIN }))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const cwd = path.join(repository.root, FEATURES)
    const codes = whenStepSync('features のディレクトリから assert と @eval の Scenario をそれぞれ指定して実行する', () => [
      testFeatures(['--project', 'pecot-tools', 'a.feature:4'], cwd, runner.run),
      testFeatures(['--project', 'pecot-tools', '--eval', 'a.feature:8'], cwd, runner.run),
    ])
    thenStepSync('指定した Scenario をそれぞれの profile に渡す', () => {
      expect(codes).toEqual([0, 0])
      expect(runner.runs.map(run => [run.profile, run.paths])).toEqual([['default', [ASSERT_AT]], ['eval', [EVAL_AT]]])
    })
  })

  it('CI が Scenario のキーを環境変数で渡すと、その Scenario だけを default の profile に渡す', async () => {
    await explains('変更した Scenario だけを実行するテストです。`PECOT_TEST_FEATURES_SCENARIOS` に 1 つの Scenario のキーがある場合に、2 つの .feature のうち、その Scenario だけを渡すことを確認します。')
    const repository = givenStepSync('2 つの .feature に @system の Scenario が 1 つずつある', () => repositoryWith({ 'a.feature': GHERKIN, 'b.feature': '@system\nFeature: b\n\n  Scenario: 後\n    Given g\n' }))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const environment = { PECOT_TEST_FEATURES_SCENARIOS: JSON.stringify([`${FEATURES}/b.feature#後`]) }
    const code = whenStepSync('b.feature の Scenario のキーを渡して実行する', () => testFeatures(['--project', 'pecot-tools'], repository.root, runner.run, environment))
    thenStepSync('b.feature の Scenario だけを渡す', () => {
      expect(code).toBe(0)
      expect(runner.runs.map(run => [run.profile, run.paths])).toEqual([['default', [`${FEATURES}/b.feature:4`]]])
    })
  })

  it('Scenario Outline の Examples の行の名前のキーを渡すと、その Scenario Outline を default の profile に渡す', async () => {
    await explains('変更した Scenario だけを実行するテストです。名前に `<列名>` を含む Scenario Outline で、列を値に置き換えた名前のキーがある場合に、その Scenario Outline を渡すことを確認します。')
    const outline = '@system\nFeature: b\n\n  Scenario Outline: <user> がログインする\n    Given g\n\n    Examples:\n      | user |\n      | alice |\n'
    const repository = givenStepSync('名前に列名を含む Scenario Outline と、別の Scenario がある', () => repositoryWith({ 'a.feature': GHERKIN, 'b.feature': outline }))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const environment = { PECOT_TEST_FEATURES_SCENARIOS: JSON.stringify([`${FEATURES}/b.feature#alice がログインする`]) }
    const code = whenStepSync('Examples の行の名前のキーを渡して実行する', () => testFeatures(['--project', 'pecot-tools'], repository.root, runner.run, environment))
    thenStepSync('Scenario Outline だけを渡す', () => {
      expect(code).toBe(0)
      expect(runner.runs.map(run => [run.profile, run.paths])).toEqual([['default', [`${FEATURES}/b.feature:4`]]])
    })
  })

  it('環境変数の Scenario のキーが、どの Scenario にも当たらないと、cucumber-js を起動せず、例外にする', async () => {
    await explains('変更した Scenario だけを実行するテストです。`PECOT_TEST_FEATURES_SCENARIOS` のキーの Scenario が存在しない場合に、何も実行せずに成功とせず、エラーを投げることを確認します。')
    const repository = givenStepSync('@system の Scenario が 1 つある', () => repositoryWith({ 'a.feature': GHERKIN }))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const environment = { PECOT_TEST_FEATURES_SCENARIOS: JSON.stringify([`${FEATURES}/a.feature#存在しない`]) }
    const thrown = whenStepSync('存在しない Scenario のキーを渡して実行する', () => thrownMessage(() => testFeatures(['--project', 'pecot-tools'], repository.root, runner.run, environment)))
    thenStepSync('理由を含むエラーを投げ、起動しない', () => {
      expect(thrown).toContain('PECOT_TEST_FEATURES_SCENARIOS の Scenario が 1 つもありません')
      expect(runner.runs).toEqual([])
    })
  })

  it('実行する Scenario が無いときは、cucumber-js を起動せずに 0 を返す', async () => {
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
      expect(written).toEqual(['pecot-tools: 実行するシナリオはありません\n'])
    })
  })
})

describe('testFeatures --project ci', () => {
  it('@github の無い Scenario を行で指定すると、cucumber-js を起動せず、ci:test-features を案内する', async () => {
    await explains('GitHub につなぐ Scenario だけを実行する project の、行の指定のテストです。`@github` の無い Scenario を指定した場合に、cucumber-js を起動せず、実行する target を含むエラーを投げることを確認します。')
    const repository = givenStepSync('ci に @github の無い Scenario がある', () => {
      const created = repositoryWith({})
      created.write('tools/ci/features/a.feature', GHERKIN)
      return created
    })
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const thrown = whenStepSync('その Scenario を指定して実行する', () => thrownMessage(() => testFeatures(['--project', 'ci', '--tag', '@github', 'tools/ci/features/a.feature:4'], repository.root, runner.run)))
    thenStepSync('ci:test-features を案内するエラーを投げ、起動しない', () => {
      expect(thrown).toContain('ほかの Scenario は ci:test-features で実行します')
      expect(runner.runs).toEqual([])
    })
  })

  it('--tag を指定すると、そのタグのある Scenario だけを default の profile に渡す', async () => {
    await explains('テスト環境につなぐ target が 2 つある project のテストです。`--tag @aws` を指定した場合に、`@aws` の Scenario だけを渡し、`@github` の Scenario を渡さないことを確認します。')
    const repository = givenStepSync('ci に、@github の Scenario と @aws の Scenario がある', () => {
      const created = repositoryWith({})
      created.write('tools/ci/features/a.feature', '@system-integration\nFeature: a\n\n  @github\n  Scenario: GitHub の場面\n    Given g\n\n  @aws\n  Scenario: AWS の場面\n    Given g\n')
      return created
    })
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const code = whenStepSync('--tag @aws で実行する', () => testFeatures(['--project', 'ci', '--tag', '@aws'], repository.root, runner.run))
    thenStepSync('@aws の Scenario だけを渡す', () => {
      expect(code).toBe(0)
      expect(runner.runs.map(run => run.paths)).toEqual([['tools/ci/features/a.feature:9']])
    })
  })

  it('--tag を指定しないと、cucumber-js を起動せず、指定できるタグを示すエラーを投げる', async () => {
    await explains('テスト環境につなぐ target が 2 つある project のテストです。`--tag` を省略した場合に、2 つのテスト環境の Scenario を同時に実行せず、指定できるタグを含むエラーを投げることを確認します。')
    const repository = givenStepSync('ci の Scenario の無いリポがある', () => repositoryWith({}))
    const runner = givenStepSync('cucumber-js の代わりがある', () => fakeRunner())
    const thrown = whenStepSync('--tag を付けずに実行する', () => thrownMessage(() => testFeatures(['--project', 'ci'], repository.root, runner.run)))
    thenStepSync('指定できるタグを示すエラーを投げ、起動しない', () => {
      expect(thrown).toContain('ci では、--tag に @github か @aws を指定します')
      expect(runner.runs).toEqual([])
    })
  })
})

describe('testFeatures --features', () => {
  it('ディレクトリの cucumber.mjs を default の profile で、--eval では eval の profile で実行する', async () => {
    await explains('シナリオの実行のテストです。`--features` を指定した場合に、そのディレクトリの `cucumber.mjs` を default の profile に渡すことを確認します。paths は profile のすべてを渡し、`--eval` を付けると eval の profile だけに渡します。')
    const cwd = givenStepSync('tools/scenario-runs にいる', () => path.resolve(import.meta.dirname, '..'))
    const runner = givenStepSync('default が 2 を返す cucumber-js の代わりがある', () => fakeRunner([2, 0]))
    const codes = whenStepSync('--eval の有り無しで実行する', () => [
      testFeatures(['--features', 'features'], cwd, runner.run),
      testFeatures(['--features', 'features', '--eval'], cwd, runner.run),
    ])
    thenStepSync('profile ごとに渡し、0 でない終了コードを返す', () => {
      const config = path.join(cwd, 'features/cucumber.mjs')
      expect(codes).toEqual([2, 0])
      expect(runner.runs).toEqual([
        { config, profile: 'default', tags: '@system or @system-integration', paths: [], cwd },
        { config, profile: 'eval', tags: '@system or @system-integration', paths: [], cwd },
      ])
    })
  })
})

describe('testFeatures の失敗', () => {
  it.each([
    { case: '--features と --project のどちらも無い', arguments_: [], message: '--features か --project を指定してください。' },
    { case: '--features に --project', arguments_: ['--features', 'x', '--project', 'pecot-tools'], message: '--features には --eval だけを付けられます。' },
    { case: '--features に Scenario', arguments_: ['--features', 'x', 'a.feature:4'], message: '--features には --eval だけを付けられます。' },
    { case: '--features に --all', arguments_: ['--features', 'x', '--all'], message: '--features には --eval だけを付けられます。' },
    { case: '--eval の無い --rerun', arguments_: ['--project', 'pecot-tools', '--rerun'], message: '--rerun は --eval と一緒に指定します。' },
    { case: '--eval の無い --all', arguments_: ['--project', 'pecot-tools', '--all'], message: '--all は --eval と一緒に指定します。' },
    { case: '普段の実行に @eval の Scenario', arguments_: ['--project', 'pecot-tools', 'a.feature:8'], message: '@eval の Scenario は test-features-eval で実行します: plugins/pecot-tools/features/a.feature:8' },
    { case: 'eval の実行に assert の Scenario', arguments_: ['--project', 'pecot-tools', '--eval', 'a.feature:4'], message: '@eval の Scenario ではありません。--eval を付けずに実行します' },
    { case: '廃止した --release', arguments_: ['--project', 'pecot-tools', '--release'], message: 'Unknown option' },
    { case: '--all と Scenario', arguments_: ['--project', 'pecot-tools', '--eval', '--all', 'a.feature:8'], message: '--all と <feature>:<line> は一緒に指定できません' },
    { case: 'シナリオを持たない project', arguments_: ['--project', 'pecot'], message: 'シナリオを持つ project ではありません: pecot' },
    { case: '行の無い Scenario', arguments_: ['--project', 'pecot-tools', 'a.feature'], message: 'Scenario は <feature>:<line> で指定してください: a.feature' },
    { case: 'features の外', arguments_: ['--project', 'pecot-tools', '../../../../../README.feature:1'], message: 'pecot-tools の plugins/pecot-tools/features の下の .feature ではありません' },
    { case: 'Scenario の無い行', arguments_: ['--project', 'pecot-tools', 'a.feature:5'], message: 'その行に Scenario がありません: a.feature:5' },
    { case: '@system の無い Scenario', arguments_: ['--project', 'pecot-tools', 'a.feature:12'], message: '@system か @system-integration の Scenario ではありません。ほかの Scenario は pecot-tools:test-features で実行します: a.feature:12' },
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
