/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { slideCreateDefaultDependencies } from '../../../cli/src/commands/slidev-project/create.js'
import { compareStrings } from '../../../cli/src/domain/_shared/compare-strings.js'
import { ChildProcessSlidevRunner } from '../../../cli/src/infra/slidev-to-pptx/runner.js'
import { slideCreateTool } from '../../../cli/src/mcp/tools/slide-create.js'
import { createThemeRepository, FIXTURE_THEME_NAME } from '../../../cli/tests/_helpers/theme-repository.js'
import { connectInProcess, inWork, localizeInput } from './in-process-server.js'
import { layoutsNamed } from './layout-names.js'
import { recordProjectFiles } from './project-files.js'
import { createSoftware, runtimeDoubles } from './required-software.js'
import { specifyTarget, targetOf } from './slide-operation.js'
import { isSystem } from './system-doubles.js'
import { callTool, invokeTool, isRecord, resultOf, structuredOf, useCaller } from './tool-call.js'
import { CALL_TIMEOUT_MS, copyTheme, serverSetupOf, withServer } from './visual.js'

const PROJECT = '/work/talk'
const THEME = '/work/theme'
const INITIAL_PAGES = ['cover', 'section', 'end']
const UNKNOWN_PROPS = 'slidev-pages-lint/no-unknown-props'
// 図のレイアウトの名前と、非推奨かどうか
const FIGURE_LAYOUTS: readonly (readonly [string, boolean])[] = [['marked', false], ['panel', false], ['legacy-panel', true]]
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
export function useInProcessServer(world: AssertWorld, readOnly?: string): void {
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

Given('作業ディレクトリに、見本のあるテーマがある', function (this: AssertWorld) {
  placeLocalTheme(this)
  if (isSystem(this)) useBuiltServer(this)
})

When('エージェントが、作業ディレクトリのテーマを指定して、Slidev のプロジェクトを作成する', async function (this: AssertWorld) {
  await invokeTool(this, 'slide_create', { project_dir: PROJECT, theme: `file:${THEME}` })
})

Given('テーマのリポジトリに接続できない', function (this: AssertWorld) {
  themeUrls.set(this, UNREACHABLE_URL)
  useBuiltServer(this, DIRECT_CONNECTION)
})

Given('ローカルのディレクトリに、見本のあるテーマがある', function (this: AssertWorld) {
  placeLocalTheme(this)
})

Given('テーマに、提示カテゴリ「文章」と「図」がこの順にある', function (this: AssertWorld) {
  const common = readFileSync(path.join(placeLocalTheme(this), 'references', '_common.yaml'), 'utf8')
  assert.deepEqual(common.matchAll(/label: '([^']+)'/g).map(match => match[1]).toArray(), ['文章', '図'])
})

Given('「図」に、推奨のレイアウトと非推奨のレイアウトがある', function (this: AssertWorld) {
  const deprecated = FIGURE_LAYOUTS.map(([name]) => {
    const reference = readFileSync(inWork(this, `${THEME}/references/${name}.yaml`), 'utf8')
    assert.match(reference, /category: 'figure'/)
    return [name, reference.includes('status: \'deprecated\'')]
  })
  assert.deepEqual(deprecated, FIGURE_LAYOUTS)
})

Given('テーマの表紙の見本に、レイアウトに無いプロパティがある', function (this: AssertWorld) {
  edit(path.join(placeLocalTheme(this), 'references', 'cover.yaml'), text => text.replace('heading: 発表タイトル', 'heading: 発表タイトル\n      not_a_prop: x'))
  recordUnknownPropertyPage(this, 'pages/cover.md')
})

Given('テーマに、リンクの色の設定が無い', function (this: AssertWorld) {
  edit(path.join(placeLocalTheme(this), 'pecot-theme.json'), text => text.replace(/, "linkColor": "[^"]+"/, ''))
})

Given('作成先に、Slidev のプロジェクトがある', async function (this: AssertWorld) {
  await placeProject(this)
})

Given(/^作成先に、利用者が(編集|追加)したページのある Slidev のプロジェクトがある$/, async function (this: AssertWorld, change: string) {
  await placeProject(this)
  writeFileSync(inWork(this, `${PROJECT}/pages/${change === '編集' ? 'cover' : 'old'}.md`), EDITED_PAGE)
})

Given('指定するテーマが、作成先の中にある', function (this: AssertWorld) {
  cpSync(inWork(this, THEME), inWork(this, `${PROJECT}/theme`), { recursive: true })
  specifyTarget(this, { theme: `file:${PROJECT}/theme` })
})

Given('作成先のディレクトリが存在しない', function (this: AssertWorld) {
  useInProcessServer(this)
  assert.equal(existsSync(inWork(this, PROJECT)), false)
})

Given('テーマとして指定するディレクトリに、package.json が無い', function (this: AssertWorld) {
  useInProcessServer(this)
  mkdirSync(inWork(this, '/work/empty'))
  specifyTarget(this, { theme: 'file:/work/empty' })
})

Given('作成先の親のディレクトリに、書き込みの権限が無い', function (this: AssertWorld) {
  copyTheme(this, 'theme')
  const directory = inWork(this, '/work/readonly')
  mkdirSync(directory)
  useInProcessServer(this, directory)
  specifyTarget(this, { project: '/work/readonly/talk' })
})

// ---- 作成した Slidev のプロジェクト ----

/**
「1 つ目の」「2 つ目の」で始まる呼び名の、Slidev のプロジェクトのパス。番号が無ければ、1 つだけのプロジェクトにする
*/
export function projectNamed(order: string): string {
  return new Map([['1 つ目の ', '/work/first'], ['2 つ目の ', '/work/second']]).get(order) ?? PROJECT
}

Then(/^(?:2 つ目の )?Slidev のプロジェクトが作成される$/, function (this: AssertWorld) {
  const project = inWork(this, targetOf(this).project)
  assert.deepEqual({ projectDir: assertSucceeded(this)['projectDir'], isCreated: existsSync(path.join(project, 'slides.md')) }, { projectDir: project, isCreated: true })
})

Then('Slidev のプロジェクトは作成されない', function (this: AssertWorld) {
  const project = inWork(this, targetOf(this).project)
  assert.equal(existsSync(project), false)
})

Then('作成された Slidev のプロジェクトのパスが返る', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['projectDir'], inWork(this, targetOf(this).project))
})

Then(/^slides\.md が、(.+)のページをこの順に参照する$/, function (this: AssertWorld, names: string) {
  const slides = readFileSync(inWork(this, `${PROJECT}/slides.md`), 'utf8')
  const sources = slides.matchAll(/^src: (.+)$/gm).map(match => match[1]).toArray()
  assert.deepEqual(sources, layoutsNamed(names).map(name => `./pages/${name}.md`))
})

Then('Slidev のプロジェクトのページが、テーマの見本から作成したページだけになる', function (this: AssertWorld) {
  assertSucceeded(this)
  assert.deepEqual(readdirSync(inWork(this, `${PROJECT}/pages`)).toSorted(compareStrings), INITIAL_PAGES.map(name => `${name}.md`).toSorted(compareStrings))
})

Then('Slidev のプロジェクトが、テーマの複製ではなく、指定したディレクトリのテーマを参照する', function (this: AssertWorld) {
  assert.equal(realpathSync(inWork(this, `${PROJECT}/node_modules/${FIXTURE_THEME_NAME}`)), realpathSync(inWork(this, THEME)))
})

Then('Slidev のプロジェクトをビルドすると、3 枚のページがテーマのレイアウトで出力される', async function (this: AssertWorld) {
  const output = await buildSlides(this, PROJECT)
  assert.deepEqual({
    pages: output.matchAll(/([a-z]+)\.md__slidev_(\d+)/g).map(([, page = '', number = '']) => `${number}: ${page}`).toArray().toSorted(compareStrings),
    missing: [versionMark('v1.0.0'), 'section-title', PATCHED_MARK].filter(mark => !output.includes(mark)),
  }, { pages: INITIAL_PAGES.map((page, index) => `${String(index + 1)}: ${page}`), missing: [] })
})

Then(/^((?:[12] つ目の )?)Slidev のプロジェクトをビルドすると、(v[\d.]+) のレイアウトで出力される$/, async function (this: AssertWorld, order: string, tag: string) {
  assertSucceeded(this)
  const output = await buildSlides(this, projectNamed(order))
  assert.deepEqual(['v1.0.0', 'v1.0.1'].filter(version => output.includes(versionMark(version))), [tag])
})

// ---- レイアウトの一覧と検査の結果 ----

Then('提示カテゴリが、「文章」、「図」の順に返る', function (this: AssertWorld) {
  assertSucceeded(this)
  assert.deepEqual(recordsOf(this, 'categories').map(category => category['label']), ['文章', '図'])
})

Then('「文章」のレイアウトの後に、「図」のレイアウトが返る', function (this: AssertWorld) {
  const categories = recordsOf(this, 'layouts').map(layout => layout['category'])
  assert.deepEqual(categories, [...categories.filter(category => category === 'text'), ...categories.filter(category => category === 'figure')])
  assert.equal(new Set(categories).size, 2)
})

Then('「図」のレイアウトの最後に、非推奨のレイアウトが返る', function (this: AssertWorld) {
  const figures = recordsOf(this, 'layouts').filter(layout => layout['category'] === 'figure')
  assert.deepEqual(figures.map(layout => [layout['layout'], layout['deprecated']]), FIGURE_LAYOUTS)
})

const unknownPropertyPages = new WeakMap<AssertWorld, string>()

/**
レイアウトに無いプロパティを記載したページを記録する
*/
export function recordUnknownPropertyPage(world: AssertWorld, page: string): void {
  unknownPropertyPages.set(world, page)
}

Then('レイアウトに無いプロパティの違反が、ページのパスと一緒に返る', function (this: AssertWorld) {
  const { lint } = assertSucceeded(this)
  const violations: readonly unknown[] = isRecord(lint) && Array.isArray(lint['violations']) ? lint['violations'] : []
  const files = violations.filter(violation => isRecord(violation)).filter(violation => violation['rule'] === UNKNOWN_PROPS).map(violation => violation['file'])
  assert.deepEqual({ outcome: isRecord(lint) ? lint['outcome'] : undefined, isFound: files.includes(unknownPropertyPages.get(this)) }, { outcome: 'violations', isFound: true }, JSON.stringify(lint))
})

function linkWarningsOf(world: AssertWorld): readonly string[] {
  const { warnings } = structuredOf(world)
  return (Array.isArray(warnings) ? warnings.map(String) : []).filter(warning => warning.includes('links are not converted in the PPTX'))
}

Then('リンクが PPTX に変換されないことが、警告で返る', function (this: AssertWorld) {
  assert.equal(linkWarningsOf(this).length, 1, JSON.stringify(structuredOf(this)['warnings']))
})

Then('警告に、リンクの色を設定する方法が記載される', function (this: AssertWorld) {
  assert.match(linkWarningsOf(this).join('\n'), /set pptx\.linkColor in pecot-theme\.json/)
})
