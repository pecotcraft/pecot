import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { addBehavior, copyFile, copyInterface, copyProject, copySkill, copyTargets, featureText, trackAll } from './fixture.js'
import type { Behavior } from './fixture.js'
import { pagePath, projectPage } from './pages.js'
import { pathsOf } from './site-layout.steps.js'
import { literal, REPO_ROOT, runCommand, temporaryDirectory, writeText } from './world.js'
import type { RequirementsWorld, SiteFeature, SiteRequirement } from './world.js'

const DOCS = path.join(REPO_ROOT, 'tools/docs-site/docs')
const TOOLS = 'reference/tools'
// サイトに載せる 2 つの製品のページ。定義書は、本物から 1 項目ずつ写す
const PAGES = ['pecot-tools', 'pecot-tools-common', 'pecot-tools-mcp', 'pecot-tools-tools', 'pecot-actions', 'pecot-actions-common', 'pecot-actions-tools', 'pecot-actions-workflows']
const PRODUCTS = ['pecot-tools', 'pecot-actions']
const VISUAL_PAGES = ['pecot-visual', 'pecot-visual-common', 'pecot-visual-mcp', 'pecot-visual-tools', 'pecot-visual-file-formats', 'pecot-visual-evidence-spec', 'pecot-visual-skills']
const COORDINATOR_PAGES = ['pecot-coordinator', 'pecot-coordinator-common', 'pecot-coordinator-skills']
const SKILLS_PAGE = `${TOOLS}/pecot-workflow-skills`
const WORKFLOW_TOOL_PAGES = ['common', 'tools'].map(kind => `${TOOLS}/pecot-workflow-${kind}`)
const WORKFLOWS = ['pecot-board-sync', 'pecot-github-ops', 'pecot-handoff', 'pecot-review']
const DEVELOPERS = 'developers/index'
const DEVELOPER_TOOLS = 'developers/tools'
const LIBRARIES = 'developers/libraries'
const REFERENCE = 'reference/index'
const REPORT_LINK = '../../test-report/index.html?tags=%40'
// リンクの説明と同じ段落の先頭に表示される、要件の件数の文
const COUNT_NOTE = /^次の \d+ 件の要件を、自動テストで確かめています。/u
const LINK_NOTE = 'ID のリンクから、テストの結果を確認できます。'
// ページの JavaScript が、テストの結果の有無を読み取る場所の属性。無ければ「テストの結果がありません」は表示されない
const RESULTS_ATTRIBUTE = 'data-requirements-url'

// サイトの種類ごとの、サイトを作成するコマンドの環境変数
const SIDES = {
  local: {},
  dev: { PECOT_SITE_SIDE: 'dev' },
  pr: { PECOT_SITE_SIDE: 'pr', PECOT_SITE_PR: '1' },
} as const

// project の名前と、ディレクトリ
const PROJECTS: Readonly<Record<string, string>> = {
  'pecot-tools': 'plugins/pecot-tools',
  'pecot-visual': 'plugins/pecot-visual',
  'pecot-workflow': 'plugins/pecot-workflow',
  'pecot-actions': 'packages/pecot-actions',
  'pecot-coordinator': 'plugins/pecot-coordinator',
  'text-rules': 'libs/text-rules',
  'workflow-core': 'libs/workflow-core',
  'githooks': '.githooks',
  'dev-skills': '.claude/skills',
}
// 「開発者向け」にページのある project
const DEVELOPER_PROJECTS = new Set(['text-rules', 'workflow-core', 'githooks', 'dev-skills'])
const SKILLS = new Set(['w-active', 'w-breakdown'])

// Feature の名前と、`.feature` のファイル名
const FILES: Readonly<Record<string, string>> = {
  'aws_s3_ls': 'a',
  'github ops': 'a',
  'pecot-tools': 'a',
  'pecot-actions': 'a',
  'pecot-review': 'pecot-review',
  'w-active': 'w-active',
  'w-breakdown': 'w-breakdown',
  '例外処理': 'exception-handling',
  '接続方式': 'connection',
  '機能': 'function',
  '外部インタフェース': 'external-interface',
  '信頼性': 'reliability',
  '性能': 'performance',
  '.feature の文の規則': 'feature-text',
  'Lint Japanese text': 'lint-text',
  'hook の規則': 'hooks',
}
// Given が project を指定しない Feature の、project
const OWNERS: Readonly<Record<string, string>> = {
  'aws_s3_ls': 'pecot-tools',
  'github ops': 'pecot-actions',
  'pecot-tools': 'pecot-tools',
  'pecot-actions': 'pecot-actions',
  'pecot-review': 'pecot-actions',
  'w-active': 'pecot-workflow',
  'w-breakdown': 'pecot-workflow',
}

const BEHAVIORS: Readonly<Record<string, Behavior>> = {
  '`aws_s3_ls`': { product: 'pecot-tools', entry: 'PT-AWS-S3-LS', id: 'PT-AWS-S3-LS-01' },
  '`github ops`': { product: 'pecot-actions', entry: 'PA-GITHUB-OPS', id: 'PA-GITHUB-OPS-01' },
  'pecot-tools の共通': { product: 'pecot-tools', id: 'PT-COMMON-01' },
}

// docs/conf.py を読み込み、定義書の置き場所と要件の JSON だけを一時のリポに差し替える Sphinx の設定
function config(world: RequirementsWorld): string {
  const assets = path.join(REPO_ROOT, '.github/assets')
  return [
    'import os',
    'import runpy',
    'from pathlib import Path',
    `_ns = runpy.run_path(${JSON.stringify(path.join(DOCS, 'conf.py'))})`,
    `globals().update({k: v for k, v in _ns.items() if not k.startswith('__')})`,
    'from iface_defs import site_plugins',
    'from site_stamp import site_stamp',
    `iface_root = ${JSON.stringify(repository(world))}`,
    'iface_pages = True',
    `iface_requirements = ${JSON.stringify(world.requirementsJson)}`,
    `templates_path = [${JSON.stringify(path.join(DOCS, '_templates'))}]`,
    `html_static_path = [${JSON.stringify(path.join(DOCS, '_static'))}, ${JSON.stringify(assets)}]`,
    `html_favicon = ${JSON.stringify(path.join(assets, 'pecot-icon-light.svg'))}`,
    'html_theme_options = {**html_theme_options, "logo_light": html_favicon, "logo_dark": html_favicon}',
    '_site = site_stamp(os.environ, site_plugins(Path(iface_root))).context()',
    'html_context = {"site": _site}',
    'iface_report = {"url": _site["report_url"], "plugins": _site["report_plugins"]}',
    '',
  ].join('\n')
}

function repository(world: RequirementsWorld): string {
  return path.join(world.directory, 'repo')
}

// リファレンスのページから、一時のリポに無い製品の行を除く
function referencePage(): string {
  const lines = readFileSync(path.join(DOCS, `${REFERENCE}.rst`), 'utf8').split('\n')
  return lines.filter(line => !line.startsWith('   tools/') || PRODUCTS.includes(path.basename(line))).join('\n')
}

// 一時のリポに、Feature を追加する。同じ名前の Feature があれば追加しない
function addFeature(world: RequirementsWorld, name: string, project = OWNERS[name] ?? ''): SiteFeature {
  const found = world.features.find(feature => feature.name === name)
  if (found !== undefined) return found
  const directory = PROJECTS[project]
  const file = FILES[name]
  assert.ok(directory !== undefined && file !== undefined, `Feature の名前 ${name} の project か、ファイル名が決まっていない`)
  const added: SiteFeature = { project, name, file: `${directory}/features/${file}.feature`, requirements: [] }
  world.features = [...world.features, added]
  return added
}

function addRequirement(world: RequirementsWorld, name: string, label: string, scenario: SiteRequirement['scenario']): void {
  const feature = addFeature(world, name)
  const id = `req-${path.basename(feature.file, '.feature')}-${label.replace('REQ-', '')}`
  const added = { ...feature, requirements: [...feature.requirements, { label, id, rule: `${name} の ${label} の Rule`, scenario }] }
  world.features = world.features.map(other => other === feature ? added : other)
}

// 識別子のある Rule が無い Feature には、識別子の無い Rule を 1 つ書く
function textOf({ name, requirements, description = [] }: SiteFeature): string {
  const rules = requirements.map(({ id, rule, scenario }) => ({ tag: `@${id}`, rule, scenario }))
  return featureText(name, rules.length === 0 ? [{ rule: '識別子の無い Rule' }] : rules, description.flatMap(paragraph => ['', `  ${paragraph}`]))
}

function pagesOf(names: readonly string[]): readonly string[] {
  return names.map(name => `${TOOLS}/${name}`)
}

// 一時のリポ（定義書と .feature）と、サイトの元（製品のページと「開発者向け」のページ）を作成する
function writeSource(world: RequirementsWorld): void {
  world.directory = temporaryDirectory()
  world.requirementsJson = path.join(world.directory, 'requirements.json')
  world.sourceDirectory = path.join(world.directory, 'src')
  world.outputDirectory = path.join(world.directory, 'out')
  const root = repository(world)
  const skills = world.features.filter(({ name }) => SKILLS.has(name)).map(({ name }) => name)
  const developers = [...new Set(world.features.map(({ project }) => project)), ...world.otherProjects].filter(project => DEVELOPER_PROJECTS.has(project))
  const hasVisual = world.features.some(({ project }) => project === 'pecot-visual')
  const hasCoordinator = world.features.some(({ project }) => project === 'pecot-coordinator')
  const hasWorkflowTool = world.features.some(({ name }) => name === 'issue_check')
  copyTargets(root)
  copyInterface(root, 'pecot-tools', ['aws_s3_ls'])
  copyInterface(root, 'pecot-actions', ['github ops'])
  if (hasVisual) {
    copyInterface(root, 'pecot-visual', ['file_brief'])
    copySkill(root, 'pecot-visual', 'v-drawio')
  }
  if (hasWorkflowTool) copyInterface(root, 'pecot-workflow', ['issue_check'])
  if (hasCoordinator) copySkill(root, 'pecot-coordinator', 'c-start')
  for (const behavior of world.behaviors) addBehavior(root, behavior)
  for (const name of world.workflows) writeText(root, `packages/pecot-actions/workflows/${name}.yml`, `name: ${name}\n`)
  for (const name of skills) copySkill(root, 'pecot-workflow', name)
  for (const feature of world.features) writeText(root, feature.file, textOf(feature))
  for (const project of developers) copyProject(root, PROJECTS[project] ?? '')
  trackAll(root)
  const copied = [...pagesOf(PAGES), ...hasVisual ? pagesOf(VISUAL_PAGES) : [], ...hasCoordinator ? pagesOf(COORDINATOR_PAGES) : [], ...skills.length > 0 ? [SKILLS_PAGE] : [], ...hasWorkflowTool ? WORKFLOW_TOOL_PAGES : []]
  for (const page of copied) copyFile(world.directory, `tools/docs-site/docs/${page}.rst`, `src/${page}.rst`)
  const listed = developers.length > 0 ? [REFERENCE, DEVELOPERS] : pagesOf(PRODUCTS)
  const others = [...hasVisual ? pagesOf(['pecot-visual']) : [], ...hasCoordinator ? pagesOf(['pecot-coordinator']) : [], ...skills.length > 0 ? [SKILLS_PAGE] : [], ...hasWorkflowTool ? WORKFLOW_TOOL_PAGES : []]
  writeText(world.directory, 'src/index.rst', ['Sample', '======', '', '.. toctree::', '', ...[...listed, ...others].map(name => `   ${name}`), ''].join('\n'))
  if (developers.length > 0) {
    for (const name of [DEVELOPERS, DEVELOPER_TOOLS, LIBRARIES]) copyFile(world.directory, `tools/docs-site/docs/${name}.rst`, `src/${name}.rst`)
    writeText(world.directory, `src/${REFERENCE}.rst`, referencePage())
  }
  writeText(world.directory, 'src/conf.py', config(world))
}

// 要件の JSON を作成してから、side の種類のサイトを作成する
function createSite(world: RequirementsWorld, side: keyof typeof SIDES): void {
  writeSource(world)
  world.command = runCommand('pnpm', ['exec', 'tsx', 'tools/docs-site/src/cli.ts', 'requirements', '--root', repository(world)])
  if (world.command.status !== 0) return
  writeFileSync(world.requirementsJson, world.command.stdout)
  world.command = runCommand('uv', ['run', '--locked', '--project', 'tools/docs-site/docs', 'sphinx-build', '-W', '-b', 'html', world.sourceDirectory, world.outputDirectory], SIDES[side])
}

function buildReport(world: RequirementsWorld): string {
  return `サイトの作成の終了コード ${String(world.command?.status)}、標準エラー: ${world.command?.stderr.slice(-1500) ?? ''}`
}

function succeeded(world: RequirementsWorld): void {
  assert.equal(world.command?.status, 0, buildReport(world))
}

Given(/^名前が `([^`]+)` の Feature に、(eval のある|eval の無い)?要件 `(REQ-\d+)` がある$/u, function (this: RequirementsWorld, name: string, evaluation: string | null, label: string) {
  if (evaluation === null) addRequirement(this, name, label, 'component')
  else addRequirement(this, name, label, evaluation === 'eval のある' ? 'eval' : 'none')
})

Given(/^(\S+) に、名前が `([^`]+)` の Feature がある$/u, function (this: RequirementsWorld, project: string, name: string) {
  addFeature(this, name, project)
})

Given(/^名前が `([^`]+)` の Feature の説明文に、関数名 `([^`]+)` と「([^」]+)」の段落がある$/u, function (this: RequirementsWorld, name: string, symbol: string, sentence: string) {
  const described = { ...addFeature(this, name), description: [`\`${symbol}\``, sentence] }
  this.features = this.features.map(feature => feature.name === name ? described : feature)
})

// 識別子の先頭の部分と、project の名前・Feature の名前
const NAMED_FEATURES: Readonly<Record<string, readonly [string, string]>> = {
  'GITHOOKS-HOOK-COMMIT': ['githooks', 'commit の検査'],
  'DEV_SKILLS-SKILL-RELEASE': ['dev-skills', 'release スキル'],
  'PW-MCP-ISSUE_CHECK': ['pecot-workflow', 'issue_check'],
}

// 識別子の先頭の部分が code の要件を 1 件持つ .feature を、一時のリポに追加する
function addNamedFeature(world: RequirementsWorld, file: string, id: string): void {
  const code = id.replace(/-\d+$/u, '')
  const [project, name] = NAMED_FEATURES[code] ?? []
  const directory = PROJECTS[project ?? '']
  assert.ok(project !== undefined && name !== undefined && directory !== undefined, `${code} の project か、Feature の名前が決まっていない`)
  const requirement: SiteRequirement = { label: id, id, rule: `${name}の Rule`, scenario: 'component' }
  world.features = [...world.features, { project, name, file: `${directory}/features/${file}`, requirements: [requirement] }]
}

Given(/^`([\w-]+\.feature)` に、要件 `([A-Z_]+-[A-Z]+-[A-Z_]+-\d+)` がある$/u, function (this: RequirementsWorld, file: string, id: string) {
  addNamedFeature(this, file, id)
})

Given('githooks と release スキルに、要件が 1 件ずつある', function (this: RequirementsWorld) {
  addNamedFeature(this, 'githooks-hook-commit.feature', 'GITHOOKS-HOOK-COMMIT-001')
  addNamedFeature(this, 'dev-skills-skill-release.feature', 'DEV_SKILLS-SKILL-RELEASE-001')
})

Given('どのライブラリにも、要件が無い', function (this: RequirementsWorld) {
  assert.ok(this.features.every(({ file }) => !file.startsWith('libs/')))
  createSite(this, 'dev')
  succeeded(this)
})

Given(literal('pecot-visual に、名前が `性能` の Feature だけがある'), function (this: RequirementsWorld) {
  addFeature(this, '性能', 'pecot-visual')
  assert.deepEqual(this.features.map(({ name }) => name), ['性能'])
})

Given(literal('名前が `aws_s3_ls` の Feature に、識別子の無い Rule だけがある'), function (this: RequirementsWorld) {
  assert.deepEqual(addFeature(this, 'aws_s3_ls').requirements, [])
})

Given(literal('名前が `pecot-tools` の Feature が無い'), function (this: RequirementsWorld) {
  assert.ok(this.features.every(({ name }) => name !== 'pecot-tools'))
})

Given(literal('workflow-core に、Feature が無い'), function (this: RequirementsWorld) {
  this.otherProjects = ['workflow-core']
  assert.ok(this.features.every(({ project }) => project !== 'workflow-core'))
})

Given(/^インタフェース定義書に、(.+?) ?の振る舞いの項目がある$/u, function (this: RequirementsWorld, name: string) {
  const behavior = BEHAVIORS[name]
  assert.ok(behavior, `${name} の振る舞いの項目が決まっていない`)
  this.behaviors = [...this.behaviors, behavior]
})

Given(literal('pecot-actions に、ワークフロー `pecot-board-sync`・`pecot-github-ops`・`pecot-handoff`・`pecot-review` がある'), function (this: RequirementsWorld) {
  this.workflows = WORKFLOWS
})

Given(literal('pecot-actions に、ワークフロー `pecot-review` がある'), function (this: RequirementsWorld) {
  this.workflows = ['pecot-review']
})

Given(literal('その要件を掲載したドキュメントサイトがある'), function (this: RequirementsWorld) {
  createSite(this, 'local')
  succeeded(this)
})

Given(literal('その要件を掲載した、開発版のドキュメントサイトがある'), function (this: RequirementsWorld) {
  createSite(this, 'dev')
  succeeded(this)
})

Given(literal('その要件を掲載した、プルリクエストのプレビューのドキュメントサイトがある'), function (this: RequirementsWorld) {
  createSite(this, 'pr')
  succeeded(this)
})

Given(literal('プルリクエストのプレビューに、テストレポートが無い'), function (this: RequirementsWorld) {
  assert.equal(existsSync(path.join(this.outputDirectory, 'test-report')), false)
})

When(literal('開発者が、ドキュメントサイトを作成する'), function (this: RequirementsWorld) {
  createSite(this, 'local')
})

When(literal('開発者が、開発版のドキュメントサイトを作成する'), function (this: RequirementsWorld) {
  createSite(this, 'dev')
})

When(literal('利用者が、githooks のページを開く'), function (this: RequirementsWorld) {
  createSite(this, 'dev')
  succeeded(this)
  this.openedPage = pagePath('「開発者向け」にある githooks のページ')
})

When(literal('利用者が、`issue_check` のページを開く'), function (this: RequirementsWorld) {
  createSite(this, 'dev')
  succeeded(this)
  this.openedPage = pagePath('MCP のツール `issue_check` のページ')
})

Then(literal('ドキュメントサイトの作成が成功する'), function (this: RequirementsWorld) {
  succeeded(this)
})

function page(world: RequirementsWorld, relative: string): string {
  const file = path.join(world.outputDirectory, relative)
  assert.ok(existsSync(file), `${relative} が無い。${buildReport(world)}`)
  return readFileSync(file, 'utf8')
}

// 「機能要件」の表（iface-requirements）の中身。無ければ undefined
function requirementsTable(html: string): string | undefined {
  return /<table[^>]*iface-requirements[^>]*>[\s\S]*?<\/table>/u.exec(html)?.[0]
}

function table(world: RequirementsWorld, relative: string): string {
  const html = page(world, relative)
  assert.match(html, /<h2[^>]*>機能要件/u, `${relative} に「機能要件」の見出しが無い`)
  const found = requirementsTable(html)
  assert.ok(found, `${relative} に「機能要件」の表が無い`)
  return found
}

interface Row {
  // ID の列に表示される文字と、そのリンクの先
  readonly label: string | undefined
  readonly href: string | undefined
  readonly html: string
}

// 表の要件の行を、識別子ごとに分ける
function rowsOf(html: string): Readonly<Record<string, Row>> {
  const rows = html.match(/<tr[^>]*id="(?:req|[A-Z_]+)-[\s\S]*?<\/tr>/gu) ?? []
  return Object.fromEntries(rows.map(row => [
    /id="((?:req|[A-Z_]+)-[^"]+)"/u.exec(row)?.[1] ?? '',
    { label: />([A-Z_]+-[^<]+)</u.exec(row)?.[1], href: /href="([^"]*)"/u.exec(row)?.[1], html: row },
  ]))
}

// ページの h2 の見出し kind の節の、見出し（h3）ごとの表。表が無い見出しは空文字にする
function featureTables(world: RequirementsWorld, relative: string, kind = '機能要件'): Readonly<Record<string, string>> {
  const sections = page(world, relative).split(/<h2[^>]*>/u).slice(1)
  const parts = sections.find(section => section.startsWith(`${kind}<`))?.split(/<h3[^>]*>/u).slice(1) ?? []
  return Object.fromEntries(parts.map(part => [/^[^<]*/u.exec(part)?.[0] ?? '', requirementsTable(part) ?? '']))
}

// Given が決めた要件。ID が同じ要件が 2 つ以上あるときは、Feature の名前も指定する
function requirement(world: RequirementsWorld, label: string, name?: string): SiteRequirement {
  const candidates = world.features.filter(feature => name === undefined || feature.name === name)
  const [found, ...others] = candidates.flatMap(({ requirements }) => requirements).filter(candidate => candidate.label === label)
  assert.ok(found !== undefined && others.length === 0, `${label} の要件を 1 つに決められない`)
  return found
}

function assertRow(html: string, { id, label, rule }: SiteRequirement): void {
  const row = rowsOf(html)[id]
  assert.deepEqual({ label: row?.label, rule: row?.html.includes(rule) }, { label, rule: true })
}

function assertResultLink(world: RequirementsWorld, relative: string, label: string): void {
  const { id } = requirement(world, label)
  assert.equal(rowsOf(table(world, relative))[id]?.href, `${REPORT_LINK}${id}`)
}

function assertNoBehavior(world: RequirementsWorld, relative: string): void {
  assert.notDeepEqual(world.behaviors, [], 'Given の step が、振る舞いの項目を決めていない')
  const found = table(world, relative)
  assert.deepEqual(world.behaviors.filter(({ id }) => found.includes(id)), [])
}

Then(/^「機能要件」の表の ID に、`([A-Z_]+-[A-Z]+-[^`]+)` が表示される$/u, function (this: RequirementsWorld, label: string) {
  assertRow(table(this, this.openedPage), requirement(this, label))
})

Then(/^「機能要件」の表に、`(REQ-\d+)` と Rule の文が表示される$/u, function (this: RequirementsWorld, label: string) {
  assertRow(table(this, this.openedPage), requirement(this, label))
})

Then(/^(.+ページ)の「機能要件」の表に、`(REQ-\d+)` と Rule の文が表示される$/u, function (this: RequirementsWorld, name: string, label: string) {
  assertRow(table(this, pagePath(name)), requirement(this, label))
})

Then(/^(.+ページ)の `([^`]+)` の見出しの下の表に、`(REQ-\d+)` と Rule の文が表示される$/u, function (this: RequirementsWorld, name: string, feature: string, label: string) {
  assertRow(featureTables(this, pagePath(name))[feature] ?? '', requirement(this, label, feature))
})

Then(literal('「機能要件」の表に、`REQ-001` と `REQ-002` が表示される'), function (this: RequirementsWorld) {
  const rows = rowsOf(table(this, this.openedPage))
  assert.deepEqual(Object.keys(rows), ['REQ-001', 'REQ-002'].map(label => requirement(this, label).id))
})

Then(/^`(REQ-\d+)` が、その要件のテストの結果へのリンクになっている$/u, function (this: RequirementsWorld, label: string) {
  assertResultLink(this, this.openedPage, label)
})

Then(/^(.+ページ)の `(REQ-\d+)` が、その要件のテストの結果へのリンクになっている$/u, function (this: RequirementsWorld, name: string, label: string) {
  assertResultLink(this, pagePath(name), label)
})

Then(/^`(REQ-\d+)` が、リンクの無い文字で表示される$/u, function (this: RequirementsWorld, label: string) {
  const row = rowsOf(table(this, this.openedPage))[requirement(this, label).id]
  assert.deepEqual({ label: row?.label, href: row?.href }, { label, href: undefined })
})

Then(literal('「機能要件」の表の列が、「ID」と「要件」だけになっている'), function (this: RequirementsWorld) {
  const heads = table(this, this.openedPage).matchAll(/<th[^>]*><p>([^<]*)</gu).map(match => match[1]).toArray()
  assert.deepEqual(heads, ['ID', '要件'])
})

Then(literal('「機能要件」の表に、定義書の振る舞いの項目が表示されない'), function (this: RequirementsWorld) {
  assertNoBehavior(this, this.openedPage)
})

Then(literal('pecot-tools の共通仕様のページの「機能要件」の表に、定義書の振る舞いの項目が表示されない'), function (this: RequirementsWorld) {
  assertNoBehavior(this, pagePath('pecot-tools の共通仕様のページ'))
})

Then(/^(.+ページ)に、「機能要件」が表示されない$/u, function (this: RequirementsWorld, name: string) {
  const html = page(this, pagePath(name))
  assert.deepEqual({ heading: /<h2[^>]*>機能要件/u.test(html), table: requirementsTable(html) }, { heading: false, table: undefined })
})

Then(literal('「機能要件」の見出しが表示されない'), function (this: RequirementsWorld) {
  assert.doesNotMatch(page(this, this.openedPage), /<h2[^>]*>機能要件/u)
})

// 開いたページの「機能要件」の見出しと表の間の HTML
function noteBeforeTable(world: RequirementsWorld): string {
  const html = page(world, world.openedPage)
  const note = /<h2[^>]*>機能要件[\s\S]*?<\/h2>([\s\S]*?)<table/u.exec(html)?.[1]
  assert.ok(note !== undefined, '「機能要件」の見出しと表が無い')
  return note
}

Then(/^「機能要件」の表の前に、「([^」]+)」が表示される$/u, function (this: RequirementsWorld, note: string) {
  const paragraphs = noteBeforeTable(this).matchAll(/<p>([\s\S]*?)<\/p>/gu).map(match => (match[1] ?? '').replace(COUNT_NOTE, '')).toArray()
  assert.deepEqual(paragraphs, [note])
})

Then(literal('「機能要件」の表の前に、ID のリンクの説明が表示されない'), function (this: RequirementsWorld) {
  assert.doesNotMatch(noteBeforeTable(this), /リンク/u)
})

Then(literal(`「${LINK_NOTE}」が表示されない`), function (this: RequirementsWorld) {
  assert.equal(page(this, this.openedPage).includes(LINK_NOTE), false)
})

Then(literal('「テストの結果がありません」が表示されない'), function (this: RequirementsWorld) {
  assert.equal(page(this, this.openedPage).includes(RESULTS_ATTRIBUTE), false)
})

Then(/^(.+ページ)の「機能要件」に、(`.+`) の見出しだけが表示される$/u, function (this: RequirementsWorld, name: string, features: string) {
  const tables = featureTables(this, pagePath(name))
  const expected = features.matchAll(/`([^`]+)`/gu).map(match => match[1] ?? '').toArray()
  assert.deepEqual(new Set(Object.keys(tables)), new Set(expected))
})

// HTML のタグの間の文字列をつないだもの
function textBetweenTags(html: string): string {
  return `>${html}<`.matchAll(/>([^<]*)</gu).map(match => match[1] ?? '').toArray().join('')
}

Then(/^(.+ページ)の `([^`]+)` の見出しと表の間に、関数名 `([^`]+)` と「([^」]+)」がこの順に表示される$/u, function (this: RequirementsWorld, name: string, feature: string, symbol: string, sentence: string) {
  const part = page(this, pagePath(name)).split(/<h3[^>]*>/u).find(section => section.startsWith(`${feature}<`)) ?? ''
  const lead = part.split('<table', 1)[0] ?? ''
  const paragraphs = lead.matchAll(/<p class="(iface-[^"]+)">([\s\S]*?)<\/p>/gu).map(match => [match[1], textBetweenTags(match[2] ?? '')]).toArray()
  assert.deepEqual(paragraphs, [['iface-tool-name', symbol], ['iface-lead', sentence]])
})

Then(literal('どちらの見出しの下の表にも、その Feature の要件だけが表示される'), function (this: RequirementsWorld) {
  const tables = Object.entries(featureTables(this, pagePath('pecot-tools の共通仕様のページ')))
  const shown = Object.fromEntries(tables.map(([name, html]) => [name, Object.keys(rowsOf(html))]))
  assert.deepEqual(shown, Object.fromEntries(this.features.map(({ name, requirements }) => [name, requirements.map(({ id }) => id)])))
})

// 開いたページの見出し kind の下の Feature ごとの、表の行の識別子
function openedRows(world: RequirementsWorld, kind: string): Readonly<Record<string, readonly string[]>> {
  const tables = Object.entries(featureTables(world, world.openedPage, kind))
  return Object.fromEntries(tables.map(([name, html]) => [name, Object.keys(rowsOf(html))]))
}

Then(/^「機能要件」の見出しの下に、`([^`]+)` の要件の表が表示される$/u, function (this: RequirementsWorld, name: string) {
  assert.deepEqual(openedRows(this, '機能要件')[name], [requirement(this, 'REQ-001', name).id])
})

Then(/^「非機能要件」の見出しの下に、`([^`]+)` の要件の表だけが表示される$/u, function (this: RequirementsWorld, name: string) {
  assert.deepEqual(openedRows(this, '非機能要件'), { [name]: [requirement(this, 'REQ-001', name).id] })
})

Then(/^「機能要件」の見出しの下に、`([^`]+)` の見出しが表示されない$/u, function (this: RequirementsWorld, name: string) {
  assert.equal(openedRows(this, '機能要件')[name], undefined)
})

Then(literal('pecot-actions の共通仕様のページに、`pecot-review` の見出しが表示されない'), function (this: RequirementsWorld) {
  assert.doesNotMatch(page(this, pagePath('pecot-actions の共通仕様のページ')), /<h\d[^>]*>pecot-review/u)
})

Then(literal('pecot-actions の共通仕様のページに、`pecot-review` の要件が表示されない'), function (this: RequirementsWorld) {
  const { id } = requirement(this, 'REQ-001', 'pecot-review')
  assert.equal(page(this, pagePath('pecot-actions の共通仕様のページ')).includes(id), false)
})

// 開いたページの本文の一覧（toctree）にある、ページのパス
function listedPages(world: RequirementsWorld): readonly string[] {
  if (world.site !== undefined) return world.measurements.flatMap(({ contents }) => pathsOf(world, contents.listLinks))
  const list = /<div class="toctree-wrapper[\s\S]*?<\/div>/u.exec(page(world, world.openedPage))?.[0] ?? ''
  const directory = path.dirname(world.openedPage)
  return list.matchAll(/href="([^"#]+\.html)"/gu).map(match => path.join(directory, match[1] ?? '')).toArray()
}

Then(/^本文の一覧に、(\S+) のページへのリンクが表示される$/u, function (this: RequirementsWorld, project: string) {
  const listed = listedPages(this)
  assert.ok(listed.includes(projectPage(project)), `一覧: ${listed.join(' ')}`)
})

Then(/^本文の一覧に、(\S+) のページへのリンクだけが表示される$/u, function (this: RequirementsWorld, project: string) {
  // 「開発ツール」「ライブラリ」の見出しのページを除き、project のページを比べる
  assert.deepEqual(listedPages(this).filter(page => page.startsWith('_generated/')), [projectPage(project)])
})

Then(/^本文の一覧に、(\S+) のページへのリンクが表示されない$/u, function (this: RequirementsWorld, project: string) {
  const listed = listedPages(this)
  assert.notDeepEqual(listed, [], '本文の一覧に、リンクが 1 つも無い')
  assert.deepEqual(listed.filter(page => path.basename(page) === `${project}.html`), [])
})

// 開いたページの本文の一覧の項目。階層は toctree の li の class から読む
function listedItems(world: RequirementsWorld): readonly { level: number, title: string, page: string }[] {
  const list = /<div class="toctree-wrapper[\s\S]*?<\/div>/u.exec(page(world, world.openedPage))?.[0] ?? ''
  const directory = path.dirname(world.openedPage)
  return list.matchAll(/<li class="toctree-l(\d)"><a[^>]*href="([^"#]+)"[^>]*>([^<]*)/gu)
    .map(([, level, href = '', title = '']) => ({ level: Number(level), title, page: path.join(directory, href) })).toArray()
}

Then(/^本文の一覧の 1 番目の階層に、(「.+」)だけがこの順に表示される$/u, function (this: RequirementsWorld, names: string) {
  const titles = listedItems(this).filter(({ level }) => level === 1).map(({ title }) => title)
  assert.deepEqual(titles, names.matchAll(/「([^」]+)」/gu).map(match => match[1]).toArray())
})

Then(/^本文の一覧の「([^」]+)」の下に、(\S+) のページへのリンクだけが表示される$/u, function (this: RequirementsWorld, group: string, project: string) {
  const items = listedItems(this)
  const start = items.findIndex(({ title }) => title === group)
  assert.notEqual(start, -1, `「${group}」が一覧に無い`)
  const after = items.slice(start + 1)
  const end = after.findIndex(({ level }) => level === 1)
  assert.deepEqual(after.slice(0, end === -1 ? undefined : end).map(item => item.page), [projectPage(project)])
})

function workflowPage(name: string): string {
  return `_generated/pecot-actions-workflows/${name}.html`
}

Then(literal('題が `pecot-board-sync`・`pecot-github-ops`・`pecot-handoff`・`pecot-review` の 4 つのページが作成される'), function (this: RequirementsWorld) {
  succeeded(this)
  const titles = WORKFLOWS.map(name => /<h1[^>]*>([^<]*)/u.exec(page(this, workflowPage(name)))?.[1])
  assert.deepEqual(titles, WORKFLOWS)
})

Then(literal('どのワークフローのページにも、`pecot-review.yml` のような、そのワークフローのファイル名が表示される'), function (this: RequirementsWorld) {
  const missing = WORKFLOWS.filter(name => !page(this, workflowPage(name)).includes(`>${name}.yml<`))
  assert.deepEqual(missing, [])
})

Then(literal('pecot-actions の「ワークフロー」のページに、4 つのページへのリンクが表示される'), function (this: RequirementsWorld) {
  const html = page(this, pagePath('pecot-actions の「ワークフロー」のページ'))
  assert.match(html, /<h1[^>]*>ワークフロー</u)
  const tables = html.match(/<table[\s\S]*?<\/table>/gu)?.join('') ?? ''
  const missing = WORKFLOWS.filter(name => !tables.includes(`href="../../${workflowPage(name)}"`))
  assert.deepEqual(missing, [])
})
