/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはテストの一時ディレクトリ配下のみ */
// スキルの scripts/ にあるスクリプトを、一時ディレクトリで実際に動かして結果を確かめる。
// あわせて、スキルの本文がスクリプトを埋め込まず、在るファイルを指していることを確かめる。
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import { createServer as createHttpServer, type Server } from 'node:http'
import { createServer } from 'node:net'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { attachOutput, attachText, readOutput } from '../../../../../libs/interface-spec/src/vitest/attach.js'
import { createGitRepository, gitEnvironment, gitForTest } from '../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { makeTemporaryDirectory, writeTree } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { pluginRoot, readDocuments, readPluginFile } from './_helpers/documents.js'
import { explains } from '../_helpers/explains.js'
import { step, stepSync } from '../_helpers/step.js'

function scriptPath(relative: string): string {
  return path.join(pluginRoot, relative)
}

function runScript(relative: string, cwd: string) {
  const result = spawnSync(process.execPath, [scriptPath(relative)], { cwd, encoding: 'utf8' })
  attachOutput(`node ${relative}`, result.status ?? undefined, result.stdout, result.stderr)
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

describe('スキルの本文とスクリプトのファイル', () => {
  it.for([
    { skill: 'skills/w-onboarding/SKILL.md', script: 'scripts/detect-sibling-config.cjs' },
    { skill: 'skills/w-onboarding/SKILL.md', script: 'scripts/board-url.cjs' },
    { skill: 'skills/w-pr/SKILL.md', script: 'scripts/serve-preview.cjs' },
    { skill: 'skills/w-pr/SKILL.md', script: 'scripts/wait-pr.cjs' },
    { skill: 'skills/w-pr/SKILL.md', script: 'scripts/push-ops-files.cjs' },
    { skill: 'skills/w-pr/SKILL.md', script: 'scripts/fetch-render.cjs' },
  ])('$skill は、base directory の $script を node で実行するよう書き、そのファイルが存在する', async ({ skill, script }) => {
    await explains(`スキルの本文とスクリプトの対応のテストです。\`${skill}\` に \`node <このスキルの base directory>/${script}\` の記述があり、そのスクリプトのファイルが存在することを確認します。`)
    const text = await step('SKILL.md を読む', () => readPluginFile(skill))
    await step('実行の記述とスクリプトのファイルを確かめる', () => {
      expect(text).toContain(`node <このスキルの base directory>/${script}`)
      const file = path.join(pluginRoot, path.dirname(skill), script)
      expect(existsSync(file)).toBe(true)
    })
  })

  it('スキルとエージェントの本文に、node で実行するスクリプトを埋め込まない', async () => {
    await explains('スキルとエージェントの本文のテストです。`node --eval` や `node -p` などで、スクリプトを本文に直接書いた記述が含まれないことを確認します。')
    const embedded = await step('スキル・エージェントの本文から、埋め込みの記述を探す', () => readDocuments()
      .filter(({ text }) => /node (?:--input-type|--eval|-[ep] |- <<)/u.test(text))
      .map(({ file }) => file))
    await step('埋め込みが無いことを確かめる', () => {
      expect(embedded).toStrictEqual([])
    })
  })
})

function repositoryWith(files: Readonly<Record<string, string>>): string {
  const directory = makeTemporaryDirectory()
  writeTree(directory, files)
  return directory
}

describe('w-onboarding Step 4 のボード URL の取得', () => {
  const script = 'skills/w-onboarding/scripts/board-url.cjs'
  const url = 'https://github.com/orgs/pecotcraft/projects/1'

  it('相対パスの .active から、ボード URL を 1 行で出力する', async () => {
    await explains('`board-url.cjs` のテストです。`.active` に相対パスが書かれている場合に、設定ファイルの `board_url` を 1 行で標準出力に出力し、終了コード 0 で終了することを確認します。')
    const directory = stepSync('相対パスの .active と設定ファイルを用意する', () => repositoryWith({
      '.pecot/config/projects/.active': 'p.json\n',
      '.pecot/config/projects/p.json': JSON.stringify({ project: { board_url: url } }),
    }))
    const result = await step('board-url.cjs を動かす', () => runScript(script, directory))
    await step('相対パスの .active から、ボード URL を 1 行で出力することを確かめる', () => {
      expect(result).toMatchObject({ status: 0, stdout: `${url}\n` })
    })
  })

  it('絶対パスの .active でも、ボード URL を 1 行で出力する', async () => {
    await explains('`board-url.cjs` のテストです。`.active` に絶対パスが書かれている場合でも、設定ファイルの `board_url` を 1 行で出力し、終了コード 0 で終了することを確認します。')
    const directory = stepSync('絶対パスの .active と設定ファイルを用意する', () => {
      const created = repositoryWith({ '.pecot/config/projects/p.json': JSON.stringify({ project: { board_url: url } }) })
      writeTree(created, { '.pecot/config/projects/.active': `${path.join(created, '.pecot/config/projects/p.json')}\n` })
      return created
    })
    const result = await step('board-url.cjs を動かす', () => runScript(script, directory))
    await step('絶対パスの .active でも、ボード URL を 1 行で出力することを確かめる', () => {
      expect(result).toMatchObject({ status: 0, stdout: `${url}\n` })
    })
  })

  it('board_url が存在しないと、終了コード 1 で止まる', async () => {
    await explains('`board-url.cjs` のテストです。設定ファイルに `board_url` が存在しない場合は、何も出力せず、終了コード 1 で終了することを確認します。')
    const directory = stepSync('board_url の無い設定ファイルを用意する', () => repositoryWith({
      '.pecot/config/projects/.active': 'p.json\n',
      '.pecot/config/projects/p.json': JSON.stringify({ project: {} }),
    }))
    const result = await step('board-url.cjs を動かす', () => runScript(script, directory))
    await step('board_url が存在しないと、終了コード 1 で止まることを確かめる', () => {
      expect(result.status).toBe(1)
      expect(result.stdout).toBe('')
    })
  })

  it('.active が存在しないと、終了コード 1 で止まる', async () => {
    await explains('`board-url.cjs` のテストです。`.active` のファイルが存在しない場合に、何も出力せず、終了コード 1 で終了することを確認します。')
    const directory = stepSync('.active の無い空のリポを用意する', () => repositoryWith({}))
    const result = await step('board-url.cjs を動かす', () => runScript(script, directory))
    await step('.active が存在しないと、終了コード 1 で止まることを確かめる', () => {
      expect(result.status).toBe(1)
      expect(result.stdout).toBe('')
    })
  })
})

function git(cwd: string, ...arguments_: readonly string[]): void {
  const result = spawnSync('git', arguments_, { cwd, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr)
}

// 親ディレクトリの下に、origin を持つ cur と、設定を持つ兄弟を置く。
function layout(origin: string, siblings: Readonly<Record<string, string>>): { parent: string, current: string } {
  const parent = makeTemporaryDirectory()
  const current = path.join(parent, 'cur')
  mkdirSync(current)
  git(current, 'init', '-q')
  git(current, 'remote', 'add', 'origin', origin)
  for (const [name, content] of Object.entries(siblings)) {
    writeTree(parent, { [`${name}/.pecot/config/projects/p.json`]: content })
  }
  return { parent, current }
}

async function sleep(milliseconds: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds)
  })
}

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      probe.close(() => {
        resolve(port)
      })
    })
  })
}

async function waitUntilServing(port: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await fetch(`http://127.0.0.1:${String(port)}/`)
      return
    }
    catch {
      await sleep(100)
    }
  }
  throw new Error('配信が立ちませんでした')
}

describe('w-onboarding の兄弟リポの検出', () => {
  const script = 'skills/w-onboarding/scripts/detect-sibling-config.cjs'

  const mine = JSON.stringify({ host: 'github.com', owner: 'pecotcraft' })
  const other = JSON.stringify({ host: 'github.com', owner: 'other' })
  const https = 'https://github.com/pecotcraft/cur.git'

  it('一致する設定ファイルが 1 件だと、MATCH の行でそのパスを出力する', async () => {
    await explains('`detect-sibling-config.cjs` のテストです。同じ owner の設定ファイルを持つ兄弟のリポジトリが 1 件だけの場合に、`MATCH: ` に続けてそのパスを出力することを確認します。')
    const { current } = stepSync('兄弟リポの配置を用意する', () => layout(https, { a: mine, b: other }))
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('一致する設定ファイルが 1 件だと、MATCH の行でそのパスを出力することを確かめる', () => {
      expect(result).toMatchObject({
        status: 0,
        stdout: 'MATCH: ../a/.pecot/config/projects/p.json\n',
      })
    })
  })

  it('一致する設定ファイルが 2 件だと、複数見つかった旨と 2 行のパスを出力する', async () => {
    await explains('`detect-sibling-config.cjs` のテストです。同じ owner の設定ファイルを持つ兄弟のリポジトリが 2 件の場合に、複数見つかった旨のメッセージと、2 行のパスを出力することを確認します。')
    const { current } = stepSync('兄弟リポの配置を用意する', () => layout(https, { a: mine, b: mine }))
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('一致する設定ファイルが 2 件だと、複数見つかった旨と 2 行のパスを出力することを確かめる', () => {
      expect(result.stdout).toBe(
        '複数見つかりました（AskUserQuestion で選択）:\n'
        + '  ../a/.pecot/config/projects/p.json\n'
        + '  ../b/.pecot/config/projects/p.json\n',
      )
    })
  })

  it('一致する設定ファイルが存在しないと、見つからなかった旨を出力する', async () => {
    await explains('`detect-sibling-config.cjs` のテストです。同じ owner の設定ファイルを持つ兄弟のリポジトリが存在しない場合に、見つからなかった旨のメッセージを出力し、終了コード 0 で終了することを確認します。')
    const { current } = stepSync('兄弟リポの配置を用意する', () => layout(https, { b: other }))
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('一致する設定ファイルが存在しないと、見つからなかった旨を出力することを確かめる', () => {
      expect(result).toMatchObject({
        status: 0,
        stdout: '兄弟リポに一致する設定ファイルが見つかりませんでした\n',
      })
    })
  })

  it('ssh 形式の origin でも、一致する設定ファイルを 1 件と数える', async () => {
    await explains('`detect-sibling-config.cjs` のテストです。`origin` が `git@github.com:pecotcraft/cur.git` の形でも、同じ owner の兄弟のリポジトリを 1 件検出することを確認します。')
    const { current } = stepSync('兄弟リポの配置を用意する', () => layout('git@github.com:pecotcraft/cur.git', { a: mine }))
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('ssh 形式の origin でも、一致する設定ファイルを 1 件と数えることを確かめる', () => {
      expect(result.stdout).toBe('MATCH: ../a/.pecot/config/projects/p.json\n')
    })
  })

  it.for([
    'user@github.com:pecotcraft/cur.git',
    'ssh://git@github.com/pecotcraft/cur.git',
    'https://user:tok@github.com:8443/pecotcraft/cur.git',
    'git://github.com/pecotcraft/cur.git',
    'https://github.com/pecotcraft/cur/',
  ])('origin が %s でも、一致する設定ファイルを 1 件と数える', async (origin) => {
    await explains(`\`detect-sibling-config.cjs\` の \`origin\` の形式のテストです。\`origin\` が \`${origin}\` の場合でも、同じ owner の兄弟のリポジトリを 1 件検出することを確認します。`)
    const { current } = stepSync('兄弟リポの配置を用意する', () => layout(origin, { a: mine }))
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('標準出力を比べる', () => {
      expect(result.stdout).toBe('MATCH: ../a/.pecot/config/projects/p.json\n')
    })
  })

  it('別名の origin では、host が別名になり、一致する設定ファイルが存在しなくなる', async () => {
    await explains('`detect-sibling-config.cjs` のテストです。`origin` が `gh-alias:pecotcraft/cur.git` の別名の場合に、host が別名として扱われ、見つからなかった旨を出力することを確認します。')
    const { current } = stepSync('兄弟リポの配置を用意する', () => layout('gh-alias:pecotcraft/cur.git', { a: mine }))
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('別名の origin では、host が別名になり、一致する設定ファイルが存在しなくなることを確かめる', () => {
      expect(result.stdout).toBe('兄弟リポに一致する設定ファイルが見つかりませんでした\n')
    })
  })

  it('シンボリックリンクの兄弟リポジトリも、一致する設定ファイルとして数える', async () => {
    await explains('`detect-sibling-config.cjs` のテストです。兄弟のディレクトリがシンボリックリンクの場合でも、そのリンク先の設定ファイルを検出することを確認します。')
    const { current } = stepSync('シンボリックリンクの兄弟リポを用意する', () => {
      const { parent, current: created } = layout(https, {})
      const outer = makeTemporaryDirectory()
      writeTree(outer, { '.pecot/config/projects/p.json': mine })
      symlinkSync(outer, path.join(parent, 'lnk'))
      return { current: created }
    })
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('シンボリックリンクの兄弟リポジトリも、一致する設定ファイルとして数えることを確かめる', () => {
      expect(result.stdout).toBe('MATCH: ../lnk/.pecot/config/projects/p.json\n')
    })
  })

  it('解析できない JSON は、一致する設定ファイルの数に入れない', async () => {
    await explains('`detect-sibling-config.cjs` のテストです。JSON として解析できない設定ファイルが兄弟にあっても、一致の件数に入れず、正しい設定ファイルだけを検出することを確認します。')
    const { current } = stepSync('兄弟リポの配置を用意する', () => layout(https, { a: mine, broken: '{"host":' }))
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('解析できない JSON は、一致する設定ファイルの数に入れないことを確かめる', () => {
      expect(result.stdout).toBe('MATCH: ../a/.pecot/config/projects/p.json\n')
    })
  })

  it.for(['foo', 'git@github.com:~pecotcraft/cur.git', 'C:/pecotcraft/cur.git'])('origin が %s だと、解析できない旨の ERROR の行を出力して終了コード 1 で止まる', async (origin) => {
    await explains(`\`detect-sibling-config.cjs\` のテストです。\`origin\` が \`${origin}\` のように解析できない形式の場合に、\`ERROR: origin URL を解析できませんでした\` を出力し、終了コード 1 で終了することを確認します。`)
    const { current } = stepSync('兄弟リポの配置を用意する', () => layout(origin, { a: mine }))
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('終了コードと標準出力を比べる', () => {
      expect(result).toMatchObject({
        status: 1,
        stdout: `ERROR: origin URL を解析できませんでした: ${origin}\n`,
      })
    })
  })

  it('origin が存在しないと、取得できない旨の ERROR の行を出力して終了コード 1 で止まる', async () => {
    await explains('`detect-sibling-config.cjs` のテストです。リポジトリに `origin` が存在しない場合は、`ERROR: origin URL を取得できませんでした` を出力し、終了コード 1 で終了することを確認します。')
    const current = stepSync('origin の無いリポを用意する', () => {
      const created = makeTemporaryDirectory()
      git(created, 'init', '-q')
      return created
    })
    const result = await step('detect-sibling-config.cjs を動かす', () => runScript(script, current))
    await step('origin が存在しないと、取得できない旨の ERROR の行を出力して終了コード 1 で止まることを確かめる', () => {
      expect(result).toMatchObject({
        status: 1,
        stdout: 'ERROR: origin URL を取得できませんでした\n',
      })
    })
  })
})

// 状態・型・本文を、判定の前に添付する。
async function get(port: number, requestPath: string): Promise<{ status: number, contentType: string | null, body: string }> {
  const response = await fetch(`http://127.0.0.1:${String(port)}${requestPath}`)
  const body = await response.text()
  const contentType = response.headers.get('content-type')
  attachText(`GET ${requestPath} の応答`, `${String(response.status)}\ncontent-type: ${contentType ?? ''}\n\n${body}`, '.txt')
  return { status: response.status, contentType, body }
}

describe('w-pr のプレビューの配信', () => {
  const script = scriptPath('skills/w-pr/scripts/serve-preview.cjs')
  let server: ChildProcess | undefined

  afterEach(() => {
    if (server?.pid !== undefined) {
      try {
        process.kill(-server.pid)
      }
      catch {
        // すでに止まっている
      }
    }
    server = undefined
  })

  async function serve(): Promise<number> {
    const repository = makeTemporaryDirectory()
    writeTree(repository, { '.pecot/work/399/index.html': '<!doctype html><p>日本語</p>\n', 'secret.txt': 'x' })
    const port = await freePort()
    server = spawn(process.execPath, [script, '.pecot/work/399', String(port)], { cwd: repository, detached: true, stdio: 'ignore' })
    await waitUntilServing(port)
    return port
  }

  it('.html のファイルには、text/html の Content-Type で 200 を返す', async () => {
    await explains('`serve-preview.cjs` のテストです。`.html` のファイルを要求すると、ステータス 200 と `text/html` の Content-Type で、日本語の本文を返すことを確認します。')
    const port = await step('プレビューの配信を起動する', serve)
    const response = await step('/index.html を要求する', () => get(port, '/index.html'))
    await step('状態・Content-Type・本文を比べる', () => {
      expect(response.status).toBe(200)
      expect(response.contentType).toContain('text/html')
      expect(response.body).toContain('日本語')
    })
  })

  it('..%2f で配信の起点の外を指定すると、403 を返す', async () => {
    await explains('`serve-preview.cjs` のテストです。`..%2f` を使って配信するディレクトリの外のファイルを要求すると、ステータス 403 を返すことを確認します。')
    const port = await step('プレビューの配信を起動する', serve)
    const response = await step('配信の起点の外のファイルを要求する', () => get(port, '/..%2f..%2f..%2fsecret.txt'))
    await step('..%2f で配信の起点の外を指定すると、403 を返すことを確かめる', () => {
      expect(response.status).toBe(403)
    })
  })

  it('存在しないパスには、404 を返す', async () => {
    await explains('`serve-preview.cjs` のテストです。存在しないパスを要求すると、ステータス 404 を返すことを確認します。')
    const port = await step('プレビューの配信を起動する', serve)
    const response = await step('存在しないパスを要求する', () => get(port, '/nope.html'))
    await step('存在しないパスには、404 を返すことを確かめる', () => {
      expect(response.status).toBe(404)
    })
  })

  it('配信を止めると、接続を受け付けなくなる', async () => {
    await explains('`serve-preview.cjs` のテストです。起動したプロセスを止めた後に同じポートへ接続すると、接続に失敗することを確認します。')
    const port = await step('プレビューの配信を起動する', serve)
    await step('配信のプロセスを止める', async () => {
      if (server?.pid !== undefined) process.kill(-server.pid)
      await sleep(300)
    })
    await step('同じポートへの接続が失敗することを確かめる', async () => {
      await expect(fetch(`http://127.0.0.1:${String(port)}/index.html`)).rejects.toThrow()
    })
  })

  it.for(['70000', '-1', 'abc'])('port が %s だと、配信を立てられない旨を出力して終了コード 1 で止まる', async (port) => {
    await explains(`\`serve-preview.cjs\` のポートの検証のテストです。ポートに \`${port}\` を指定すると、0〜65535 の整数ではない旨を標準エラーに出力し、終了コード 1 で終了することを確認します。`)
    const repository = stepSync('配信するディレクトリを用意する', () => {
      const created = makeTemporaryDirectory()
      writeTree(created, { '.pecot/work/399/index.html': '<p>x</p>\n' })
      return created
    })
    const result = await step('serve-preview.cjs を動かす', () => {
      const spawned = spawnSync(process.execPath, [script, '.pecot/work/399', port], { cwd: repository, encoding: 'utf8' })
      attachOutput(`node serve-preview.cjs .pecot/work/399 ${port}`, spawned.status ?? undefined, spawned.stdout, spawned.stderr)
      return spawned
    })
    await step('終了コードと標準エラーを比べる', () => {
      expect(result.status).toBe(1)
      expect(result.stderr).toBe(`配信を立てられません: port が 0〜65535 の整数ではありません（${port}）\n`)
    })
  })
})

interface Round {
  readonly pull?: Readonly<Record<string, unknown>>
  readonly timeline?: readonly unknown[]
  readonly checkRuns?: readonly unknown[]
  readonly statuses?: readonly unknown[]
  readonly rules?: readonly unknown[] | 'forbidden'
  readonly protection?: unknown
}

const ACTIONS_APP = 15_368

function run(name: string, conclusion = 'success', app = ACTIONS_APP) {
  return conclusion === 'running' ? { name, status: 'in_progress', app: { id: app } } : { name, status: 'completed', conclusion, app: { id: app } }
}

function ci(conclusion: string): Round {
  return { checkRuns: [run('ci-result', conclusion)] }
}

function required(...checks: readonly (string | Readonly<{ context: string, integration_id: number }>)[]) {
  return [{ type: 'required_status_checks', parameters: { required_status_checks: checks.map(check => typeof check === 'string' ? { context: check } : check) } }]
}

const added = { event: 'added_to_merge_queue' }
const removed = { event: 'removed_from_merge_queue' }
const merged: Round = { pull: { state: 'closed', merged: true } }

function parseArguments(line: string): readonly string[] {
  const parsed: unknown = JSON.parse(line)
  return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string') : []
}

describe('w-pr の CI とマージの待ち受け', () => {
  const script = scriptPath('skills/w-pr/scripts/wait-pr.cjs')
  const url = 'https://github.com/pecotcraft/pecot-sandbox/pull/12'
  const fakeGh = readFileSync(path.join(import.meta.dirname, 'fixtures/fake-gh.mjs'), 'utf8')

  function waitPr(responses: readonly (Round | 'fail')[], arguments_: readonly string[] = ['merge', url, '0.05', '2']) {
    const bin = stepSync('偽の gh と応答を用意する', () => {
      const directory = makeTemporaryDirectory()
      writeTree(directory, { 'gh': `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/fake-gh.mjs" "$@"\n`, 'fake-gh.mjs': fakeGh, 'responses.json': JSON.stringify(responses) })
      chmodSync(path.join(directory, 'gh'), 0o755)
      return directory
    })
    return stepSync('wait-pr.cjs を動かす', () => {
      const result = spawnSync(process.execPath, [script, ...arguments_], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}` },
      })
      attachOutput(`node wait-pr.cjs ${arguments_.join(' ')}`, result.status ?? undefined, result.stdout, result.stderr)
      const log = path.join(bin, 'calls.log')
      const calls = existsSync(log) ? readOutput(log).trim().split('\n').map(line => parseArguments(line)) : []
      const rounds = calls.filter(call => call.at(-1)?.includes('/timeline') === true).length
      return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls, rounds }
    })
  }

  it.for([
    { name: 'マージされた', responses: [merged], word: 'MERGED' },
    { name: 'マージされずに閉じられた', responses: [{ pull: { state: 'closed', merged: false } }], word: 'CLOSED' },
    { name: 'base とコンフリクトした', responses: [{ pull: { mergeable: false } }], word: 'CONFLICTING' },
    { name: 'merge queue から外れて開いたまま', responses: [{ timeline: [added] }, { timeline: [added, removed] }], word: 'DEQUEUED' },
    { name: 'CI が通った後で失敗した', responses: [ci('success'), ci('failure')], word: 'CI_FAILED' },
  ])('merge の待ちで、PR が $name なら、$word を 1 行出力して終了コード 0 で終了する', async ({ name, responses, word }) => {
    await explains(`\`wait-pr.cjs\` の merge の待ちのテストです。PR が「${name}」の状態の場合は、\`${word}\` を 1 行出力し、標準エラーには何も出力せず、終了コード 0 で終了することを確認します。`)
    const result = waitPr(responses)
    stepSync('出力を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: `${word}\n`, stderr: '' })
    })
  })

  it.for([
    { name: 'CI が通った', responses: [ci('running'), ci('success')], word: 'CI_PASSED' },
    { name: 'CI が落ちた', responses: [ci('running'), ci('failure')], word: 'CI_FAILED' },
    { name: 'commit status がエラーで終わった', responses: [{ statuses: [{ context: 'build', state: 'error' }] }], word: 'CI_FAILED' },
    { name: 'check run が取り消された', responses: [ci('cancelled')], word: 'CI_FAILED' },
    { name: 'check run が時間切れになった', responses: [ci('timed_out')], word: 'CI_FAILED' },
    { name: 'check run が skipped・neutral・success だけで終わった', responses: [{ checkRuns: [run('a', 'skipped'), run('b', 'neutral'), run('c')] }], word: 'CI_PASSED' },
    { name: 'CI の実行中に base とコンフリクトした', responses: [ci('running'), { ...ci('running'), pull: { mergeable: false } }], word: 'CONFLICTING' },
    { name: 'コンフリクトと CI の失敗が同時に起きた', responses: [{ ...ci('failure'), pull: { mergeable: false } }], word: 'CONFLICTING' },
    { name: 'CI の結果より先にマージされた', responses: [ci('running'), merged], word: 'MERGED' },
    { name: '3 回続けて CI が 1 つも無い', responses: [{}], word: 'NO_CHECKS' },
  ])('ci の待ちで、$name なら、$word を 1 行出力して終了コード 0 で終了する', async ({ name, responses, word }) => {
    await explains(`\`wait-pr.cjs\` の ci の待ちのテストです。「${name}」場合は、\`${word}\` を 1 行出力し、標準エラーには何も出力せず、終了コード 0 で終了することを確認します。`)
    const result = waitPr(responses, ['ci', url, '0.05', '2'])
    stepSync('出力を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: `${word}\n`, stderr: '' })
    })
  })

  it('ci の待ちで、CI の無い回が続いても、途中で CI が現れたら数え直す', async () => {
    await explains('`wait-pr.cjs` の ci の待ちのテストです。CI の無い回が 2 回続いた後に CI が現れると、CI の無い回を数え直し、`NO_CHECKS` を出さずに CI の結果を待つことを確認します。')
    const result = waitPr([{}, {}, ci('running'), {}, ci('success')], ['ci', url, '0.05', '2'])
    stepSync('出力と読んだ回数を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'CI_PASSED\n' })
      expect(result.rounds).toBe(5)
    })
  })

  it('ci の待ちで、報告の無い必須チェックがある間は待ち続け、そろったら CI_PASSED を出力する', async () => {
    await explains('`wait-pr.cjs` の ci の待ちのテストです。必須チェックの一部だけが通った回では何も出力せず、すべての報告がそろった回で `CI_PASSED` を出力することを確認します。')
    const rules = required('ci-result', 'version-plan')
    const result = waitPr([{ ...ci('success'), rules }, { checkRuns: [run('ci-result'), run('version-plan')] }], ['ci', url, '0.05', '2'])
    stepSync('出力と読んだ回数を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'CI_PASSED\n' })
      expect(result.rounds).toBe(2)
    })
  })

  it('ci の待ちで、CI が 0 件でも必須チェックがある回は、3 回続いても NO_CHECKS を出力しない', async () => {
    await explains('`wait-pr.cjs` の ci の待ちのテストです。check run と commit status が 0 件で、必須チェックのある回が続く場合は、`NO_CHECKS` を出さずに CI の報告を待つことを確認します。')
    const result = waitPr([{ rules: required('ci-result') }, {}, {}, {}, ci('success')], ['ci', url, '0.05', '2'])
    stepSync('出力と読んだ回数を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'CI_PASSED\n' })
      expect(result.rounds).toBe(5)
    })
  })

  it('ci の待ちで、必須チェックの App と違う App の check run は、報告済みとしない', async () => {
    await explains('`wait-pr.cjs` の ci の待ちのテストです。必須チェックに `integration_id` がある場合に、同じ名前でも別の App の check run では待ち続けることを確認します。')
    const rules = required({ context: 'ci-result', integration_id: ACTIONS_APP })
    const result = waitPr([{ checkRuns: [run('ci-result', 'success', 999)], rules }, ci('success')], ['ci', url, '0.05', '2'])
    stepSync('出力と読んだ回数を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'CI_PASSED\n' })
      expect(result.rounds).toBe(2)
    })
  })

  it('ci の待ちで、ruleset の API が 403 でも、branch protection の必須チェックで待つ', async () => {
    await explains('`wait-pr.cjs` の ci の待ちのテストです。`rules/branches` が 403 を返す場合に、失敗とせず、branch protection の必須チェックがそろうまで待つことを確認します。')
    const protection = { required_status_checks: { enforcement_level: 'non_admins', contexts: ['build'], checks: [] } }
    const result = waitPr([{ ...ci('success'), rules: 'forbidden', protection }, { checkRuns: [run('ci-result'), run('build')] }], ['ci', url, '0.05', '2'])
    stepSync('出力と読んだ回数を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'CI_PASSED\n', stderr: '' })
      expect(result.rounds).toBe(2)
    })
  })

  it('ci の待ちで、PR の base が変わると、新しい base の必須チェックを読み直す', async () => {
    await explains('`wait-pr.cjs` の ci の待ちのテストです。途中で PR の base が変わった場合に、新しい base の必須チェックを読み、その報告がそろうまで待つことを確認します。')
    const result = waitPr([
      { ...ci('running'), rules: required('ci-result') },
      { ...ci('success'), pull: { base: { ref: 'feat/parent' } }, rules: required('ci-result', 'extra') },
      { checkRuns: [run('ci-result'), run('extra')], pull: { base: { ref: 'feat/parent' } } },
    ], ['ci', url, '0.05', '2'])
    stepSync('出力と読んだ base を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'CI_PASSED\n' })
      expect(result.rounds).toBe(3)
      expect(result.calls.map(call => call.at(-1))).toEqual(expect.arrayContaining(['repos/pecotcraft/pecot-sandbox/rules/branches/main', 'repos/pecotcraft/pecot-sandbox/rules/branches/feat/parent']))
    })
  })

  it.for([
    { name: 'check run が 100 件を超える', responses: [{ checkRuns: [...Array.from({ length: 150 }, (_, index) => run(`job-${String(index)}`)), run('last', 'failure')] }] },
    { name: 'commit status が 30 件を超える', responses: [{ statuses: [...Array.from({ length: 40 }, (_, index) => ({ context: `s-${String(index)}`, state: 'success' })), { context: 'last', state: 'failure' }] }] },
  ])('ci の待ちで、$name ときも、全ページを読んで最後のページの失敗を拾う', async ({ name, responses }) => {
    await explains(`\`wait-pr.cjs\` のページ送りのテストです。${name}場合に、最後のページにある失敗を読み、\`CI_FAILED\` を出力することを確認します。`)
    const result = waitPr(responses, ['ci', url, '0.05', '2'])
    stepSync('出力を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'CI_FAILED\n', stderr: '' })
    })
  })

  it('merge の待ちで、queue に入って外れたのが 1 回の間隔の中でも、DEQUEUED を出力する', async () => {
    await explains('`wait-pr.cjs` の merge の待ちのテストです。前の回に無かった queue への出入りの出来事が、次の回でまとめて現れた場合は、`DEQUEUED` を出力することを確認します。')
    const result = waitPr([{ timeline: [] }, { timeline: [added, removed] }])
    stepSync('出力を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'DEQUEUED\n' })
    })
  })

  it('merge の待ちで、待ち始める前に queue から外れていても、DEQUEUED を出力しない', async () => {
    await explains('`wait-pr.cjs` の merge の待ちのテストです。最初に読んだ回で既に外れの出来事がある場合は、それを外れとせず、マージされた時点で `MERGED` を出力することを確認します。')
    const result = waitPr([{ timeline: [added, removed] }, { timeline: [added, removed] }, merged])
    stepSync('出力を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'MERGED\n' })
    })
  })

  it('merge の待ちで、queue から外れた後に入れ直されると、DEQUEUED を出力せずに待ち続ける', async () => {
    await explains('`wait-pr.cjs` の merge の待ちのテストです。外れの出来事の後に queue へ入れ直す出来事がある場合は、外れとせずに待ち、マージで `MERGED` を出力することを確認します。')
    const requeued = { timeline: [added, removed, added] }
    const result = waitPr([{ timeline: [added] }, requeued, requeued, merged])
    stepSync('出力と読んだ回数を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'MERGED\n' })
      expect(result.rounds).toBe(4)
    })
  })

  it('merge の待ちで、最初の回の読み取りに失敗すると、次に読めた回の外れの数を基準にする', async () => {
    await explains('`wait-pr.cjs` の merge の待ちのテストです。最初の回の `gh` が失敗した場合に、次に読めた回にある外れの出来事を外れとせず、`MERGED` を出力することを確認します。')
    const result = waitPr(['fail', { timeline: [added, removed] }, { timeline: [added, removed] }, merged])
    stepSync('出力を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'MERGED\n', stderr: '' })
    })
  })

  it('merge の待ちで、マージに続いて queue から外れた出来事が足されても、MERGED を出力する', async () => {
    await explains('`wait-pr.cjs` の merge の待ちのテストです。マージの後で timeline へ外れの出来事が足された場合も、`DEQUEUED` ではなく `MERGED` を出力することを確認します。')
    const result = waitPr([{ timeline: [added] }, { ...merged, timeline: [added, { event: 'merged' }, removed] }])
    stepSync('出力を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'MERGED\n' })
    })
  })

  it('merge の待ちでは、CI が通っても、CI が無くても抜けずに待ち続ける', async () => {
    await explains('`wait-pr.cjs` の merge の待ちのテストです。CI が通った回や CI の無い回では何も出力せず、マージされた時点で `MERGED` を出力することを確認します。')
    const result = waitPr([{}, {}, {}, ci('success'), merged])
    stepSync('出力と読んだ回数を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'MERGED\n' })
      expect(result.rounds).toBe(5)
    })
  })

  it('PR が開いたまま待ち時間の上限に達すると、TIMEOUT を出力して終了コード 0 で終了する', async () => {
    await explains('`wait-pr.cjs` のテストです。PR が開いたまま待ち時間の上限に達した場合は、`TIMEOUT` を出力し、終了コード 0 で終了することを確認します。')
    const result = waitPr([ci('running')], ['ci', url, '0.05', '0.3'])
    stepSync('出力と読んだ回数を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'TIMEOUT\n' })
      expect(result.rounds).toBeGreaterThan(1)
    })
  })

  it('PR の URL のホスト・owner・repo・番号を指定して、GraphQL を使わずに REST で状態と CI を取得する', async () => {
    await explains('`wait-pr.cjs` の `gh` の呼び出しのテストです。PR の URL のホストを指定し、timeline・PR・check run・commit status・必須チェックを REST で読み、GraphQL を呼ばないことを確認します。')
    const result = waitPr([ci('success')], ['ci', url, '0.05', '2'])
    stepSync('呼び出しの引数を比べる', () => {
      const repository = 'repos/pecotcraft/pecot-sandbox'
      expect(result.calls).toEqual(expect.arrayContaining([
        ['api', '--hostname', 'github.com', '--paginate', '--slurp', `${repository}/issues/12/timeline?per_page=100`],
        ['api', '--hostname', 'github.com', `${repository}/pulls/12`],
        ['api', '--hostname', 'github.com', '--paginate', '--slurp', `${repository}/commits/abc123/check-runs?filter=latest&per_page=100`],
        ['api', '--hostname', 'github.com', '--paginate', '--slurp', `${repository}/commits/abc123/status?per_page=100`],
        ['api', '--hostname', 'github.com', `${repository}/rules/branches/main`],
        ['api', '--hostname', 'github.com', `${repository}/branches/main`],
      ]))
      expect(result.calls.flat()).not.toContain('graphql')
    })
  })

  it('gh が 1 回失敗しても、状態を取得し直して続ける', async () => {
    await explains('`wait-pr.cjs` のテストです。`gh` の呼び出しが 1 回失敗しても、取得し直して続け、マージされた場合に `MERGED` を出力することを確認します。')
    const result = waitPr(['fail', merged])
    stepSync('出力を比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: 'MERGED\n' })
    })
  })

  it('gh が 3 回続けて失敗すると、理由を標準エラーに出力して終了コード 1 で止まる', async () => {
    await explains('`wait-pr.cjs` のテストです。`gh` の呼び出しが 3 回続けて失敗した場合に、失敗の理由を標準エラーに出力し、終了コード 1 で終了することを確認します。')
    const result = waitPr(['fail'])
    stepSync('出力と呼び出しの回数を比べる', () => {
      expect(result).toMatchObject({ status: 1, stdout: '', stderr: '待ち受けを続けられません: HTTP 502\n' })
      expect(result.calls).toHaveLength(3)
    })
  })

  it.for([
    { name: '待ち方が無い', arguments_: [], message: '待ち方が ci でも merge でもありません（）' },
    { name: '待ち方の代わりに URL', arguments_: [url], message: `待ち方が ci でも merge でもありません（${url}）` },
    { name: '間隔が 0', arguments_: ['merge', url, '0'], message: '間隔が正の数ではありません（0）' },
    { name: '上限が数でない', arguments_: ['ci', url, '1', 'abc'], message: '上限が正の数ではありません（abc）' },
    { name: 'URL が PR を指さない', arguments_: ['merge', 'https://github.com/pecotcraft/pecot-sandbox/issues/12'], message: 'PR の URL ではありません（https://github.com/pecotcraft/pecot-sandbox/issues/12）' },
  ])('$name だと、gh を呼ばずに終了コード 1 で止まる', async ({ name, arguments_, message }) => {
    await explains(`\`wait-pr.cjs\` の引数の検証のテストです。「${name}」の場合に、\`gh\` を呼ばず、「${message}」を標準エラーに出力して、終了コード 1 で終了することを確認します。`)
    const result = waitPr([{}], arguments_)
    stepSync('出力を比べる', () => {
      expect(result).toMatchObject({ status: 1, stdout: '', stderr: `待ち受けを続けられません: ${message}\n`, calls: [] })
    })
  })
})

// origin を手元の bare リポにし、commit 済みのファイル・index だけの変更・未追跡の画像を置く。
function prepareAttach(images: Readonly<Record<string, string>>): { origin: string, repository: string } {
  return stepSync('origin と作業のリポを用意する', () => {
    const origin = makeTemporaryDirectory('pecot-origin-')
    gitForTest(origin, ['init', '-q', '--bare'])
    const repository = createGitRepository({ 'README.md': 'x\n' })
    gitForTest(repository, ['remote', 'add', 'origin', origin])
    writeTree(repository, { 'README.md': 'changed\n', 'staged.txt': 'staged\n', ...images })
    gitForTest(repository, ['add', 'staged.txt'])
    return { origin, repository }
  })
}

function snapshot(repository: string): { head: string, index: string, status: string } {
  return stepSync('作業ツリー・index・HEAD を読む', () => ({
    head: gitForTest(repository, ['rev-parse', 'HEAD']),
    index: gitForTest(repository, ['write-tree']),
    status: gitForTest(repository, ['status', '--porcelain', '--untracked-files=all']),
  }))
}

function temporaryIndexes(repository: string): readonly string[] {
  return readdirSync(path.join(repository, '.git')).filter(name => /^pecot-(?:attach|render)-/u.test(name))
}

describe('w-pr の github-ops に渡すファイルの一時ブランチへの送信', () => {
  const script = scriptPath('skills/w-pr/scripts/push-ops-files.cjs')
  const png = '\u{89}PNG\r\n\u{1A}\nfake'

  async function pushOpsFiles(repository: string, arguments_: readonly string[]) {
    return await step('push-ops-files.cjs を動かす', () => {
      const result = spawnSync(process.execPath, [script, ...arguments_], { cwd: repository, encoding: 'utf8', env: gitEnvironment() })
      attachOutput(`node push-ops-files.cjs ${arguments_.join(' ')}`, result.status ?? undefined, result.stdout, result.stderr)
      return { status: result.status, stdout: result.stdout, stderr: result.stderr }
    })
  }

  it.for([
    { operation: 'pr-attach', prefix: 'pecot-attach', files: { '.playwright-mcp/a.png': png, 'shots/b.png': 'b' }, names: ['a.png', 'b.png'] },
    { operation: 'markdown-render', prefix: 'pecot-render', files: { '.pecot/work/915/a.md': '# a\n', 'notes/b.md': '- b\n' }, names: ['a.md', 'b.md'] },
  ])('$operation では、渡したファイルだけを持ち親の無い commit を $prefix/<ID> へ送り、ID とブランチ名を 2 行で出力する', async ({ operation, prefix, files, names }) => {
    await explains(`\`push-ops-files.cjs\` の \`${operation}\` のテストです。2 つのファイルの名前だけを持ち親の無い commit が、origin の \`${prefix}/\` のブランチに入ることを確認します。メッセージが \`${operation} <ID> [skip ci]\` であることも確認します。`)
    const { origin, repository } = prepareAttach(files)
    const result = await pushOpsFiles(repository, [operation, ...Object.keys(files)])
    const id = stepSync('標準出力を比べる', () => {
      expect(result).toMatchObject({ status: 0, stderr: '' })
      const match = /^id=([0-9a-z]{8})\nbranch=(\S+)\n$/u.exec(result.stdout)
      expect(match?.[2]).toBe(`${prefix}/${match?.[1] ?? ''}`)
      return match?.[1] ?? ''
    })
    const branch = `refs/heads/${prefix}/${id}`
    stepSync('origin のブランチの tree・親・メッセージを比べる', () => {
      expect(gitForTest(origin, ['for-each-ref', '--format=%(refname)'])).toBe(`${branch}\n`)
      expect(gitForTest(origin, ['ls-tree', '--format=%(objectmode) %(objecttype) %(path)', branch])).toBe(names.map(name => `100644 blob ${name}\n`).join(''))
      expect(gitForTest(origin, ['cat-file', 'blob', `${branch}:${names[0] ?? ''}`])).toBe(Object.values(files)[0])
      expect(gitForTest(origin, ['rev-list', '--parents', '-n', '1', branch]).trim().split(' ')).toHaveLength(1)
      expect(gitForTest(origin, ['log', '-1', '--format=%B', branch]).trim()).toBe(`${operation} ${id} [skip ci]`)
    })
  })

  it('.gitattributes で画像に text の属性が付いていても、改行を変えずに元のバイト列のまま送る', async () => {
    await explains('`push-ops-files.cjs` のテストです。`.gitattributes` が `*.png` を `text` にしている場合に、CRLF を含む画像が LF に変換されず、元のバイト列のまま origin のブランチに入ることを確認します。')
    const { origin, repository } = prepareAttach({ '.gitattributes': '*.png text\n', 'a.png': png })
    const result = await pushOpsFiles(repository, ['pr-attach', 'a.png'])
    stepSync('origin のブランチの画像のバイト列を比べる', () => {
      expect(result.status).toBe(0)
      const branch = /^branch=(\S+)$/mu.exec(result.stdout)?.[1] ?? ''
      expect(gitForTest(origin, ['cat-file', 'blob', `refs/heads/${branch}:a.png`])).toBe(png)
    })
  })

  it.for([
    { operation: 'pr-attach', file: '.playwright-mcp/a.png' },
    { operation: 'markdown-render', file: '.pecot/work/915/a.md' },
  ])('$operation でファイルを送っても、作業ツリー・index・HEAD を変えず、一時の index と remote-tracking のブランチを残さない', async ({ operation, file }) => {
    await explains(`\`push-ops-files.cjs\` の \`${operation}\` のテストです。送信の前後で \`git status\`・\`git write-tree\`・\`HEAD\` の結果が変わらないことを確認します。git dir の一時の index のファイルと、\`refs/remotes/origin/\` の参照が存在しないことを確認します。`)
    const { repository } = prepareAttach({ [file]: png })
    const before = snapshot(repository)
    const result = await pushOpsFiles(repository, [operation, file])
    stepSync('前後の状態を比べる', () => {
      expect(result.status).toBe(0)
      expect(snapshot(repository)).toStrictEqual(before)
      expect(temporaryIndexes(repository)).toStrictEqual([])
      expect(gitForTest(repository, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/'])).toBe('')
    })
  })

  it.for([
    { name: '同じ名前のファイルが 2 つある', arguments_: ['pr-attach', 'a/shot.png', 'b/shot.png'], message: '同じ名前のファイルが 2 つあります（a/shot.png・b/shot.png）' },
    { name: '存在しないパスがある', arguments_: ['pr-attach', 'a/shot.png', 'missing.png'], message: 'ファイルではありません（missing.png）' },
    { name: 'ファイルのパスが無い', arguments_: ['markdown-render'], message: 'ファイルのパスがありません' },
    { name: 'markdown-render に .md でないファイルがある', arguments_: ['markdown-render', 'a/shot.md', 'a/shot.png'], message: 'markdown-render に渡せるのは .md のファイルだけです（a/shot.png）' },
    { name: 'operation が無い', arguments_: [], message: 'operation が pr-attach でも markdown-render でもありません（）' },
    { name: 'operation が github-ops の別の operation', arguments_: ['pr-merge', 'a/shot.png'], message: 'operation が pr-attach でも markdown-render でもありません（pr-merge）' },
    { name: 'operation の代わりにファイルのパス', arguments_: ['a/shot.png'], message: 'operation が pr-attach でも markdown-render でもありません（a/shot.png）' },
  ])('$name と、何も送らずに終了コード 1 で止まる', async ({ name, arguments_, message }) => {
    await explains(`\`push-ops-files.cjs\` の引数の検証のテストです。「${name}」の場合に、origin にブランチを作らず、「${message}」を標準エラーに出力して、終了コード 1 で終了することを確認します。`)
    const { origin, repository } = prepareAttach({ 'a/shot.png': png, 'b/shot.png': png, 'a/shot.md': '# a\n' })
    const result = await pushOpsFiles(repository, arguments_)
    stepSync('終了コード・標準エラー・origin のブランチを比べる', () => {
      expect(result).toMatchObject({ status: 1, stdout: '', stderr: `ファイルを送れません: ${message}\n` })
      expect(gitForTest(origin, ['for-each-ref'])).toBe('')
    })
  })

  it('origin へ送れないと、git の理由を標準エラーに出力し、一時の index を残さずに終了コード 1 で止まる', async () => {
    await explains('`push-ops-files.cjs` のテストです。`origin` が存在しない場合に、`git push` の失敗を標準エラーに出力し、git dir に一時の index を残さずに終了コード 1 で終了することを確認します。')
    const repository = createGitRepository()
    writeTree(repository, { 'a.png': png })
    const result = await pushOpsFiles(repository, ['pr-attach', 'a.png'])
    stepSync('終了コード・標準エラー・git dir を比べる', () => {
      expect(result).toMatchObject({ status: 1, stdout: '' })
      expect(result.stderr).toMatch(/^ファイルを送れません: git push が失敗しました: /u)
      expect(temporaryIndexes(repository)).toStrictEqual([])
    })
  })
})

// markdown-render が積んだ形の commit を、origin の pecot-render/<ID> に置く。
function prepareRender(files: Readonly<Record<string, string>>): { repository: string, branch: string, sha: string } {
  return stepSync('origin の描画のブランチと作業のリポを用意する', () => {
    const origin = makeTemporaryDirectory('pecot-origin-')
    gitForTest(origin, ['init', '-q', '--bare'])
    const rendered = createGitRepository(files)
    const branch = 'pecot-render/abcd1234'
    gitForTest(rendered, ['push', '-q', origin, `HEAD:refs/heads/${branch}`])
    const repository = createGitRepository({ 'README.md': 'x\n' })
    gitForTest(repository, ['remote', 'add', 'origin', origin])
    writeTree(repository, { 'README.md': 'changed\n', 'staged.txt': 'staged\n' })
    gitForTest(repository, ['add', 'staged.txt'])
    return { repository, branch, sha: gitForTest(rendered, ['rev-parse', 'HEAD']).trim() }
  })
}

describe('w-pr の描いた Markdown の取り出し', () => {
  const script = scriptPath('skills/w-pr/scripts/fetch-render.cjs')
  const css = readFileSync(path.join(import.meta.dirname, 'fixtures/github-markdown-light.css'), 'utf8')
  const html = '<h1>見出し</h1>\n<table>\n<thead>\n<tr>\n<th>a</th>\n</tr>\n</thead>\n</table>\n'
  let server: Server | undefined

  afterEach(async () => {
    const running = server
    server = undefined
    if (running !== undefined) await new Promise(resolve => running.close(resolve))
  })

  async function serveCss(body: string): Promise<string> {
    return await step('CSS の配信を立てる', async () => {
      const started = createHttpServer((_request, response) => {
        response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(body)
      })
      server = started
      await new Promise<void>((resolve) => {
        started.listen(0, '127.0.0.1', resolve)
      })
      const address = started.address()
      return `http://127.0.0.1:${String(typeof address === 'object' && address !== null ? address.port : 0)}/github-markdown-light.css`
    })
  }

  // CSS の配信が同じプロセスにあるので、spawnSync でなく spawn で動かす。
  async function fetchRender(repository: string, arguments_: readonly string[], cssUrl: string) {
    return await step('fetch-render.cjs を動かす', async () => {
      // nx のレーンは NO_COLOR と FORCE_COLOR を両方渡し、fetch を使う node はその警告を標準エラーに出すので、FORCE_COLOR を外す
      const environment: Record<string, string | undefined> = { ...gitEnvironment(), FORCE_COLOR: undefined, PECOT_RENDER_CSS_URL: cssUrl }
      const child = spawn(process.execPath, [script, ...arguments_], { cwd: repository, env: environment })
      let stdout = ''
      let stderr = ''
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        stdout += chunk
      })
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        stderr += chunk
      })
      const status = await new Promise<number | null>((resolve) => {
        child.on('close', resolve)
      })
      attachOutput(`node fetch-render.cjs ${arguments_.join(' ')}`, status ?? undefined, stdout, stderr)
      return { status, stdout, stderr }
    })
  }

  function expectedPage(name: string, body: string): string {
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name}</title>
<style>
${css.trimEnd()}
.markdown-body {
  box-sizing: border-box;
  min-width: 200px;
  max-width: 980px;
  margin: 0 auto;
  padding: 45px;
}

@media (max-width: 767px) {
  .markdown-body {
    padding: 15px;
  }
}
</style>
</head>
<body>
<article class="markdown-body">${body}</article>
</body>
</html>
`
  }

  it('描いた HTML を github-markdown-css で包んだページを書き出す先に書き、そのパスを 1 行ずつ出力する', async () => {
    await explains('`fetch-render.cjs` のテストです。`.md` と対の `.html` を持つ commit を渡した場合に、CSS を埋め込んで `article` で包んだページを `.html` ごとに書き、そのパスを標準出力に出力することを確認します。')
    const { repository, branch, sha } = prepareRender({ 'a.md': '# 見出し\n', 'a.html': html, 'b.md': '- b\n', 'b.html': '<ul>\n<li>b</li>\n</ul>\n' })
    const result = await fetchRender(repository, [branch, sha, '.pecot/work/915'], await serveCss(css))
    stepSync('標準出力と書いたページを比べる', () => {
      expect(result).toMatchObject({ status: 0, stdout: '.pecot/work/915/a.html\n.pecot/work/915/b.html\n', stderr: '' })
      expect(readdirSync(path.join(repository, '.pecot/work/915'))).toStrictEqual(['a.html', 'b.html'])
      expect(readOutput(path.join(repository, '.pecot/work/915/a.html'))).toBe(expectedPage('a.html', html))
      expect(readOutput(path.join(repository, '.pecot/work/915/b.html'))).toBe(expectedPage('b.html', '<ul>\n<li>b</li>\n</ul>\n'))
    })
  })

  it('取り出しても、作業ツリー・index・HEAD を変えず、remote-tracking のブランチを作らない', async () => {
    await explains('`fetch-render.cjs` のテストです。リポの外へ書き出したときの前後で、`git status`・`git write-tree`・`HEAD` の結果が変わらず、`refs/remotes/` の参照が存在しないことを確認します。')
    const { repository, branch, sha } = prepareRender({ 'a.md': '# 見出し\n', 'a.html': html })
    const before = snapshot(repository)
    const result = await fetchRender(repository, [branch, sha, makeTemporaryDirectory()], await serveCss(css))
    stepSync('前後の状態と参照を比べる', () => {
      expect(result.status).toBe(0)
      expect(snapshot(repository)).toStrictEqual(before)
      expect(gitForTest(repository, ['for-each-ref', '--format=%(refname)'])).toBe('refs/heads/main\n')
    })
  })

  it.for([
    { name: 'ブランチの先頭が result の sha と違う', files: { 'a.md': '# a\n', 'a.html': html }, message: `pecot-render/abcd1234 の先頭が result の sha と違います（<sha>・${'0'.repeat(40)}）`, sha: '0'.repeat(40) },
    { name: '.md と対の .html が無い', files: { 'a.md': '# a\n', 'a.html': html, 'b.md': '- b\n' }, message: '描いた HTML がありません（b.html）', sha: undefined },
    { name: 'commit に .md が無い', files: { 'a.html': html }, message: 'pecot-render/abcd1234 の commit に .md がありません', sha: undefined },
  ])('$name と、何も書かずに終了コード 1 で止まる', async ({ name, files, message, sha }) => {
    await explains(`\`fetch-render.cjs\` の commit の検証のテストです。「${name}」場合に、書き出す先に何も書かず、理由を標準エラーに出力して、終了コード 1 で終了することを確認します。`)
    const prepared = prepareRender(files)
    const destination = makeTemporaryDirectory()
    const result = await fetchRender(prepared.repository, [prepared.branch, sha ?? prepared.sha, destination], await serveCss(css))
    stepSync('終了コード・標準エラー・書き出す先を比べる', () => {
      expect(result).toMatchObject({ status: 1, stdout: '', stderr: `描画を取り出せません: ${message.replace('<sha>', () => prepared.sha)}\n` })
      expect(readdirSync(destination)).toStrictEqual([])
    })
  })

  it('取った CSS の sha256 が版の固定の値と違うと、何も書かずに終了コード 1 で止まる', async () => {
    await explains('`fetch-render.cjs` のテストです。配信された CSS の sha256 がスクリプトに書いた値と違う場合に、ページを書かず、取った CSS の sha256 を標準エラーに出力して、終了コード 1 で終了することを確認します。')
    const { repository, branch, sha } = prepareRender({ 'a.md': '# a\n', 'a.html': html })
    const destination = makeTemporaryDirectory()
    const tampered = `${css}\n.markdown-body { color: red; }\n`
    const result = await fetchRender(repository, [branch, sha, destination], await serveCss(tampered))
    stepSync('終了コード・標準エラー・書き出す先を比べる', () => {
      const digest = createHash('sha256').update(tampered).digest('hex')
      expect(result).toMatchObject({ status: 1, stdout: '', stderr: `描画を取り出せません: CSS の sha256 が違います（${digest}）\n` })
      expect(readdirSync(destination)).toStrictEqual([])
    })
  })

  it.for([
    { name: 'ブランチが pecot-render/ で始まらない', arguments_: ['pecot-attach/abcd1234', 'a'.repeat(40), 'out'], message: 'ブランチが pecot-render/ で始まりません（pecot-attach/abcd1234）' },
    { name: 'sha が短い', arguments_: ['pecot-render/abcd1234', 'abc1234', 'out'], message: 'sha が commit の完全な SHA ではありません（abc1234）' },
    { name: '書き出す先が無い', arguments_: ['pecot-render/abcd1234', 'a'.repeat(40)], message: '書き出す先がありません' },
  ])('$name と、取らずに終了コード 1 で止まる', async ({ name, arguments_, message }) => {
    await explains(`\`fetch-render.cjs\` の引数の検証のテストです。「${name}」の場合に、origin から取らず、「${message}」を標準エラーに出力して、終了コード 1 で終了することを確認します。`)
    const { repository } = prepareRender({ 'a.md': '# a\n', 'a.html': html })
    const result = await fetchRender(repository, arguments_, await serveCss(css))
    stepSync('終了コード・標準エラー・FETCH_HEAD を比べる', () => {
      expect(result).toMatchObject({ status: 1, stdout: '', stderr: `描画を取り出せません: ${message}\n` })
      expect(existsSync(path.join(repository, '.git/FETCH_HEAD'))).toBe(false)
    })
  })
})
