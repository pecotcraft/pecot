/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { slideCreateDefaultDependencies } from '../../../cli/src/commands/slidev-project/create.js'
import { compareStrings } from '../../../cli/src/domain/_shared/compare-strings.js'
import { ChildProcessSlidevRunner } from '../../../cli/src/infra/slidev-to-pptx/runner.js'
import { slideCreateTool } from '../../../cli/src/mcp/tools/slide-create.js'
import { createThemeRepository, FIXTURE_THEME_NAME } from '../../../cli/tests/_helpers/theme-repository.js'
import { connectInProcess, inWork, localizeInput } from './in-process-server.js'
import { recordProjectFiles } from './project-files.js'
import { createSoftware, runtimeDoubles } from './required-software.js'
import { isSystem } from './system-doubles.js'
import { callTool, invokeTool, isRecord, resultOf, structuredOf, useCaller } from './tool-call.js'
import { CALL_TIMEOUT_MS, copyTheme, serverSetupOf, withServer } from './visual.js'

const PROJECT = '/work/talk'
const THEME = '/work/theme'
const INITIAL_PAGES = ['cover', 'section', 'end']
const PATCHED_MARK = 'pecot-patched-dependency'
const EDITED_PAGE = '---\nlayout: cover\nheading: 利用者が編集した表紙\n---\n'
const BUILD_TIMEOUT_MS = 300_000
// 接続を受け付けないポート
const UNREACHABLE_URL = 'https://127.0.0.1:1/team/theme.git'
export const DIRECT_CONNECTION = { HTTPS_PROXY: '', https_proxy: '', HTTP_PROXY: '', http_proxy: '' }

const themeUrls = new WeakMap<AssertWorld, string>()

export function setThemeUrl(world: AssertWorld, url: string): void {
  themeUrls.set(world, url)
}

function themeInput(world: AssertWorld, input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  recordProjectFiles(world)
  const localized = localizeInput(world, input)
  const theme = localized['theme']
  return typeof theme === 'string' ? { ...localized, theme: theme.replace('<リポジトリの URL>', () => themeUrls.get(world) ?? '') } : localized
}

// 実物の git と pnpm を使用する、build した MCP サーバ
export function useBuiltServer(world: AssertWorld, environment: Readonly<Record<string, string>> = {}): void {
  const setup = serverSetupOf(world)
  mkdirSync(world.childCwd, { recursive: true })
  useCaller(world, async (name, input) => await withServer(
    world,
    async client => await client.callTool({ name, arguments: themeInput(world, input) }, { timeout: CALL_TIMEOUT_MS * 3 }),
    { ...setup?.environment, ...environment },
    setup?.entry,
  ))
}

// readOnly の中には、root でも、組み立て用のディレクトリを作成できない
function useInProcessServer(world: AssertWorld, readOnly?: string): void {
  mkdirSync(world.childCwd, { recursive: true })
  const tool = slideCreateTool(() => ({
    ...slideCreateDefaultDependencies(),
    themeStoreRoot: () => path.join(world.runDirectory, 'themes'),
    makeStagingDirectory: async (directory) => {
      if (path.dirname(directory) === readOnly) throw Object.assign(new Error(`EACCES: permission denied, mkdir '${directory}'`), { code: 'EACCES' })
      await mkdir(directory, { recursive: true })
    },
  }), () => runtimeDoubles(createSoftware()))
  useCaller(world, async (name, input) => {
    const client = await connectInProcess(world, [tool])
    return await client.callTool({ name, arguments: themeInput(world, input) }, { timeout: CALL_TIMEOUT_MS })
  })
}

export function edit(file: string, change: (text: string) => string): void {
  const before = readFileSync(file, 'utf8')
  const after = change(before)
  assert.notEqual(after, before, `${path.basename(file)} を変更できませんでした`)
  writeFileSync(file, after)
}

function versionMark(tag: string): string {
  return `pecot-theme-version-${tag}`
}

/**
タグごとに表紙の印が異なり、patch を適用した依存を表紙で使用する、テーマの git のリポジトリ
*/
export function placeRepository(world: AssertWorld, tags: readonly string[], beforeCommit?: (source: string) => void): void {
  mkdirSync(world.childCwd, { recursive: true })
  const sourceDirectory = path.join(world.runDirectory, 'theme-src')
  themeUrls.set(world, createThemeRepository({
    sourceDirectory,
    bareDirectory: path.join(world.runDirectory, 'theme.git'),
    tags,
    beforeCommit: (tag, source) => {
      writeFileSync(path.join(source, 'layouts', 'cover.vue'), [
        '<script setup lang="ts">',
        'import { decorate } from \'pecotv-test-theme-dep\'',
        '',
        'defineProps<{ heading: string, subtitle?: string }>()',
        '</script>',
        '',
        '<template>',
        `  <div class="cover ${versionMark(tag)}">`,
        '    <h1>{{ decorate(heading) }}</h1>',
        '    <p>{{ subtitle }}</p>',
        '    <slot />',
        '  </div>',
        '</template>',
        '',
      ].join('\n'))
      mkdirSync(path.join(source, 'patches'), { recursive: true })
      writeFileSync(path.join(source, 'patches', 'pecotv-test-theme-dep+0.0.0.patch'), [
        'diff --git a/node_modules/pecotv-test-theme-dep/index.js b/node_modules/pecotv-test-theme-dep/index.js',
        'index 1111111..2222222 100644',
        '--- a/node_modules/pecotv-test-theme-dep/index.js',
        '+++ b/node_modules/pecotv-test-theme-dep/index.js',
        '@@ -5,3 +5,3 @@ import { computed, ref } from \'vue\'',
        '   const source = ref(text)',
        '-  return computed(() => `[${source.value}]`).value',
        `+  return computed(() => \`\${source.value} ${PATCHED_MARK}\`).value`,
        ' }',
        '',
      ].join('\n'))
      beforeCommit?.(source)
    },
  }))
}

export async function create(world: AssertWorld, projectDirectory: string, theme: string): Promise<void> {
  const result = await callTool(world, 'slide_create', { project_dir: projectDirectory, theme })
  world.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: `${projectDirectory} の slide_create の結果` })
  assert.notEqual(result['isError'], true, JSON.stringify(result['content']))
}

function placeLocalTheme(world: AssertWorld): string {
  useInProcessServer(world)
  return copyTheme(world, 'theme')
}

async function placeProject(world: AssertWorld): Promise<void> {
  placeLocalTheme(world)
  await create(world, PROJECT, `file:${THEME}`)
}

// Slidev のビルドの結果の JavaScript をつないだもの
async function buildSlides(world: AssertWorld, projectDirectory: string): Promise<string> {
  const directory = inWork(world, projectDirectory)
  const result = await new ChildProcessSlidevRunner().build(directory, { timeoutMs: BUILD_TIMEOUT_MS })
  assert.equal(result.exitCode, 0, `${result.stderr}\n${result.stdout}`)
  const assets = path.join(directory, 'dist', 'assets')
  return readdirSync(assets, { recursive: true, encoding: 'utf8' })
    .filter(name => name.endsWith('.js'))
    .map(name => readFileSync(path.join(assets, name), 'utf8'))
    .join('\n')
}

export function assertSucceeded(world: AssertWorld): Readonly<Record<string, unknown>> {
  assert.notEqual(resultOf(world)['isError'], true, JSON.stringify(resultOf(world)['content']))
  return structuredOf(world)
}

function recordsOf(world: AssertWorld, key: string): readonly Readonly<Record<string, unknown>>[] {
  const list: unknown = new Map(Object.entries(structuredOf(world))).get(key)
  return Array.isArray(list) ? list.filter(entry => isRecord(entry)) : []
}

Given(/^テーマのリポジトリにタグ `v1\.0\.0` があり、テーマに `cover`・`section`・`end` のレイアウトの見本がある$/, function (this: AssertWorld) {
  placeRepository(this, ['v1.0.0'])
  useBuiltServer(this)
})

Given(/^(?:`\/work\/theme` |作業ディレクトリ)に、見本のあるテーマがある$/, function (this: AssertWorld) {
  placeLocalTheme(this)
  if (isSystem(this)) useBuiltServer(this)
})

When('エージェントが、作業ディレクトリのテーマを指定して、Slidev のプロジェクトを作成する', async function (this: AssertWorld) {
  await invokeTool(this, 'slide_create', { project_dir: PROJECT, theme: `file:${THEME}` })
})

Given(/^テーマのリポジトリにタグ `v1\.0\.0` と `v1\.0\.1` があり、`(\/work\/[^`]+)` は `v1\.0\.0` のテーマで作成されている$/, async function (this: AssertWorld, directory: string) {
  placeRepository(this, ['v1.0.0', 'v1.0.1'])
  useBuiltServer(this)
  await create(this, directory, 'git+<リポジトリの URL>#v1.0.0')
})

Given(/^`\/work\/first` が `v1\.0\.0` のテーマで作成されていて、その後、テーマのリポジトリに接続できなくなっている$/, async function (this: AssertWorld) {
  placeRepository(this, ['v1.0.0'])
  useBuiltServer(this)
  await create(this, '/work/first', 'git+<リポジトリの URL>#v1.0.0')
  renameSync(path.join(this.runDirectory, 'theme.git'), path.join(this.runDirectory, 'moved.git'))
})

Given(/^`\/work\/theme` のテーマに、提示カテゴリ「文章」と「図」がこの順にある$/, function (this: AssertWorld) {
  const common = readFileSync(path.join(placeLocalTheme(this), 'references', '_common.yaml'), 'utf8')
  assert.deepEqual(common.matchAll(/label: '([^']+)'/g).map(match => match[1]).toArray(), ['文章', '図'])
})

Given('「図」には、推奨のレイアウト `marked`・`panel` と、非推奨のレイアウト `legacy-panel` がある', function (this: AssertWorld) {
  const deprecated = ['marked', 'panel', 'legacy-panel'].map((name) => {
    const reference = readFileSync(inWork(this, `${THEME}/references/${name}.yaml`), 'utf8')
    assert.match(reference, /category: 'figure'/)
    return reference.includes('status: \'deprecated\'')
  })
  assert.deepEqual(deprecated, [false, false, true])
})

Given(/^`\/work\/theme` のテーマで、`cover` の見本に、レイアウトに無いプロパティ `not_a_prop` がある$/, function (this: AssertWorld) {
  edit(path.join(placeLocalTheme(this), 'references', 'cover.yaml'), text => text.replace('heading: 発表タイトル', 'heading: 発表タイトル\n      not_a_prop: x'))
})

Given(/^`\/work\/theme` のテーマの `pecot-theme\.json` に、`pptx\.linkColor` の設定が無い$/, function (this: AssertWorld) {
  edit(path.join(placeLocalTheme(this), 'pecot-theme.json'), text => text.replace(/, "linkColor": "[^"]+"/, ''))
})

Given(/^`\/work\/talk` に、利用者が編集したページのある Slidev のプロジェクトがある$/, async function (this: AssertWorld) {
  await placeProject(this)
  writeFileSync(inWork(this, `${PROJECT}/pages/cover.md`), EDITED_PAGE)
})

Given(/^`\/work\/talk` に、利用者が追加したページ `pages\/old\.md` のある Slidev のプロジェクトがある$/, async function (this: AssertWorld) {
  await placeProject(this)
  writeFileSync(inWork(this, `${PROJECT}/pages/old.md`), EDITED_PAGE)
})

Given('テーマのリポジトリに接続できない', function (this: AssertWorld) {
  themeUrls.set(this, UNREACHABLE_URL)
  useBuiltServer(this, DIRECT_CONNECTION)
})

Given(/^`\/work\/talk` に Slidev のプロジェクトがあり、その中の `\/work\/talk\/theme` にテーマがある$/, async function (this: AssertWorld) {
  await placeProject(this)
  cpSync(inWork(this, THEME), inWork(this, `${PROJECT}/theme`), { recursive: true })
})

Given(/^`\/work\/talk` が存在しない$/, function (this: AssertWorld) {
  useInProcessServer(this)
  assert.equal(existsSync(inWork(this, PROJECT)), false)
})

Given('テーマのリポジトリに、タグ `v9.9.9` が無い', function (this: AssertWorld) {
  placeRepository(this, ['v1.0.0'])
  useBuiltServer(this)
})

Given(/^タグ `v1\.0\.0` のテーマの `package\.json` に、npm のレジストリに無いパッケージへの依存がある$/, function (this: AssertWorld) {
  placeRepository(this, ['v1.0.0'], (source) => {
    edit(path.join(source, 'package.json'), text => text.replace('"dependencies": {', '"dependencies": {\n    "pecot-test-package-that-does-not-exist": "1.0.0",'))
  })
  useBuiltServer(this)
})

Given(/^`\/work\/empty` に `package\.json` が無い$/, function (this: AssertWorld) {
  useInProcessServer(this)
  mkdirSync(inWork(this, '/work/empty'))
})

Given(/^ディレクトリ `\/work\/readonly` に、書き込みの権限が無い$/, function (this: AssertWorld) {
  copyTheme(this, 'theme')
  const directory = inWork(this, '/work/readonly')
  mkdirSync(directory)
  useInProcessServer(this, directory)
})

Then(/^結果はエラーにならず、`projectDir` が `(\/work\/[^`]+)` になる$/, function (this: AssertWorld, directory: string) {
  assert.equal(assertSucceeded(this)['projectDir'], inWork(this, directory))
})

Then(/^結果の `projectDir` が `(\/work\/[^`]+)` になる$/, function (this: AssertWorld, directory: string) {
  assert.equal(structuredOf(this)['projectDir'], inWork(this, directory))
})

function sourcesOf(world: AssertWorld): readonly (string | undefined)[] {
  const slides = readFileSync(inWork(world, `${PROJECT}/slides.md`), 'utf8')
  return slides.matchAll(/^src: (.+)$/gm).map(match => match[1]).toArray()
}

Then(/^`\/work\/talk\/slides\.md` が `cover` と `end` のページをこの順に参照する$/, function (this: AssertWorld) {
  assert.deepEqual(sourcesOf(this), ['./pages/cover.md', './pages/end.md'])
})

Then(/^`\/work\/talk\/slides\.md` は、`cover`・`section`・`end` のページをこの順に参照する$/, function (this: AssertWorld) {
  assert.deepEqual(sourcesOf(this), INITIAL_PAGES.map(name => `./pages/${name}.md`))
})

Then(/^`\/work\/talk` を Slidev でビルドすると、テーマのレイアウトで 3 枚のページが出力される$/, async function (this: AssertWorld) {
  const output = await buildSlides(this, PROJECT)
  assert.deepEqual({
    pages: output.matchAll(/([a-z]+)\.md__slidev_(\d+)/g).map(([, page = '', number = '']) => `${number}: ${page}`).toArray().toSorted(compareStrings),
    missing: [versionMark('v1.0.0'), 'section-title', PATCHED_MARK].filter(mark => !output.includes(mark)),
  }, { pages: INITIAL_PAGES.map((page, index) => `${String(index + 1)}: ${page}`), missing: [] })
})

Then(/^`\/work\/talk` が参照するテーマは、`\/work\/theme` を複製したものではなく、`\/work\/theme` そのものになる$/, function (this: AssertWorld) {
  assert.equal(realpathSync(inWork(this, `${PROJECT}/node_modules/${FIXTURE_THEME_NAME}`)), realpathSync(inWork(this, THEME)))
})

Then(/^(?:結果はエラーにならず、)?`(\/work\/[^`]+)` を Slidev でビルドすると、`(v[^`]+)` のレイアウトで出力される$/, async function (this: AssertWorld, directory: string, tag: string) {
  assertSucceeded(this)
  const output = await buildSlides(this, directory)
  assert.deepEqual(['v1.0.0', 'v1.0.1'].filter(version => output.includes(versionMark(version))), [tag])
})

Then('結果の `categories` は、「文章」、「図」の順になる', function (this: AssertWorld) {
  assertSucceeded(this)
  assert.deepEqual(recordsOf(this, 'categories').map(category => category['label']), ['文章', '図'])
})

Then('結果の `layouts` では、「文章」のレイアウトの後に「図」のレイアウトが並ぶ', function (this: AssertWorld) {
  const categories = recordsOf(this, 'layouts').map(layout => layout['category'])
  assert.deepEqual(categories, [...categories.filter(category => category === 'text'), ...categories.filter(category => category === 'figure')])
  assert.equal(new Set(categories).size, 2)
})

Then('`legacy-panel` は「図」の最後にあり、`deprecated` が `true` になる', function (this: AssertWorld) {
  const figures = recordsOf(this, 'layouts').filter(layout => layout['category'] === 'figure')
  assert.deepEqual(figures.map(layout => [layout['layout'], layout['deprecated']]), [['marked', false], ['panel', false], ['legacy-panel', true]])
})

Then(/^結果(?:はエラーにならず、|の )`lint` の `outcome` が `violations` になる$/, function (this: AssertWorld) {
  const { lint } = assertSucceeded(this)
  assert.equal(isRecord(lint) ? lint['outcome'] : undefined, 'violations', JSON.stringify(lint))
})

Then(/^結果の `lint` に、違反したファイル `([^`]+)` と規則 `([^`]+)` が記載される$/, function (this: AssertWorld, file: string, rule: string) {
  const { lint } = structuredOf(this)
  const violations: readonly unknown[] = isRecord(lint) && Array.isArray(lint['violations']) ? lint['violations'] : []
  assert.ok(violations.some(violation => isRecord(violation) && violation['file'] === file && violation['rule'] === rule), JSON.stringify(lint))
})

Then('結果の `warnings` に、リンクが PPTX に変換されないことと、`pptx.linkColor` の設定の方法が記載される', function (this: AssertWorld) {
  const { warnings } = structuredOf(this)
  assert.match(JSON.stringify(warnings), /links are not converted in the PPTX[^"]*set pptx\.linkColor in pecot-theme\.json/)
})

Then(/^結果はエラーにならず、`\/work\/talk` にはテーマの見本から作成したページだけがある$/, function (this: AssertWorld) {
  assertSucceeded(this)
  assert.deepEqual(readdirSync(inWork(this, `${PROJECT}/pages`)).toSorted(compareStrings), INITIAL_PAGES.map(name => `${name}.md`).toSorted(compareStrings))
})

function assertGuide(world: AssertWorld, pattern: RegExp): void {
  assert.match(String(structuredOf(world)['detail']), pattern)
}

function assertGuideWithoutProject(world: AssertWorld, pattern: RegExp): void {
  assertGuide(world, pattern)
  assert.equal(existsSync(inWork(world, PROJECT)), false)
}

Then('結果の `detail` に、テーマを `project_dir` の外に移動するか、別の `project_dir` を指定することが記載される', function (this: AssertWorld) {
  assertGuide(this, /\(fix: move the theme out of project_dir, or specify another project_dir\)/)
})

Then(/^結果の `detail` に、`#<tag>` の追加が記載され、`\/work\/talk` は作成されない$/, function (this: AssertWorld) {
  assertGuideWithoutProject(this, /\(fix: add #<tag>\)/)
})

Then(/^結果の `detail` に、タグの名前の確認が記載され、`\/work\/talk` は作成されない$/, function (this: AssertWorld) {
  assertGuideWithoutProject(this, /\(fix: check the tag name/)
})

Then(/^結果の `detail` に、テーマの `package\.json` の `dependencies` と、ネットワークの確認が記載され、`\/work\/talk` は作成されない$/, function (this: AssertWorld) {
  assertGuideWithoutProject(this, /\(fix: check dependencies in the package\.json of the theme, and check the network/)
})

Then(/^結果の `detail` に、`package\.json` のあるテーマのディレクトリの指定が記載され、`\/work\/talk` は作成されない$/, function (this: AssertWorld) {
  assertGuideWithoutProject(this, /\(fix: specify a theme directory that has a package\.json/)
})

Then('結果の `detail` に、テーマの `package.json` の `dependencies` の確認が記載される', function (this: AssertWorld) {
  assertGuide(this, /\(fix: check dependencies in the package\.json of the theme/)
})

Then('結果の `detail` に、git の認証情報の設定が記載される', function (this: AssertWorld) {
  assertGuide(this, /\(fix: set up git credentials/)
})

Then('結果の `detail` に、書き込みの権限があるディレクトリの中の `project_dir` を指定することが記載される', function (this: AssertWorld) {
  assertGuide(this, /\(fix: check the free disk space, and specify a project_dir in a directory that you can write to\)/)
})
