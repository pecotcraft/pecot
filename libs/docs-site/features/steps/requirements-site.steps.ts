import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { copyFile, copyInterface, copyProject, copySkill, copyTargets, featureText, trackAll } from './fixture.js'
import type { RuleSpec } from './fixture.js'
import { literal, REPO_ROOT, runDocumentString, temporaryDirectory, writeText } from './world.js'
import type { RequirementsWorld } from './world.js'

const DOCS = path.join(REPO_ROOT, 'libs/docs-site/docs')
const TOOLS = 'reference/tools'
// サイトに載せる 2 つの製品のページ。定義書は、本物から 1 項目ずつ写す
const PAGES = ['pecot-tools', 'pecot-tools-common', 'pecot-tools-mcp', 'pecot-tools-tools', 'pecot-actions', 'pecot-actions-common', 'pecot-actions-tools', 'pecot-actions-workflows']
const PRODUCTS = ['pecot-tools', 'pecot-actions']
const S3_PAGE = '_generated/pecot-tools/aws_s3_ls.html'
const REPORT_LINK = '../../test-report/index.html?tags=%40req-a-001'
const OPS_PAGE = '_generated/pecot-actions/github-ops.html'
const TOOLS_COMMON = `${TOOLS}/pecot-tools-common.html`
const ACTIONS_COMMON = `${TOOLS}/pecot-actions-common.html`
const VISUAL_COMMON = `${TOOLS}/pecot-visual-common.html`
const VISUAL_PAGES = ['pecot-visual', 'pecot-visual-common', 'pecot-visual-mcp', 'pecot-visual-tools', 'pecot-visual-file-formats', 'pecot-visual-evidence-spec']
const WORKFLOWS_INDEX = `${TOOLS}/pecot-actions-workflows.html`
const WORKFLOWS = ['pecot-board-sync', 'pecot-github-ops', 'pecot-handoff', 'pecot-review']
const REVIEW_RULE = 'PR をレビューする'
const DEVELOPERS = 'developers/index'
const REFERENCE = 'reference/index'
const TEXT_RULES_PAGE = '_generated/developers/text-rules.html'
const GITHOOKS_PAGE = '_generated/developers/githooks.html'
const RULE = 'バケットの中身を一覧にする'
const EXCEPTION_FILE = 'plugins/pecot-tools/features/exception-handling.feature'
const CONNECTION_FILE = 'plugins/pecot-tools/features/connection.feature'

// docs/conf.py を読み込み、定義書の置き場所と要件の JSON だけを一時のリポに差し替える Sphinx の設定
function config(world: RequirementsWorld): string {
  const assets = path.join(REPO_ROOT, '.github/assets')
  return [
    'import os',
    'import runpy',
    'from pathlib import Path',
    `_ns = runpy.run_path(${JSON.stringify(path.join(DOCS, 'conf.py'))})`,
    `globals().update({k: v for k, v in _ns.items() if not k.startswith('__')})`,
    'from iface_defs import interface_plugins',
    'from site_stamp import site_stamp',
    `iface_root = ${JSON.stringify(repository(world))}`,
    'iface_pages = True',
    `iface_requirements = ${JSON.stringify(world.requirementsJson)}`,
    `templates_path = [${JSON.stringify(path.join(DOCS, '_templates'))}]`,
    `html_static_path = [${JSON.stringify(path.join(DOCS, '_static'))}, ${JSON.stringify(assets)}]`,
    `html_favicon = ${JSON.stringify(path.join(assets, 'pecot-icon-light.svg'))}`,
    'html_theme_options = {**html_theme_options, "logo_light": html_favicon, "logo_dark": html_favicon}',
    '_site = site_stamp(os.environ, interface_plugins(Path(iface_root))).context()',
    'html_context = {"site": _site}',
    'iface_report = {"url": _site["report_url"], "plugins": _site["report_plugins"]}',
    '',
  ].join('\n')
}

function repository(world: RequirementsWorld): string {
  return path.join(world.directory, 'repo')
}

// サイトの元に pecot-visual のページを追加する
function addVisual(world: RequirementsWorld): void {
  const root = repository(world)
  copyInterface(root, 'pecot-visual', ['file_brief'])
  trackAll(root)
  for (const name of VISUAL_PAGES) copyFile(world.directory, `libs/docs-site/docs/${TOOLS}/${name}.rst`, `src/${TOOLS}/${name}.rst`)
  appendFileSync(path.join(world.sourceDirectory, 'index.rst'), `   ${TOOLS}/pecot-visual\n`)
}

// リファレンスのページから、一時のリポに無い製品の行を除く
function referencePage(): string {
  const lines = readFileSync(path.join(DOCS, `${REFERENCE}.rst`), 'utf8').split('\n')
  return lines.filter(line => !line.startsWith('   tools/') || PRODUCTS.includes(path.basename(line))).join('\n')
}

// 一時のリポ（定義書と .feature）と、サイトの元（2 つの製品のページ）を作る。projects を渡すと、「開発者向け」の一覧も置く
function site(world: RequirementsWorld, features: Readonly<Record<string, readonly [string, readonly RuleSpec[]]>>, projects: readonly string[] = []): void {
  world.directory = temporaryDirectory()
  world.requirementsJson = path.join(world.directory, 'requirements.json')
  world.sourceDirectory = path.join(world.directory, 'src')
  world.outputDirectory = path.join(world.directory, 'out')
  const root = repository(world)
  copyTargets(root)
  copyInterface(root, 'pecot-tools', ['aws_s3_ls'])
  copyInterface(root, 'pecot-actions', ['github ops'])
  copySkill(root, 'pecot-workflow', 'w-ready')
  for (const name of world.workflows) writeText(root, `actions/workflows/${name}.yml`, `name: ${name}\n`)
  for (const [file, [feature, rules]] of Object.entries(features)) writeText(root, file, featureText(feature, rules))
  for (const directory of projects) copyProject(root, directory)
  trackAll(root)
  const listed = projects.length === 0 ? PRODUCTS.map(name => `${TOOLS}/${name}`) : [REFERENCE, DEVELOPERS]
  writeText(world.directory, 'src/index.rst', ['Sample', '======', '', '.. toctree::', '', ...listed.map(name => `   ${name}`), ''].join('\n'))
  for (const page of PAGES) copyFile(world.directory, `libs/docs-site/docs/${TOOLS}/${page}.rst`, `src/${TOOLS}/${page}.rst`)
  if (projects.length > 0) {
    copyFile(world.directory, `libs/docs-site/docs/${DEVELOPERS}.rst`, `src/${DEVELOPERS}.rst`)
    writeText(world.directory, `src/${REFERENCE}.rst`, referencePage())
  }
  writeText(world.directory, 'src/conf.py', config(world))
}

function buildReport(world: RequirementsWorld): string {
  return `サイトの作成の終了コード ${String(world.command?.status)}、標準エラー: ${world.command?.stderr.slice(-1500) ?? ''}`
}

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

// 表の最初の行の、ID の列の文字とリンクの先、Rule の文の有無
function firstRow(html: string): { readonly number: string | undefined, readonly href: string | undefined, readonly rule: boolean } {
  const [cell = '', ...others] = /<tbody>[\s\S]*?<\/tr>/u.exec(html)?.[0].match(/<td[\s\S]*?<\/td>/gu) ?? []
  return {
    number: />(req-\d+)</u.exec(cell)?.[1],
    href: /href="([^"]*)"/u.exec(cell)?.[1],
    rule: others.some(other => other.includes(RULE)),
  }
}

function succeeded(world: RequirementsWorld): void {
  assert.equal(world.command?.status, 0, buildReport(world))
}

function htmlFiles(directory: string): readonly string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.html'))
}

Given(literal('一時のリポの `a.feature` の Feature が `aws_s3_ls` で、その Rule に `@req-a-001` がある'), function (this: RequirementsWorld) {
  site(this, { 'plugins/pecot-tools/features/a.feature': ['aws_s3_ls', [{ tag: '@req-a-001', rule: RULE }]] })
})

Given(literal('Feature が `aws_s3_ls` の Rule に `@req-a-001` がある'), function (this: RequirementsWorld) {
  site(this, { 'plugins/pecot-tools/features/a.feature': ['aws_s3_ls', [{ tag: '@req-a-001', rule: RULE }]] })
})

Given(literal('一時のリポの `.feature` の Feature が `github ops` で、その Rule に `@req-a-001` がある'), function (this: RequirementsWorld) {
  site(this, { 'libs/actions/features/a.feature': ['github ops', [{ tag: '@req-a-001', rule: RULE }]] })
})

Given(literal('一時のリポに、Feature が `pecot-tools` の `@req-a-001` の Rule と、Feature が `pecot-actions` の `@req-a-002` の Rule がある'), function (this: RequirementsWorld) {
  site(this, {
    'plugins/pecot-tools/features/a.feature': ['pecot-tools', [{ tag: '@req-a-001', rule: RULE }]],
    'libs/actions/features/a.feature': ['pecot-actions', [{ tag: '@req-a-002', rule: 'action の Rule' }]],
  })
})

Given(literal('定義書に振る舞いの項目のある MCP のツールと製品があり、それを Feature の名前にした `@req` の Rule が無い'), function (this: RequirementsWorld) {
  site(this, { 'plugins/pecot-tools/features/a.feature': ['aws_s3_ls', [{ rule: '識別子の無い Rule' }]] })
})

Given(literal('Feature が `w-ready` で、`plugins/pecot-workflow/skills/w-ready/SKILL.md` があり、その Rule に `@req-a-001` がある'), function (this: RequirementsWorld) {
  site(this, { 'plugins/pecot-workflow/features/a.feature': ['w-ready', [{ tag: '@req-a-001', rule: RULE }]] })
})

Given(literal('一時のリポの `plugins/pecot-tools/features/exception-handling.feature` の Feature の名前が、`例外処理` になっている'), function (this: RequirementsWorld) {
  this.featureNames = { [EXCEPTION_FILE]: '例外処理' }
})

Given(literal('一時のリポの `plugins/pecot-tools/features/` に、Feature の名前が `例外処理` の `.feature` と、`接続方式` の `.feature` がある'), function (this: RequirementsWorld) {
  this.featureNames = { [EXCEPTION_FILE]: '例外処理', [CONNECTION_FILE]: '接続方式' }
})

Given(literal('一時のリポに `actions/workflows/pecot-review.yml` がある'), function (this: RequirementsWorld) {
  this.workflows = ['pecot-review']
})

Given(literal('`libs/actions/features/pecot-review.feature` の Feature の名前が `pecot-review` で、その Rule に要件の識別子がある'), function (this: RequirementsWorld) {
  site(this, { 'libs/actions/features/pecot-review.feature': ['pecot-review', [{ tag: '@req-pecot-review-001', rule: REVIEW_RULE }]] })
})

Given(literal('一時のリポの `actions/workflows/` に、`pecot-board-sync.yml` と `pecot-github-ops.yml` がある'), function (this: RequirementsWorld) {
  this.workflows = ['pecot-board-sync', 'pecot-github-ops']
})

Given(literal('同じディレクトリに、`pecot-handoff.yml` と `pecot-review.yml` がある'), function (this: RequirementsWorld) {
  this.workflows = [...this.workflows, 'pecot-handoff', 'pecot-review']
  site(this, {})
})

// 識別子は `@req-<ファイル名>-001`、Rule の文は `<Feature の名前>の Rule` にする
function tagged(world: RequirementsWorld): void {
  const features = Object.entries(world.featureNames).map(([file, feature]): [string, [string, RuleSpec[]]] => {
    return [file, [feature, [{ tag: `@req-${path.basename(file, '.feature')}-001`, rule: `${feature}の Rule` }]]]
  })
  site(world, Object.fromEntries(features))
}

Given(literal('その Feature の Rule に、要件の識別子がある'), function (this: RequirementsWorld) {
  tagged(this)
})

Given(literal('どちらの Feature の Rule にも、要件の識別子がある'), function (this: RequirementsWorld) {
  tagged(this)
})

Given(literal('一時のリポの `libs/text-rules/features/` に、Feature の名前が `.feature の文の規則` の `.feature` があり、その Rule に要件の識別子がある'), function (this: RequirementsWorld) {
  site(this, { 'libs/text-rules/features/feature-text.feature': ['.feature の文の規則', [{ tag: '@req-feature-text-001', rule: RULE }]] }, ['libs/text-rules', 'libs/workflow-core'])
})

Given(literal('`libs/workflow-core` に `.feature` が無い'), function (this: RequirementsWorld) {
  const directory = path.join(repository(this), 'libs/workflow-core')
  assert.deepEqual(readdirSync(directory), ['project.json'])
})

Given(literal('一時のリポの `.githooks/features/` に、要件の識別子のある Rule の `.feature` がある'), function (this: RequirementsWorld) {
  site(this, { '.githooks/features/hooks.feature': ['hook の規則', [{ tag: '@req-hooks-001', rule: RULE }]] }, ['.githooks'])
})

function build(world: RequirementsWorld, documentString: string): void {
  world.command = runDocumentString(documentString, {
    FIXTURE: repository(world),
    REQUIREMENTS: world.requirementsJson,
    SOURCE: world.sourceDirectory,
    OUTPUT: world.outputDirectory,
  })
}

When(literal('開発者が、テストレポートを公開している側のサイトとして定義書のサイトを作成する'), function (this: RequirementsWorld, documentString: string) {
  build(this, documentString)
})

Given(literal('開発者が、一時のリポからドキュメントサイトを作成している'), function (this: RequirementsWorld, documentString: string) {
  build(this, documentString)
  succeeded(this)
})

When(literal('利用者が、作成したサイトの「開発者向け」のページを開く'), function (this: RequirementsWorld, documentString: string) {
  this.openedPage = documentString.trim()
})

When(literal('利用者が、作成したサイトのリファレンスのページを開く'), function (this: RequirementsWorld, documentString: string) {
  this.openedPage = documentString.trim()
})

When(literal('開発者が定義書のサイトを作成する'), function (this: RequirementsWorld, documentString: string) {
  build(this, documentString)
})

When(literal('開発者が、テストレポートの無い側（PR 版）として定義書のサイトを作成する'), function (this: RequirementsWorld, documentString: string) {
  build(this, documentString)
})

Then(literal('aws_s3_ls のページの「機能要件」の表に、`test-report/index.html?tags=%40req-a-001` へのリンクの `req-001` と、Rule の文の行がある'), function (this: RequirementsWorld) {
  const found = table(this, S3_PAGE)
  assert.deepEqual(firstRow(found), { number: 'req-001', href: REPORT_LINK, rule: true })
})

Then(literal('その表の列は、「ID」と「要件」だけになっている'), function (this: RequirementsWorld) {
  const heads = table(this, S3_PAGE).matchAll(/<th[^>]*><p>([^<]*)</gu).map(match => match[1]).toArray()
  assert.deepEqual(heads, ['ID', '要件'])
})

Then(literal('その表の前に、「ID のリンクから、テストの結果を確認できます。」と表示する'), function (this: RequirementsWorld) {
  const [before] = page(this, S3_PAGE).split(/<table[^>]*iface-requirements/u, 1)
  assert.ok(before?.includes('ID のリンクから、テストの結果を確認できます。'), '表の前に、リンクの説明が無い')
})

Then(literal('そのページに、「ID のリンクから、テストの結果を確認できます。」と表示しない'), function (this: RequirementsWorld) {
  assert.equal(page(this, S3_PAGE).includes('ID のリンクから、テストの結果を確認できます。'), false)
})

Then(literal('その表に、定義書の振る舞いの項目の行は無い'), function (this: RequirementsWorld) {
  const found = table(this, S3_PAGE)
  assert.doesNotMatch(found, /PT-AWS-S3-LS-\d+/u)
})

Then(literal('github ops の Action のページの「機能要件」の表に、テストレポートへのリンクの `req-001` と、Rule の文の行がある'), function (this: RequirementsWorld) {
  const found = table(this, OPS_PAGE)
  assert.deepEqual(firstRow(found), { number: 'req-001', href: REPORT_LINK, rule: true })
  assert.doesNotMatch(found, /PA-GITHUB-OPS-\d+/u)
})

Then(literal('pecot-tools の共通仕様のページの「機能要件」の表に `req-a-001` の行があり、pecot-actions の共通仕様のページの表に `req-a-002` の行がある'), function (this: RequirementsWorld) {
  const tools = table(this, TOOLS_COMMON)
  const actions = table(this, ACTIONS_COMMON)
  assert.deepEqual({ tools: tools.includes('req-a-001'), actions: actions.includes('req-a-002') }, { tools: true, actions: true })
  assert.doesNotMatch(tools, /PT-COMMON-\d+/u)
})

Then(literal('サイトの作成が成功する'), function (this: RequirementsWorld) {
  succeeded(this)
})

Then(literal('そのツールのページと製品の共通仕様のページに、「機能要件」の見出しと表が無い'), function (this: RequirementsWorld) {
  const found = [S3_PAGE, TOOLS_COMMON].map((relative) => {
    const html = page(this, relative)
    return { relative, heading: /<h2[^>]*>機能要件/u.test(html), table: requirementsTable(html) !== undefined }
  })
  assert.deepEqual(found, [S3_PAGE, TOOLS_COMMON].map(relative => ({ relative, heading: false, table: false })))
})

Then(literal('どのページの「機能要件」の表にも `req-a-001` は出ない'), function (this: RequirementsWorld) {
  const shown = htmlFiles(this.outputDirectory).filter(name => requirementsTable(readFileSync(path.join(this.outputDirectory, name), 'utf8'))?.includes('req-a-001') === true)
  assert.deepEqual(shown, [])
})

// ページの h2 の見出し kind の節の、見出し（h3）ごとの表。表が無い見出しは空文字にする
function featureTables(world: RequirementsWorld, relative = TOOLS_COMMON, kind = '機能要件'): Readonly<Record<string, string>> {
  const sections = page(world, relative).split(/<h2[^>]*>/u).slice(1)
  const parts = sections.find(section => section.startsWith(`${kind}<`))?.split(/<h3[^>]*>/u).slice(1) ?? []
  return Object.fromEntries(parts.map(part => [/^[^<]*/u.exec(part)?.[0] ?? '', requirementsTable(part) ?? '']))
}

function rowIds(table: string): readonly string[] {
  return table.matchAll(/<tr[^>]*id="(req-[^"]+)"/gu).map(match => match[1] ?? '').toArray()
}

Then(literal('pecot-tools の共通仕様のページの「機能要件」に `例外処理` の見出しがあり、その下の表に、その Rule の行がある'), function (this: RequirementsWorld) {
  const found = featureTables(this)['例外処理']
  assert.deepEqual(
    { heading: found !== undefined, ids: rowIds(found ?? ''), rule: found?.includes('例外処理の Rule') === true },
    { heading: true, ids: ['req-exception-handling-001'], rule: true },
  )
})

Then(literal('pecot-tools の共通仕様のページの「機能要件」に、`例外処理` と `接続方式` の見出しがある'), function (this: RequirementsWorld) {
  const headings = new Set(Object.keys(featureTables(this)))
  assert.deepEqual(headings, new Set(['例外処理', '接続方式']))
})

Then(literal('それぞれの見出しの下の表に、その Feature の Rule の行だけがある'), function (this: RequirementsWorld) {
  const found = Object.fromEntries(Object.entries(featureTables(this)).map(([name, table]) => [name, rowIds(table)]))
  assert.deepEqual(found, { 例外処理: ['req-exception-handling-001'], 接続方式: ['req-connection-001'] })
})

Then(literal('aws_s3_ls のページの「機能要件」の表に、リンクの無い `req-001` と Rule の文の行があり、`requirements.json` を読む印が無い'), function (this: RequirementsWorld) {
  const found = table(this, S3_PAGE)
  assert.deepEqual(
    { ...firstRow(found), marker: page(this, S3_PAGE).includes('data-requirements-url') },
    { number: 'req-001', href: undefined, rule: true, marker: false },
  )
})

function workflowPage(name: string): string {
  return `_generated/pecot-actions-workflows/${name}.html`
}

Then(literal('pecot-review のページの「機能要件」の表に、その要件の行がある'), function (this: RequirementsWorld) {
  const found = table(this, workflowPage('pecot-review'))
  assert.deepEqual({ ids: rowIds(found), rule: found.includes(REVIEW_RULE) }, { ids: ['req-pecot-review-001'], rule: true })
})

Then(literal('pecot-actions の共通仕様のページに、`pecot-review` の見出しと、その要件の行が無い'), function (this: RequirementsWorld) {
  const html = page(this, ACTIONS_COMMON)
  assert.deepEqual(
    { heading: /<h\d[^>]*>pecot-review/u.test(html), row: html.includes('req-pecot-review-001') },
    { heading: false, row: false },
  )
})

Then(literal('題が `pecot-board-sync`・`pecot-github-ops`・`pecot-handoff`・`pecot-review` の 4 つのページがある'), function (this: RequirementsWorld) {
  succeeded(this)
  const titles = WORKFLOWS.map(name => /<h1[^>]*>([^<]*)/u.exec(page(this, workflowPage(name)))?.[1])
  assert.deepEqual(titles, WORKFLOWS)
})

Then(literal('各ページに、`pecot-review.yml` のようなワークフローのファイル名が表示される'), function (this: RequirementsWorld) {
  const missing = WORKFLOWS.filter(name => !page(this, workflowPage(name)).includes(`>${name}.yml<`))
  assert.deepEqual(missing, [])
})

Then(literal('pecot-actions の「ワークフロー」のページに、4 つのページへのリンクがある'), function (this: RequirementsWorld) {
  const html = page(this, WORKFLOWS_INDEX)
  assert.match(html, /<h1[^>]*>ワークフロー</u)
  const tables = html.match(/<table[\s\S]*?<\/table>/gu)?.join('') ?? ''
  const missing = WORKFLOWS.filter(name => !tables.includes(`href="../../${workflowPage(name)}"`))
  assert.deepEqual(missing, [])
})

// 開いたページの本文の一覧（toctree）にある、ページの名前
function listedPages(world: RequirementsWorld): readonly string[] {
  const list = /<div class="toctree-wrapper[\s\S]*?<\/div>/u.exec(page(world, world.openedPage))?.[0] ?? ''
  return list.matchAll(/href="([^"#]+)\.html"/gu).map(match => path.basename(match[1] ?? '')).toArray()
}

Then(literal('本文の一覧に、text-rules のページへのリンクがある'), function (this: RequirementsWorld) {
  assert.deepEqual(listedPages(this), ['text-rules'])
})

Then(literal('本文の一覧に、pecot-tools のページへのリンクがある'), function (this: RequirementsWorld) {
  assert.ok(listedPages(this).includes('pecot-tools'))
})

Then(literal('本文の一覧に、text-rules のページへのリンクは無い'), function (this: RequirementsWorld) {
  assert.ok(!listedPages(this).includes('text-rules'))
})

Then(literal('text-rules のページの「機能要件」に `.feature の文の規則` の見出しがあり、その下の表に、その Rule の文と、テストレポートへのリンクがある'), function (this: RequirementsWorld) {
  const found = featureTables(this, TEXT_RULES_PAGE)['.feature の文の規則']
  assert.ok(found !== undefined, '`.feature の文の規則` の見出しが無い')
  const missing = [RULE, 'href="../../test-report/index.html?tags=%40req-feature-text-001"'].filter(word => !found.includes(word))
  assert.deepEqual(missing, [])
})

Then(literal('本文の一覧に、要件の無い workflow-core は無い'), function (this: RequirementsWorld) {
  assert.ok(!listedPages(this).includes('workflow-core'))
})

Then(literal('本文の一覧に、githooks のページへのリンクがある'), function (this: RequirementsWorld) {
  assert.deepEqual(listedPages(this), ['githooks'])
})

Then(literal('githooks のページの「機能要件」の表に、その Rule の文がある'), function (this: RequirementsWorld) {
  assert.ok(table(this, GITHOOKS_PAGE).includes(RULE))
})

Given(literal('pecot-tools に、Feature の名前が `外部インタフェース` の要件と、`信頼性` の要件がある'), function (this: RequirementsWorld) {
  site(this, {
    'plugins/pecot-tools/features/external-interface.feature': ['外部インタフェース', [{ tag: '@req-external-interface-001', rule: RULE }]],
    'plugins/pecot-tools/features/reliability.feature': ['信頼性', [{ tag: '@req-reliability-001', rule: RULE }]],
  })
})

Given(literal('text-rules に、Feature の名前が `.feature の文の規則` の要件と、`性能` の要件がある'), function (this: RequirementsWorld) {
  site(this, {
    'libs/text-rules/features/feature-text.feature': ['.feature の文の規則', [{ tag: '@req-feature-text-001', rule: RULE }]],
    'libs/text-rules/features/performance.feature': ['性能', [{ tag: '@req-performance-001', rule: RULE }]],
  }, ['libs/text-rules'])
})

Given(literal('pecot-visual の共通仕様のページに表示する要件が、Feature の名前が `性能` の要件だけになっている'), function (this: RequirementsWorld) {
  site(this, { 'plugins/pecot-visual/features/performance.feature': ['性能', [{ tag: '@req-performance-001', rule: RULE }]] })
  addVisual(this)
})

When(literal('利用者が、ドキュメントサイトの pecot-tools の共通仕様のページを開く'), function (this: RequirementsWorld, documentString: string) {
  build(this, documentString)
  this.openedPage = TOOLS_COMMON
})

When(literal('利用者が、ドキュメントサイトの「開発者向け」にある text-rules のページを開く'), function (this: RequirementsWorld, documentString: string) {
  build(this, documentString)
  this.openedPage = TEXT_RULES_PAGE
})

When(literal('利用者が、ドキュメントサイトの pecot-visual の共通仕様のページを開く'), function (this: RequirementsWorld, documentString: string) {
  build(this, documentString)
  this.openedPage = VISUAL_COMMON
})

// 見出し kind の下の Feature ごとの、表の行の識別子
function openedRows(world: RequirementsWorld, kind: string): Readonly<Record<string, readonly string[]>> {
  succeeded(world)
  const tables = Object.entries(featureTables(world, world.openedPage, kind))
  return Object.fromEntries(tables.map(([name, table]) => [name, rowIds(table)]))
}

Then(literal('「機能要件」の見出しの下に、`外部インタフェース` の見出しと要件の表がある'), function (this: RequirementsWorld) {
  assert.deepEqual(openedRows(this, '機能要件')['外部インタフェース'], ['req-external-interface-001'])
})

Then(literal('「機能要件」の見出しの下に、`.feature の文の規則` の見出しと要件の表がある'), function (this: RequirementsWorld) {
  assert.deepEqual(openedRows(this, '機能要件')['.feature の文の規則'], ['req-feature-text-001'])
})

Then(literal('「非機能要件」の見出しの下に、`信頼性` の見出しと要件の表がある'), function (this: RequirementsWorld) {
  assert.deepEqual(openedRows(this, '非機能要件'), { 信頼性: ['req-reliability-001'] })
})

Then(literal('「非機能要件」の見出しの下に、`性能` の見出しと要件の表がある'), function (this: RequirementsWorld) {
  assert.deepEqual(openedRows(this, '非機能要件'), { 性能: ['req-performance-001'] })
})

Then(literal('「機能要件」の見出しの下に、`信頼性` の見出しは無い'), function (this: RequirementsWorld) {
  assert.equal(openedRows(this, '機能要件')['信頼性'], undefined)
})

Then(literal('「機能要件」の見出しは無い'), function (this: RequirementsWorld) {
  assert.doesNotMatch(page(this, this.openedPage), /<h2[^>]*>機能要件/u)
})
