import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import path from 'node:path'

import { AfterAll, Given, Then, When } from '@cucumber/cucumber'
import { Stage, Status } from 'allure-js-commons'
import type { TestResult } from 'allure-js-commons'

import { browser } from './browser.js'
import { literal, REPO_ROOT, temporaryDirectory } from './world.js'
import type { RequirementsWorld } from './world.js'

const GENERATE = path.join(REPO_ROOT, 'libs/ci/src/test_report/generate.py')
// generate.py の main() を、一時のディレクトリの root と report-lanes.json で呼び出す。公開するレポートと同じ処理で作成する
const GENERATE_LOCAL = [
  'import runpy, sys',
  'from pathlib import Path',
  'script, root, lanes, output = sys.argv[1:]',
  'main = runpy.run_path(script)["main"]',
  'sys.exit(main(["generate.py", "--local", "--output", output], root=Path(root), lanes_path=Path(lanes)))',
].join('\n')
const RESULTS = 'sample/test-results/test/allure-results'
// 要件の ID と、テストの tag になる識別子。片方の識別子が、もう片方の識別子に前方一致する
const TAGS: Readonly<Record<string, string>> = { 'REQ-100': '@req-a-100', 'REQ-1000': '@req-a-1000' }
const UNTAGGED = 'tag の無いテスト'
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

interface Report {
  readonly directory: string
  readonly server: Server
  readonly origin: string
  // テストレポートの元にした、テストの名前
  readonly tests: readonly string[]
}

const state: { report?: Report } = {}

function testName(tag: string): string {
  return `tag が ${tag} のテスト`
}

// シナリオのテストが残す結果と同じく、tag のラベルを持つ結果
function result(index: number, name: string, tag: string | undefined): TestResult {
  const start = 1_700_000_000_000 + index * 1000
  return {
    uuid: `00000000-0000-4000-8000-00000000000${String(index)}`,
    historyId: `sample-history-${String(index)}`,
    testCaseId: `sample-case-${String(index)}`,
    name,
    fullName: `features/sample.feature#${name}`,
    status: Status.PASSED,
    statusDetails: {},
    stage: Stage.FINISHED,
    steps: [],
    attachments: [],
    parameters: [],
    start,
    stop: start + 10,
    labels: [
      { name: 'project', value: 'sample' },
      { name: 'lane', value: 'test' },
      { name: 'epic', value: 'sample' },
      { name: 'feature', value: 'sample' },
      { name: 'story', value: tag ?? 'features/sample.feature' },
      { name: 'suite', value: 'sample.feature' },
      ...(tag === undefined ? [] : [{ name: 'tag', value: tag }]),
    ],
    links: [],
  }
}

async function respond(directory: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname)
  const file = path.join(directory, pathname)
  if (!file.startsWith(`${directory}${path.sep}`)) {
    response.writeHead(404).end()
    return
  }
  try {
    const body = await readFile(file)
    response.writeHead(200, { 'content-type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body)
  }
  catch {
    response.writeHead(404).end()
  }
}

// レポートはデータを fetch で読み取るので、file:// でなく HTTP で配信する
async function serve(directory: string): Promise<{ server: Server, origin: string }> {
  const server = createServer((request, response) => {
    void respond(directory, request, response)
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert.ok(address !== null && typeof address !== 'string', 'サーバのポートを取得できない')
  return { server, origin: `http://127.0.0.1:${String(address.port)}` }
}

async function buildReport(): Promise<Report> {
  const directory = temporaryDirectory()
  const results = path.join(directory, RESULTS)
  mkdirSync(results, { recursive: true })
  const tests = [...Object.values(TAGS).map(tag => ({ tag, name: testName(tag) })), { tag: undefined, name: UNTAGGED }]
  for (const [index, { tag, name }] of tests.entries()) {
    const content = result(index, name, tag)
    writeFileSync(path.join(results, `${content.uuid}-result.json`), JSON.stringify(content))
  }
  const lanes = path.join(directory, 'report-lanes.json')
  writeFileSync(lanes, JSON.stringify([{ project: 'sample', target: 'test', results: RESULTS }]))
  const output = path.join(directory, 'report')
  execFileSync('python3', ['-c', GENERATE_LOCAL, GENERATE, directory, lanes, output], { cwd: REPO_ROOT, stdio: ['ignore', 'inherit', 'inherit'] })
  return { directory, tests: tests.map(({ name }) => name), ...await serve(output) }
}

AfterAll(async () => {
  if (state.report === undefined) return
  const { server, directory } = state.report
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve()
    })
  })
  rmSync(directory, { recursive: true, force: true })
})

function tagOf(label: string): string {
  const tag = TAGS[label]
  assert.ok(tag, `${label} の識別子が無い`)
  return tag
}

// テストレポートは、シナリオをまたいで 1 回だけ作成する
async function assertReported(name: string): Promise<void> {
  state.report ??= await buildReport()
  assert.ok(state.report.tests.includes(name), `テストレポートに ${name} が無い`)
}

Given(/^テストレポートに、要件 `(REQ-\d+)` のテストがある$/u, async function (label: string) {
  await assertReported(testName(tagOf(label)))
})

Given(literal('テストレポートに、どの要件のテストでもないテストがある'), async function () {
  await assertReported(UNTAGGED)
})

When(/^利用者が、要件 `(REQ-\d+)` のテストの結果を開く$/u, async function (this: RequirementsWorld, label: string) {
  assert.ok(state.report, 'Given の step が実行されていない')
  const chromium = await browser()
  const tab = await chromium.newPage({ viewport: { width: 1280, height: 720 } })
  await tab.goto(`${state.report.origin}/index.html?tags=${encodeURIComponent(tagOf(label))}`)
  await tab.getByTestId('tree-section').first().waitFor()
  // 一覧は 1 段目だけを開いて表示される。すべて開いてから、テストの名前を読み取る
  await tab.getByTestId('collapse-all-button').click()
  await tab.getByTestId('tree-leaf-title').first().waitFor()
  this.reportTitles = await tab.getByTestId('tree-leaf-title').allTextContents()
  this.attach(await tab.screenshot({ fullPage: true, animations: 'disabled' }), 'image/png')
  await tab.close()
})

Then(/^テストの一覧に、要件 `(REQ-\d+)` のテストだけが表示される$/u, function (this: RequirementsWorld, label: string) {
  assert.deepEqual(this.reportTitles, [testName(tagOf(label))])
})
