/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..')
const PROFILES = path.join(REPO_ROOT, 'libs/repo/scenario-runs/src/cucumber/profiles.mjs')

// 試しの実行のディレクトリと、コマンドの結果。scenario-runs のコマンドを実行する、ほかの project の step 定義も使用する
export interface FeatureRun {
  readonly runDirectory: string
  readonly fixture: string
  readonly results: string
  readonly report: string
  readonly fakeBin: string
  readonly fakeLog: string
  output: string
  exitCode: number
}

export function createFeatureRun(runDirectory: string): FeatureRun {
  return {
    runDirectory,
    fixture: path.join(runDirectory, 'features'),
    results: path.join(runDirectory, 'allure-results'),
    report: path.join(runDirectory, 'report'),
    fakeBin: path.join(runDirectory, 'bin'),
    fakeLog: path.join(runDirectory, 'fake-claude'),
    output: '',
    exitCode: 0,
  }
}

const runs = new WeakMap<object, FeatureRun>()

/**
World ごとに 1 つの FeatureRun を返す。実行のディレクトリは、World の一時ディレクトリの下に作成する
*/
export function featureRun(world: { readonly directory: string }): FeatureRun {
  const found = runs.get(world)
  if (found !== undefined) return found
  const created = createFeatureRun(path.join(world.directory, 'feature-run'))
  runs.set(world, created)
  return created
}

/**
Scenario を並べた sample.feature と、featureProfiles の cucumber.mjs を fixture に書く。shouldWriteResults なら Allure の結果を results に書かせる
*/
export function writeFixture(run: FeatureRun, scenarios: readonly string[], shouldWriteResults = false): void {
  mkdirSync(run.fixture, { recursive: true })
  writeFileSync(path.join(run.fixture, 'sample.feature'), `Feature: 試しの実行\n\n${scenarios.join('\n')}`)
  const options = shouldWriteResults ? `{ directory: import.meta.dirname, resultsDir: ${JSON.stringify(run.results)} }` : '{ directory: import.meta.dirname }'
  writeFileSync(path.join(run.fixture, 'cucumber.mjs'), [
    `import { featureProfiles } from ${JSON.stringify(PROFILES)}`,
    '',
    'export default function () {',
    `  return featureProfiles(${options})`,
    '}',
    '',
  ].join('\n'))
}

/**
command を bash で実行し、出力と終了コードを返す。試しの実行のディレクトリは FIXTURE などの環境変数で、リポジトリのルートは REPOSITORY_ROOT で指定する。パスは command に記載せず、"$REPOSITORY_ROOT" のように環境変数で参照する
*/
export function runCommand(run: FeatureRun, command: string, cwd = REPO_ROOT, environment: Readonly<Record<string, string>> = {}): { readonly output: string, readonly exitCode: number, readonly stdout: string, readonly stderr: string } {
  const done = spawnSync('bash', ['-c', command], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      REPOSITORY_ROOT: REPO_ROOT,
      FIXTURE: run.fixture,
      RESULTS: run.results,
      REPORT: run.report,
      FAKE_CLAUDE_LOG: run.fakeLog,
      // nx は色を付けさせるが、Then は出力の文字を比べる
      FORCE_COLOR: '0',
      PATH: `${run.fakeBin}${path.delimiter}${process.env['PATH'] ?? ''}`,
      ...environment,
    },
  })
  return { output: `${done.stdout}${done.stderr}`, exitCode: done.status ?? 1, stdout: done.stdout, stderr: done.stderr }
}
