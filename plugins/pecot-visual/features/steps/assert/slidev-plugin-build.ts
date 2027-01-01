// Slidev 用の ESLint plugin のビルドと lint を、リポジトリと同じ配置の写しで実行する Scenario の step
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と step の状態は書き換える */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはリポジトリの固定のパスと、Scenario の一時のディレクトリの中 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from './tool-call.js'

const REPOSITORY = path.resolve(import.meta.dirname, '../../../../..')
const TEXT_RULES = 'libs/text-rules'
const VENDOR = 'plugins/pecot-visual/vendor'
const ASSETS = 'plugins/pecot-visual/assets/slidev'
const PLUGIN_SCHEMA = path.join(ASSETS, 'scripts/eslint/validate-references/lib/schema.json')
const PLUGIN_DISTRIBUTION = path.join(ASSETS, 'scripts/eslint/validate-references/dist')
const TEXT_RULES_STAMP = path.join(TEXT_RULES, 'dist/source-hash')
const ESLINT_RESULT = 'ESLint の違反は 0 件です'
const DESIGN_LINT_RESULT = 'DESIGN.md の違反は 0 件です'

interface State {
  readonly root: string
  status: number | undefined
  output: string
}

const states = new WeakMap<AssertWorld, State>()

function stateOf(world: AssertWorld): State {
  const state = states.get(world)
  assert.ok(state !== undefined, 'Given でリポジトリの写しを作成していません')
  return state
}

function write(root: string, file: string, content: string, mode = 0o644): void {
  const target = path.join(root, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, content, { mode })
}

function createRepository(root: string): void {
  cpSync(path.join(REPOSITORY, TEXT_RULES), path.join(root, TEXT_RULES), {
    recursive: true,
    filter: source => !['node_modules', 'dist', 'test-results'].includes(path.basename(source)),
  })
  for (const file of [path.join(ASSETS, 'package.json'), path.join(ASSETS, 'scripts/build.mjs'), PLUGIN_SCHEMA]) {
    cpSync(path.join(REPOSITORY, file), path.join(root, file))
  }
  // cpSync は相対リンクを元の場所への絶対パスに変えるので、写しの中を指すリンクを作成する
  mkdirSync(path.join(root, VENDOR), { recursive: true })
  symlinkSync('../../../libs/text-rules', path.join(root, VENDOR, 'text-rules'))

  write(root, path.join(TEXT_RULES, 'bin/tsc.mjs'), 'import { mkdirSync } from \'node:fs\'\nmkdirSync(\'dist\')\n')
  // ビルドの設定で起動されたときだけ、コンパイルの結果を作成する
  write(root, path.join(ASSETS, 'scripts/tsc.mjs'), [
    'import { mkdirSync, writeFileSync } from \'node:fs\'',
    'if (process.argv.slice(2).join(\' \') !== \'-b tsconfig.build.json\') process.exit(1)',
    'mkdirSync(\'scripts/eslint/validate-references/dist\', { recursive: true })',
    'writeFileSync(\'scripts/eslint/validate-references/dist/index.js\', \'\')',
    '',
  ].join('\n'))
  write(root, path.join(ASSETS, 'scripts/design-lint/lint-design.mjs'), `console.log('${DESIGN_LINT_RESULT}')\n`)
  // text-rules のビルドより先に起動されたら失敗する
  write(root, path.join(ASSETS, 'node_modules/.bin/eslint'), `#!/bin/sh\ntest -f ../../vendor/text-rules/dist/source-hash || exit 1\necho '${ESLINT_RESULT}'\n`, 0o755)
}

function scriptOf(directory: string, name: string): string {
  const manifest: unknown = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'))
  const scripts = isRecord(manifest) && isRecord(manifest['scripts']) ? new Map(Object.entries(manifest['scripts'])) : new Map<string, unknown>()
  const command = scripts.get(name)
  if (typeof command !== 'string') throw new TypeError(`package.json に ${name} の script がありません`)
  return command
}

function runScripts(state: State, ...names: readonly string[]): void {
  const directory = path.join(state.root, ASSETS)
  const environment = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'PECOTV_SKIP_LIB_BUILD')),
    PATH: [path.join(directory, 'node_modules/.bin'), path.dirname(process.execPath), process.env['PATH']].join(path.delimiter),
  }
  for (const name of names) {
    const child = spawnSync('sh', ['-c', scriptOf(directory, name)], { cwd: directory, encoding: 'utf8', env: environment })
    state.status = child.status ?? undefined
    state.output += `${child.stdout}${child.stderr}`
    if (child.status !== 0) return
  }
}

Given('開発者のリポジトリに、text-rules のビルドの結果が無い', function (this: AssertWorld) {
  const prefix = path.join(tmpdir(), 'pecotv-plugin-build-')
  const root = realpathSync(mkdtempSync(prefix))
  states.set(this, { root, status: undefined, output: '' })
  createRepository(root)
})

When('開発者が、Slidev 用の ESLint plugin をビルドする', function (this: AssertWorld) {
  runScripts(stateOf(this), 'build')
})

When('開発者が、Slidev 用の ESLint plugin の lint を実行する', function (this: AssertWorld) {
  runScripts(stateOf(this), 'prelint', 'lint')
})

Then('text-rules のビルドの結果が作成される', function (this: AssertWorld) {
  const state = stateOf(this)
  assert.ok(existsSync(path.join(state.root, TEXT_RULES_STAMP)), state.output)
})

Then('ESLint plugin のビルドの結果が作成される', function (this: AssertWorld) {
  const state = stateOf(this)
  const missing = ['index.js', 'lib/schema.json'].filter(file => !existsSync(path.join(state.root, PLUGIN_DISTRIBUTION, file)))
  assert.deepEqual(missing, [], state.output)
})

Then('ビルドが正常に終了する', function (this: AssertWorld) {
  const state = stateOf(this)
  assert.equal(state.status, 0, state.output)
})

Then('lint の結果が表示される', function (this: AssertWorld) {
  const { output } = stateOf(this)
  assert.deepEqual([ESLINT_RESULT, DESIGN_LINT_RESULT].filter(line => !output.includes(line)), [], output)
})

After(function (this: AssertWorld) {
  const state = states.get(this)
  if (state !== undefined) rmSync(state.root, { recursive: true, force: true })
})
