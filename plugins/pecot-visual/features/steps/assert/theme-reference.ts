/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { compareStrings } from '../../../cli/src/domain/_shared/compare-strings.js'
import { slideSyncTool } from '../../../cli/src/mcp/tools/slide-sync.js'
import { FIXTURE_THEME_NAME } from '../../../cli/tests/_helpers/theme-repository.js'
import { connectInProcess, inWork, localizeInput } from './in-process-server.js'
import { recordProjectFiles } from './project-files.js'
import { createSoftware, runtimeDoubles } from './required-software.js'
import { assertSucceeded, create, edit, placeRepository, useBuiltServer } from './slidev-project.js'
import { isRecord, structuredOf, useCaller } from './tool-call.js'
import { CALL_TIMEOUT_MS, createProjectDirectory } from './visual.js'

const PROJECT = '/work/talk'
const USER_LAYOUT = '<template><slot /></template>\n'

const generatedConfigs = new WeakMap<AssertWorld, string>()

function projectFile(world: AssertWorld, ...names: readonly string[]): string {
  return path.join(inWork(world, PROJECT), ...names)
}

/**
テーマを参照する Slidev のプロジェクトを slide_create で作成し、slide_sync に接続する。実行時依存はテストダブルを使用する
*/
async function placeProject(world: AssertWorld): Promise<void> {
  await createProjectDirectory(world, { name: 'talk', themeName: 'theme' })
  const tool = slideSyncTool(undefined, () => runtimeDoubles(createSoftware()))
  useCaller(world, async (name, input) => {
    recordProjectFiles(world)
    const client = await connectInProcess(world, [tool])
    return await client.callTool({ name, arguments: localizeInput(world, input) }, { timeout: CALL_TIMEOUT_MS })
  })
}

function detailOf(world: AssertWorld): string {
  return String(structuredOf(world)['detail'])
}

// ---- 事前条件 ----

Given(/^`\/work\/talk` に、利用者の作成したページとレイアウトがある$/, function (this: AssertWorld) {
  writeFileSync(projectFile(this, 'pages', 'sales.md'), '---\nlayout: plain\nheading: 売上の内訳\n---\n')
  mkdirSync(projectFile(this, 'layouts'))
  writeFileSync(projectFile(this, 'layouts', 'sales-summary.vue'), USER_LAYOUT)
})

Given(/^(?:その後に、|利用者が )`\/work\/talk\/package\.json` のテーマのタグを `(v[^`]+)` に変更し(?:ている|た)$/, function (this: AssertWorld, tag: string) {
  edit(projectFile(this, 'package.json'), text => text.replace('#v1.0.0', () => `#${tag}`))
})

Given(/^Slidev のプロジェクト `\/work\/talk` に `node_modules` が無い$/, async function (this: AssertWorld) {
  await placeProject(this)
  rmSync(projectFile(this, 'node_modules'), { recursive: true })
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `vite\.config\.ts` を、利用者が編集している$/, async function (this: AssertWorld) {
  await placeProject(this)
  const file = projectFile(this, 'vite.config.ts')
  generatedConfigs.set(this, readFileSync(file, 'utf8'))
  edit(file, text => `${text}\n// 利用者の設定\n`)
})

Given(/^Slidev のプロジェクト `\/work\/talk` のページ `pages\/sales\.md` に、レイアウトに無いプロパティ `not_a_prop` がある$/, async function (this: AssertWorld) {
  await placeProject(this)
  writeFileSync(projectFile(this, 'pages', 'sales.md'), '---\nlayout: plain\nheading: 売上の内訳\nnot_a_prop: x\n---\n')
})

Given(/^`\/work\/old` の `layouts\/` に、利用者の作成したレイアウトがある$/, function (this: AssertWorld) {
  mkdirSync(inWork(this, '/work/old/layouts'))
  writeFileSync(inWork(this, '/work/old/layouts/sales-summary.vue'), USER_LAYOUT)
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `package\.json` で、テーマのバージョンを `([^`]+)` と指定している$/, async function (this: AssertWorld, version: string) {
  await placeProject(this)
  edit(projectFile(this, 'package.json'), text => text.replace(/"file:[^"]+"/, () => JSON.stringify(version)))
})

Given(/^利用者は npm で、`\/work\/talk\/node_modules` にテーマをインストールしている$/, function (this: AssertWorld) {
  rmSync(projectFile(this, 'node_modules'), { recursive: true })
  cpSync(inWork(this, '/work/theme'), projectFile(this, 'node_modules', FIXTURE_THEME_NAME), { recursive: true })
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `package\.json` に、JSON の構文の誤りがある$/, async function (this: AssertWorld) {
  await placeProject(this)
  edit(projectFile(this, 'package.json'), text => text.trimStart().slice(1))
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `slides\.md` にテーマの名前を指定していて、`package\.json` は存在しない$/, async function (this: AssertWorld) {
  await placeProject(this)
  rmSync(projectFile(this, 'package.json'))
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `package\.json` で、テーマのリポジトリに無いタグ `(v[^`]+)` を指定している$/, async function (this: AssertWorld, tag: string) {
  placeRepository(this, ['v1.0.0'])
  useBuiltServer(this)
  await create(this, PROJECT, 'git+<リポジトリの URL>#v1.0.0')
  edit(projectFile(this, 'package.json'), text => text.replace('#v1.0.0', () => `#${tag}`))
})

// ---- 成功の結果 ----

Then('結果はエラーにならず、`theme` に、`package.json` に指定したテーマの名前とバージョンが記載される', function (this: AssertWorld) {
  const { theme } = assertSucceeded(this)
  const manifest: unknown = JSON.parse(readFileSync(projectFile(this, 'package.json'), 'utf8'))
  assert.deepEqual(isRecord(theme) && isRecord(manifest) ? { [String(theme['name'])]: theme['spec'] } : theme, isRecord(manifest) ? manifest['dependencies'] : undefined)
})

Then(/^`\/work\/talk\/node_modules` から、そのテーマを読み取れる$/, function (this: AssertWorld) {
  assert.equal(realpathSync(projectFile(this, 'node_modules', FIXTURE_THEME_NAME, 'package.json')), realpathSync(inWork(this, '/work/theme/package.json')))
})

Then(/^結果はエラーにならず、`\/work\/talk\/vite\.config\.ts` は、`slide_create` が作成する内容と同じになる$/, function (this: AssertWorld) {
  assertSucceeded(this)
  assert.equal(readFileSync(projectFile(this, 'vite.config.ts'), 'utf8'), generatedConfigs.get(this))
})

Then(/^警告に、`vite\.config\.ts` を更新したことと、追加の設定を `setup\/vite-plugins\.ts` に記述することが記載される$/, function (this: AssertWorld) {
  assert.match(JSON.stringify(structuredOf(this)['warnings']), /rewrote vite\.config\.ts [^"]*\(fix: put extra Vite settings in setup\/vite-plugins\.ts\)/)
})

Then('結果の `layouts` に、テーマの選択できるすべてのレイアウトが記載される', function (this: AssertWorld) {
  const references = inWork(this, '/work/theme/references')
  const selectable = readdirSync(references)
    .filter(file => !file.startsWith('_') && !readFileSync(path.join(references, file), 'utf8').includes('status: \'hidden\''))
    .map(file => path.basename(file, '.yaml'))
  const { layouts } = structuredOf(this)
  const names = (Array.isArray(layouts) ? layouts : []).filter(layout => isRecord(layout)).map(layout => String(layout['layout']))
  assert.deepEqual(names.toSorted(compareStrings), selectable.toSorted(compareStrings))
})

// ---- 対処の方法 ----

Then('結果の `detail` に、`package.json` の `dependencies` と `slides.md` の `theme` にテーマを指定してから、`slide_sync` を呼び出すことが記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /dependencies of package\.json.*theme in slides\.md.*call slide_sync/)
})

Then('結果の `detail` に、`git+https` の URL か `file:` のパスでテーマを指定することが記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /\(fix: write git\+https:\/\/<host>\/<owner>\/<repo>\.git#<tag> or file:<path>/)
})

Then('結果の `detail` に、`package.json` の誤りの内容と、`package.json` の修正が記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /JSON: .*(?:Unexpected|Expected).*\(fix: correct the JSON of .*package\.json/s)
})

Then('結果の `detail` に、`package.json` を作成し、`dependencies` にテーマを指定することが記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /\(fix: create .*package\.json with the theme in dependencies/)
  assert.equal(existsSync(projectFile(this, 'package.json')), false)
})

Then('結果の `detail` に、タグの名前の確認が記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /\(fix: check the tag name/)
})
