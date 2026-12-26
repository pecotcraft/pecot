/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { installGh, literal, record, REPOSITORY, runScript, text, writeFile } from './world.ts'

const SOURCE = 'repos/pecotcraft/pecot'
const SANDBOX = 'repos/pecotcraft/pecot-sandbox'
const WORKFLOWS = '.github/workflows'
const COMMAND = 'bash libs/ci/bin/sandbox-workflows-sync.sh pecotcraft/pecot-sandbox 3'
const SHA = 'a'.repeat(40)
const TEMPLATES = ['pecot-board-sync.yml', 'pecot-github-ops.yml', 'pecot-handoff.yml', 'pecot-review.yml']

function inputs(directory: string): Record<string, unknown>[] {
  const file = path.join(directory, 'inputs.jsonl')
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(line => record(JSON.parse(line))) : []
}

// GitHub の API のテストダブルを用意する。写しの一覧は、スクリプトが main から作成した内容の sha にする
function prepare(world: CiWorld, different: readonly string[]): void {
  const sources = [
    ...TEMPLATES.map(name => `plugins/pecot-workflow/cli/workflows/${name}`),
    'libs/ci/src/sandbox-ops.yml',
  ]
  const responses: Record<string, unknown> = {
    [`${SOURCE}/commits/main`]: { sha: SHA },
    [`${SANDBOX}/git/ref/heads/main`]: { object: { sha: 'parent' } },
    [`${SANDBOX}/git/commits/parent`]: { tree: { sha: 'base-tree' } },
    [`POST ${SANDBOX}/git/blobs`]: { sha: 'blob' },
    [`POST ${SANDBOX}/git/trees`]: { sha: 'tree' },
    [`POST ${SANDBOX}/git/commits`]: { sha: 'commit' },
    [`${SANDBOX}/contents/${WORKFLOWS}?ref=main`]: [],
  }
  for (const source of sources) {
    responses[`${SOURCE}/contents/${source}?ref=${SHA}`] = readFileSync(path.join(REPOSITORY, source), 'utf8')
  }
  const directory = installGh(world, responses)
  // 写しが 1 つも無いテスト環境で 1 回実行し、スクリプトが作成する 5 つの内容を記録する
  const first = spawnSync('bash', [path.join(REPOSITORY, 'libs/ci/bin/sandbox-workflows-sync.sh'), 'pecotcraft/pecot-sandbox', '3'], {
    cwd: world.directory,
    encoding: 'utf8',
    env: { ...process.env, ...world.environment },
  })
  assert.equal(first.status, 0, first.stderr)
  const created = inputs(directory)
  const blobs = created.filter(input => input['route'] === `${SANDBOX}/git/blobs`).map(input => text(record(input['body'])['content']))
  const tree = created.find(input => input['route'] === `${SANDBOX}/git/trees`)
  const entries = record(tree?.['body'])['tree']
  assert.ok(Array.isArray(entries))
  const copies = entries.map((entry, index) => {
    const name = path.basename(text(record(entry)['path']))
    const hashed = spawnSync('git', ['hash-object', '--stdin'], { input: Buffer.from(blobs.at(index) ?? '', 'base64'), encoding: 'utf8' })
    return { name, sha: different.includes(name) ? 'different' : hashed.stdout.trim() }
  })
  responses[`${SANDBOX}/contents/${WORKFLOWS}?ref=main`] = copies
  writeFile(path.join(directory, 'api.json'), JSON.stringify(responses))
  for (const file of ['calls.log', 'inputs.jsonl']) rmSync(path.join(directory, file))
  world.values.set('COPIES', String(copies.length))
}

function calls(world: CiWorld): string[] {
  const file = path.join(world.environment['GH_DOUBLE'] ?? '', 'calls.log')
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []
}

Given('テスト環境の `pecot-review.yml` が、main から作成した内容と異なる', function (this: CiWorld) {
  prepare(this, ['pecot-review.yml'])
})

Given('テスト環境のほかの 4 つの写しが、main から作成した内容と一致している', function (this: CiWorld) {
  assert.equal(this.value('COPIES'), '5')
})

Given('テスト環境の 5 つの写しが、main から作成した内容と一致している', function (this: CiWorld) {
  prepare(this, [])
  assert.equal(this.value('COPIES'), '5')
})

const STARTS = [
  '`pecot-review.yml` のテンプレートを変更する PR が、main にマージされる',
  '開発者が `sandbox-workflows-sync.yml` を起動する',
]
for (const step of STARTS) {
  When(step, function (this: CiWorld, command: string) {
    // ワークフローの step が実行するコマンドと、doc string のコマンドが同じことを確認してから実行する
    const workflow = readFileSync(path.join(REPOSITORY, '.github/workflows/sandbox-workflows-sync.yml'), 'utf8')
    assert.ok(workflow.includes(`run: ${command.trim().replace(/^bash /, '')}`), command)
    assert.equal(command.trim(), COMMAND)
    runScript(this, command, this.directory)
  })
}

Then(literal('テスト環境の main に、`pecot-review.yml` だけを変更する commit が 1 つ作成される'), function (this: CiWorld) {
  const tree = inputs(this.environment['GH_DOUBLE'] ?? '').find(input => input['route'] === `${SANDBOX}/git/trees`)
  const entries: unknown = record(tree?.['body'])['tree']
  assert.deepEqual(
    {
      status: this.last.status,
      calls: calls(this),
      changed: Array.isArray(entries) ? entries.map(entry => record(entry)['path']) : [],
    },
    {
      status: 0,
      calls: [...['blobs', 'trees', 'commits'].map(kind => `POST ${SANDBOX}/git/${kind}`), `PATCH ${SANDBOX}/git/refs/heads/main`],
      changed: [`${WORKFLOWS}/pecot-review.yml`],
    },
    this.last.stdout + this.last.stderr,
  )
})

Then('テスト環境の main に、commit は作成されない', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, calls: calls(this) }, { status: 0, calls: [] }, this.last.stdout + this.last.stderr)
})
