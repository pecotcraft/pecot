import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { literal, REPO_ROOT, runDocumentString, temporaryDirectory, writeText } from './world.js'
import type { RequirementsWorld } from './world.js'

const DOCS = path.join(REPO_ROOT, 'libs/interface-spec/docs')
const RULE = 'ワークフローの Rule'
const SCENARIO = 'システムテストのシナリオ'
const PAGE = 'pecot-workflow.html'

// docs/conf.py を読み込み、要件の JSON の場所だけを差し替える Sphinx の設定。iface_root を空にして、定義書のページを作らない
function config(world: RequirementsWorld): string {
  return [
    'import runpy',
    `_ns = runpy.run_path(${JSON.stringify(path.join(DOCS, 'conf.py'))})`,
    `globals().update({k: v for k, v in _ns.items() if not k.startswith('__')})`,
    `iface_root = ${JSON.stringify(path.join(world.directory, 'empty'))}`,
    'iface_pages = False',
    `templates_path = [${JSON.stringify(path.join(DOCS, '_templates'))}]`,
    `requirements_json = ${JSON.stringify(world.requirementsJson)}`,
    '',
  ].join('\n')
}

function htmlFiles(directory: string): readonly string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.html'))
}

// Rule の文を含むページのうち、pecot-workflow の要件のページ
function workflowPage(world: RequirementsWorld, build: string): { readonly relative: string, readonly text: string } {
  const candidates = htmlFiles(world.outputDirectory).filter(name => readFileSync(path.join(world.outputDirectory, name), 'utf8').includes(RULE))
  const relative = candidates.find(name => path.basename(name) === PAGE)
  assert.ok(relative, `Rule の文を含む ${PAGE} が無い。Rule の文を含むページ: ${JSON.stringify(candidates)}。${build}`)
  return { relative, text: readFileSync(path.join(world.outputDirectory, relative), 'utf8') }
}

function buildReport(world: RequirementsWorld): string {
  return `sphinx-build の終了コード ${String(world.command?.status)}、標準エラー: ${world.command?.stderr.slice(-500) ?? ''}`
}

Given(literal('pecot-workflow の `@req-001` の要件に、システムテストのシナリオが 1 つある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  this.requirementsJson = path.join(this.directory, 'requirements.json')
  this.sourceDirectory = path.join(this.directory, 'src')
  this.outputDirectory = path.join(this.directory, 'out')
  const requirements = [{
    id: 'req-001',
    rule: RULE,
    file: 'plugins/pecot-workflow/cli/tests/features/plan.feature',
    owner: 'pecot-workflow',
    feature: '計画',
    scenarios: [{ name: SCENARIO, level: 'system', eval: false }],
  }]
  writeText(this.directory, 'requirements.json', `${JSON.stringify(requirements)}\n`)
  writeText(this.directory, 'src/index.rst', 'Sample\n======\n')
  writeText(this.directory, 'src/conf.py', config(this))
})

When(literal('開発者が、テストレポートを公開している側のサイトとして定義書のサイトを作成する'), function (this: RequirementsWorld, documentString: string) {
  this.command = runDocumentString(documentString, { SOURCE: this.sourceDirectory, OUTPUT: this.outputDirectory })
})

Then(literal('pecot-workflow の要件のページに、`req-001`・Rule の文・シナリオの名前・「システムテスト」が表示される'), function (this: RequirementsWorld) {
  assert.ok(this.command, 'When の step が実行されていない')
  assert.ok(existsSync(this.outputDirectory), `Sphinx が HTML を作らなかった: ${this.command.stderr}`)
  const { text } = workflowPage(this, buildReport(this))
  const missing = ['req-001', RULE, SCENARIO, 'システムテスト'].filter(word => !text.includes(word))
  assert.deepEqual(missing, [])
})

Then(literal('その要件に、`test-report/index.html?tags=%40req-001` へのリンクがある'), function (this: RequirementsWorld) {
  const { relative, text } = workflowPage(this, buildReport(this))
  // 側のルートからの相対。ページの深さの分だけ ../ を付ける（report_href と同じ）
  const href = `${'../'.repeat(relative.split(path.sep).length - 1)}test-report/index.html?tags=%40req-001`
  assert.ok(text.includes(`href="${href}"`), `リンク ${href} が無い`)
})
