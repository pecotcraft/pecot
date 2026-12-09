/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { setDefaultTimeout, setWorldConstructor, When, World } from '@cucumber/cucumber'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..')
const PROFILES = path.join(REPO_ROOT, 'libs/scenario-runs/src/cucumber/profiles.mjs')

// 中で cucumber-js と allure generate を起動するので、既定の 5 秒では足りない
setDefaultTimeout(10 * 60 * 1000)

export class FeatureRunWorld extends World {
  readonly runDirectory = path.join(homedir(), '.cache', 'pecot', 'scenario-runs', `features-${randomBytes(4).toString('hex')}`)
  readonly fixture = path.join(this.runDirectory, 'features')
  readonly results = path.join(this.runDirectory, 'allure-results')
  readonly report = path.join(this.runDirectory, 'report')
  readonly fakeBin = path.join(this.runDirectory, 'bin')
  readonly fakeLog = path.join(this.runDirectory, 'fake-claude')
  output = ''
  exitCode = 0
}

setWorldConstructor(FeatureRunWorld)

/**
Scenario を並べた sample.feature と、featureProfiles の cucumber.mjs を fixture に書く。shouldWriteResults なら Allure の結果を results に書かせる
*/
export function writeFixture(world: FeatureRunWorld, scenarios: readonly string[], shouldWriteResults = false): void {
  mkdirSync(world.fixture, { recursive: true })
  writeFileSync(path.join(world.fixture, 'sample.feature'), `Feature: 試しの実行\n\n${scenarios.join('\n')}`)
  const options = shouldWriteResults ? `{ directory: import.meta.dirname, resultsDir: ${JSON.stringify(world.results)} }` : '{ directory: import.meta.dirname }'
  writeFileSync(path.join(world.fixture, 'cucumber.mjs'), [
    `import { featureProfiles } from ${JSON.stringify(PROFILES)}`,
    '',
    'export default function () {',
    `  return featureProfiles(${options})`,
    '}',
    '',
  ].join('\n'))
}

When('開発者が次のコマンドを実行する', function (this: FeatureRunWorld, command: string) {
  const run = spawnSync('bash', ['-c', command], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      FIXTURE: this.fixture,
      RESULTS: this.results,
      REPORT: this.report,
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
