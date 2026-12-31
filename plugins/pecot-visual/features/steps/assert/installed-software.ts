/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、このプラグインの配布物 */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
// 利用者の環境にインストールされていない実行時依存とブラウザ
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { CLI_ROOT } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { FIXTURE_THEME_NAME } from '../../../cli/tests/_helpers/theme-repository.js'
import { inWork } from './in-process-server.js'
import { downloadsOf } from './required-software.js'
import { useBuiltServer } from './slidev-project.js'
import { callsOf, isSystem, removeChromium } from './system-doubles.js'
import { invokeTool, isRecord, resultOf, structuredOf } from './tool-call.js'
import { createProjectDirectory, serverSetupOf, setupServer } from './visual.js'

const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
const REPO_ROOT = path.resolve(PLUGIN_ROOT, '../..')
const PACKAGED = [
  'cli/dist',
  'assets/drawio-icons',
  'assets/drawio-shapes',
  'assets/slidev/runtime',
  'assets/slidev/package.json',
  'assets/slidev/deck-lint.config.js',
  'assets/slidev/deck-lint.env.config.js',
  ...['_shared', 'slidev-pages-lint', 'text-constraints', 'validate-references'].map(name => `assets/slidev/scripts/eslint/${name}`),
  'skills',
]
// minimal.drawio の図のラベル
const DIAGRAM_LABEL = 'Hello'
const WITHOUT_CHANNELS = path.resolve(import.meta.dirname, '../doubles/without-channels.mjs')

function dependenciesOf(manifestPath: string): readonly string[] {
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'))
  return isRecord(manifest) && isRecord(manifest['dependencies']) ? Object.keys(manifest['dependencies']) : []
}

// 依存を宣言しているパッケージの node_modules から、実体のディレクトリを探す
function locate(name: string): string {
  const owners = [CLI_ROOT, PLUGIN_ROOT, path.join(PLUGIN_ROOT, 'assets/slidev'), ...PACKAGED.filter(file => file.includes('/eslint/')).map(file => path.join(PLUGIN_ROOT, file)), path.join(REPO_ROOT, 'libs/text-rules'), REPO_ROOT]
  const found = owners.map(owner => path.join(owner, 'node_modules', name)).find(directory => existsSync(directory))
  if (found === undefined) throw new Error(`npm パッケージの依存がインストールされていません: ${name}`)
  return realpathSync(found)
}

/**
npm パッケージと同じ配置にした MCP サーバ。起動に必要な依存だけがあり、実行時依存は無い
*/
function placePackage(world: AssertWorld): string {
  const root = path.join(world.runDirectory, 'package')
  for (const file of PACKAGED) {
    cpSync(path.join(PLUGIN_ROOT, file), path.join(root, file), { recursive: true, filter: source => !['node_modules', 'tests'].includes(path.basename(source)) })
  }
  cpSync(path.join(REPO_ROOT, 'libs/text-rules/dist'), path.join(root, 'vendor/text-rules/dist'), { recursive: true })
  const run = (script: string, ...scriptArguments: readonly string[]): void => {
    execFileSync(process.execPath, [path.join(CLI_ROOT, 'bin', script), ...scriptArguments], { stdio: 'pipe' })
  }
  run('catalog.mjs', path.join(root, 'assets/slidev/runtime/package.json'), path.join(REPO_ROOT, 'pnpm-workspace.yaml'))
  run('finalize-dist.mjs', root, '0.0.0', PLUGIN_ROOT, REPO_ROOT)
  const dependencies = dependenciesOf(path.join(root, 'package.json'))
  for (const name of dependencies) {
    const link = path.join(root, 'node_modules', name)
    mkdirSync(path.dirname(link), { recursive: true })
    symlinkSync(locate(name), link)
  }
  return path.join(root, 'cli/dist/main.js')
}

function runtimeOf(world: AssertWorld): string {
  return path.join(world.runDirectory, 'plugin-data', 'mcp-dist')
}

function assertRuntimeInstalled(world: AssertWorld): void {
  const manifest = path.join(runtimeOf(world), 'node_modules/@slidev/cli/package.json')
  assert.ok(existsSync(manifest), JSON.stringify(resultOf(world)))
}

Given('利用者の環境に、実行時依存がインストールされていない', function (this: AssertWorld) {
  setupServer(this, { entry: placePackage(this) })
  assert.equal(existsSync(runtimeOf(this)), false)
})

Given('利用者の環境に、Chrome・Edge・Playwright の Chromium がインストールされていない', function (this: AssertWorld) {
  if (isSystem(this)) {
    removeChromium(this)
    return
  }
  const browsers = path.join(this.runDirectory, 'browsers')
  mkdirSync(browsers, { recursive: true })
  setupServer(this, { environment: { PLAYWRIGHT_BROWSERS_PATH: browsers, NODE_OPTIONS: `--import=${WITHOUT_CHANNELS}` } })
})

Given('Slidev のプロジェクトが、ローカルのテーマを参照している', async function (this: AssertWorld) {
  await createProjectDirectory(this, { name: 'talk', themeName: 'theme' })
  useBuiltServer(this)
})

Then('実行時依存がプラグインのデータのディレクトリにインストールされる', function (this: AssertWorld) {
  assertRuntimeInstalled(this)
  assert.equal(callsOf(this, 'npm/calls.log').length, 1)
})

Then('実行時依存が npm のレジストリからインストールされる', function (this: AssertWorld) {
  assertRuntimeInstalled(this)
})

Then('Playwright の Chromium がダウンロードされる', function (this: AssertWorld) {
  const doubled = downloadsOf(this)
  if (doubled !== undefined) {
    assert.deepEqual(doubled, ['chromium'])
    return
  }
  if (isSystem(this)) {
    assert.deepEqual(callsOf(this, 'chromium/cli-calls.log').filter(call => call.startsWith('install')), ['install chromium --only-shell'])
    return
  }
  const browsers = serverSetupOf(this)?.environment?.['PLAYWRIGHT_BROWSERS_PATH'] ?? ''
  assert.ok(readdirSync(browsers).some(name => name.startsWith('chromium_headless_shell-')), JSON.stringify(resultOf(this)))
})

When('エージェントが、Slidev のプロジェクトを同期する', async function (this: AssertWorld) {
  await invokeTool(this, 'slide_sync', { dir: '/work/talk' })
})

Then('同期したテーマの名前が返る', function (this: AssertWorld) {
  const { theme } = structuredOf(this)
  assert.equal(isRecord(theme) ? theme['name'] : undefined, FIXTURE_THEME_NAME)
})

Then('作成された SVG に、図のラベルの文字が描画される', function (this: AssertWorld) {
  const svg = readFileSync(inWork(this, '/work/flow.drawio.svg'), 'utf8')
  const texts = svg.matchAll(/>([^<>]+)</gu).map(match => match[1]).toArray()
  assert.ok(texts.includes(DIAGRAM_LABEL), texts.join('\n'))
})
