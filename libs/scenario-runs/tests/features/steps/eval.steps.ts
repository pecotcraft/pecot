/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { Given, setDefaultTimeout, setWorldConstructor, Then, When, World } from '@cucumber/cucumber'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..')
const PROFILES = path.join(REPO_ROOT, 'libs/scenario-runs/src/cucumber/profiles.mjs')
const REQUEST = '試しの依頼です'
const OUTCOMES: readonly string[] = ['答えが依頼の文に触れる', '答えが日本語で書かれている']

// 中で cucumber-js を起動するので、既定の 5 秒では足りない
setDefaultTimeout(10 * 60 * 1000)

class FeatureRunWorld extends World {
  readonly runDirectory = path.join(homedir(), '.cache', 'pecot', 'scenario-runs', `features-${randomBytes(4).toString('hex')}`)
  readonly fixture = path.join(this.runDirectory, 'features')
  readonly fakeBin = path.join(this.runDirectory, 'bin')
  readonly fakeLog = path.join(this.runDirectory, 'fake-claude')
  output = ''
  exitCode = 0
}

setWorldConstructor(FeatureRunWorld)

const EVAL_SCENARIO = [
  '  @e2e @eval',
  '  Scenario: 試しの依頼に答える',
  '    Given 利用者がクラウドのスレッドで pecot-coordinator を読み込んでいる',
  '    And 流す先に手元のディレクトリを使う',
  '    When 利用者が次の依頼を送る',
  '      """',
  `      ${REQUEST}`,
  '      """',
  ...OUTCOMES.map((text, index) => `    ${index === 0 ? 'Then' : 'And'} ${text}`),
  '',
].join('\n')

const ASSERT_SCENARIO = `  @e2e
  Scenario: 試しのコマンドを実行する
    Given 流す先に手元のディレクトリを使う
    When 利用者が次のコマンドを実行する
      """
      echo ok
      """
`

function writeFixture(world: FeatureRunWorld, scenarios: readonly string[]): void {
  mkdirSync(world.fixture, { recursive: true })
  writeFileSync(path.join(world.fixture, 'sample.feature'), `Feature: 試しの実行\n\n${scenarios.join('\n')}`)
  writeFileSync(path.join(world.fixture, 'cucumber.mjs'), [
    `import { featureProfiles } from ${JSON.stringify(PROFILES)}`,
    '',
    'export default function () {',
    '  return featureProfiles({ directory: import.meta.dirname })',
    '}',
    '',
  ].join('\n'))
}

// claude plugin eval の代わり。受け取った引数と eval のディレクトリを残し、すべてのケースの score を 0.5 にした --json を書く
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const args = process.argv.slice(2)
const log = process.env.FAKE_CLAUDE_LOG
fs.mkdirSync(log, { recursive: true })
fs.writeFileSync(path.join(log, 'argv.json'), JSON.stringify(args))
if (args[0] !== 'plugin' || args[1] !== 'eval') process.exit(2)
const option = name => args[args.indexOf(name) + 1]
const evalDirectory = path.join(args[2], option('--eval-dir'))
fs.cpSync(evalDirectory, path.join(log, 'eval-dir'), { recursive: true })
const names = fs.readdirSync(evalDirectory).filter(name => name !== 'mocks' && fs.statSync(path.join(evalDirectory, name)).isDirectory())
const run = { error: null, graders: [{ name: 'g', passed: true, scored: true }], skippedPaidGraders: false }
const cases = names.map(name => ({
  name,
  aggregates: { score: 0.5, passRate: 0, scoreWithout: 0.5, passRateWithout: 0, delta: 0 },
  arms: { with: [run, run, run], without: [run, run, run] },
}))
fs.writeFileSync(option('--json'), JSON.stringify({ schemaVersion: 1, startedAt: new Date().toISOString(), partial: false, suite: { threshold: Number(option('--threshold')) }, cases }))
process.exit(0.5 < Number(option('--threshold')) ? 1 : 0)
`

Given('@eval のタグを付けた Scenario が 1 つあり、When の doc string と 2 つの Then を持つ', function (this: FeatureRunWorld) {
  writeFixture(this, [EVAL_SCENARIO])
})

Given('@eval の Scenario と、@eval の無い @e2e の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  writeFixture(this, [EVAL_SCENARIO, ASSERT_SCENARIO])
})

Given('claude plugin eval の代わりに、score 0.5 を返す偽のコマンドを置く', function (this: FeatureRunWorld) {
  mkdirSync(this.fakeBin, { recursive: true })
  const fake = path.join(this.fakeBin, 'claude')
  writeFileSync(fake, FAKE_CLAUDE)
  chmodSync(fake, 0o755)
})

When('開発者が次のコマンドを実行する', function (this: FeatureRunWorld, command: string) {
  const run = spawnSync('bash', ['-c', command], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      FIXTURE: this.fixture,
      FAKE_CLAUDE_LOG: this.fakeLog,
      // nx は色を付けさせるが、Then は出力の文字を比べる
      FORCE_COLOR: '0',
      PATH: `${this.fakeBin}${path.delimiter}${process.env['PATH'] ?? ''}`,
    },
  })
  this.output = `${run.stdout}${run.stderr}`
  this.exitCode = run.status ?? 1
  this.attach(this.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

function caseDirectory(world: FeatureRunWorld): string {
  const evalDirectory = path.join(world.fakeLog, 'eval-dir')
  if (!existsSync(evalDirectory)) throw new Error(`偽の claude plugin eval が呼ばれていません。出力:\n${world.output}`)
  const names = readdirSync(evalDirectory, { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name !== 'mocks')
  if (names.length !== 1 || names[0] === undefined) throw new Error(`eval のケースが 1 つではありません: ${names.map(entry => entry.name).join(', ')}`)
  return path.join(evalDirectory, names[0].name)
}

Then('偽のコマンドが、doc string を依頼の文として、2 つの Then を採点の基準として受け取る', function (this: FeatureRunWorld) {
  const directory = caseDirectory(this)
  const prompt = readFileSync(path.join(directory, 'prompt.md'), 'utf8')
  if (!prompt.includes(REQUEST)) throw new Error(`prompt.md に依頼の文がありません:\n${prompt}`)
  const graders = readdirSync(path.join(directory, 'graders')).map(name => readFileSync(path.join(directory, 'graders', name), 'utf8'))
  if (graders.length !== OUTCOMES.length) throw new Error(`grader の数が ${String(OUTCOMES.length)} ではありません: ${String(graders.length)}`)
  for (const outcome of OUTCOMES) {
    if (graders.every(grader => !grader.includes(outcome))) throw new Error(`Then の文を基準にした grader がありません: ${outcome}`)
  }
  const argv: unknown = JSON.parse(readFileSync(path.join(this.fakeLog, 'argv.json'), 'utf8'))
  const text = Array.isArray(argv) ? argv.join(' ') : ''
  if (!text.includes('--runs 3') || !text.includes('--threshold 0.66')) throw new Error(`--runs 3 と --threshold 0.66 で呼ばれていません: ${text}`)
})

Then('その Scenario が、閾値 0.66 を下回って失敗する', function (this: FeatureRunWorld) {
  if (this.exitCode === 0) throw new Error(`コマンドが成功しました。出力:\n${this.output}`)
  if (!this.output.includes('1 scenario (1 failed)')) throw new Error(`Scenario が 1 つ失敗した出力ではありません:\n${this.output}`)
  if (!this.output.includes('0.5') || !this.output.includes('0.66')) throw new Error(`score 0.5 と閾値 0.66 が出力にありません:\n${this.output}`)
})

Then('@eval の無い Scenario だけが実行され、偽の claude plugin eval は呼ばれない', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${this.output}`)
  if (!this.output.includes('1 scenario (1 passed)')) throw new Error(`@eval の無い Scenario 1 つだけがパスした出力ではありません:\n${this.output}`)
  if (existsSync(path.join(this.fakeLog, 'argv.json'))) throw new Error('偽の claude plugin eval が呼ばれました')
})
