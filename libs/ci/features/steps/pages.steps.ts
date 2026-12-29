/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { After, Given, Then, When } from '@cucumber/cucumber'

import { sandboxSlug } from './sandbox-github.ts'
import type { CiWorld, Run } from './world.ts'
import { commandPath, commitFile, doesGitSucceed, DOUBLES, git, literal, PEELED, record, REPOSITORY, respondGit, runScript, text, workflowStep, writeFile } from './world.ts'

const REPO = 'owner/repo'
const RUN_ID = '7'
const BUILD = '.github/workflows/pages-build.yml'
// 定義書の共通のリンク（リリース版と開発版のルート）
const BAND = ['/pecot/', '/pecot/dev/']

interface Scene {
  readonly remote: string
  readonly history: string
  readonly gh: string
}

interface State {
  openPulls: number[]
  closedPulls: number[]
  // When の run が持つ artifact の内容を作成する関数
  artifact: ((directory: string) => void) | undefined
  storeBefore: ReadonlyMap<string, string>
  deploys: number
  // Given が決める、When の run の出どころ（workflow_run の項目）
  origin: Record<string, unknown>
  // ドキュメントサイトのテストダブルのプロセス
  server: ChildProcess | undefined
  redeploys: number
  // git のテストダブルを使用するときの、main の commit。古い順に並べる
  doubledMain: readonly string[] | undefined
}

const states = new WeakMap<CiWorld, State>()

function state(world: CiWorld): State {
  const found = states.get(world) ?? { openPulls: [], closedPulls: [], artifact: undefined, storeBefore: new Map(), deploys: 0, origin: {}, server: undefined, redeploys: 0, doubledMain: undefined }
  states.set(world, found)
  return found
}

function scene(world: CiWorld): Scene {
  return { remote: path.join(world.directory, 'remote.git'), history: path.join(world.directory, 'history'), gh: path.join(world.directory, 'gh') }
}

// 保管用のブランチを持つリモートと、main に commit が 3 件ある checkout を作成する
function createScene(world: CiWorld): Scene {
  const { remote, history, gh } = scene(world)
  if (existsSync(remote)) return { remote, history, gh }
  mkdirSync(remote)
  git(remote, ['init', '-q', '--bare'])
  mkdirSync(history)
  git(history, ['init', '-q', '-b', 'main'])
  for (const name of ['C0', 'C1', 'C2']) {
    git(history, ['commit', '-q', '--allow-empty', '-m', name])
    world.values.set(name, git(history, ['rev-parse', 'HEAD']))
  }
  git(history, ['update-ref', 'refs/remotes/origin/main', 'main'])
  placeCommands(world)
  writeFile(path.join(world.directory, 'gitconfig'), `[url "${remote}"]\n\tinsteadOf = https://github.com/${REPO}.git\n`)
  return { remote, history, gh }
}

// ワークフローの step が実行するスクリプトと、gh のテストダブルを配置する
function placeCommands(world: CiWorld): void {
  symlinkSync(path.join(REPOSITORY, 'libs'), path.join(scene(world).history, 'libs'))
  const bin = world.subdirectory('gh-bin')
  symlinkSync(path.join(DOUBLES, 'gh.mjs'), path.join(bin, 'gh'))
  world.prependPath(bin)
}

// git_double.py の関数で、テストダブルの状態を作成するか読み出す
function runGitDouble(expression: string, value: unknown): unknown {
  const source = `import json, sys, git_double as double\nfrom pathlib import Path\nvalue = json.loads(sys.argv[1])\nprint(json.dumps(${expression}))`
  return JSON.parse(execFileSync('python3', ['-B', '-c', source, JSON.stringify(value)], { cwd: path.join(REPOSITORY, 'libs/ci/tests'), encoding: 'utf8' }))
}

// git の実物の代わりに、保管用のブランチの状態を保存するテストダブルを使用する
function createDoubledScene(world: CiWorld): void {
  const { remote, history } = scene(world)
  const main = ['C0', 'C1', 'C2'].map(name => name.toLowerCase().padEnd(40, '0'))
  for (const [index, commit] of main.entries()) world.values.set(`C${String(index)}`, commit)
  runGitDouble('[double.init_remote(Path(value["remote"])), double.init_history(Path(value["history"]), value["main"], [])]', { remote, history, main })
  state(world).doubledMain = main
  placeCommands(world)
  const bin = world.subdirectory('git-double')
  symlinkSync(path.join(REPOSITORY, 'libs/ci/tests/git_double.py'), path.join(bin, 'git'))
  world.prependPath(bin)
  const pending = path.join(world.directory, 'previews.json')
  writeFile(pending, '[]')
  Object.assign(world.environment, { GIT_DOUBLE_REMOTES: JSON.stringify({ [`https://github.com/${REPO}.git`]: remote }), GIT_DOUBLE_BEFORE_PUSH: pending })
}

// 次の push の直前に、別の保管が PR のプレビューを追加するようにする
function storePreviewBeforePush(world: CiWorld, number: number): void {
  const file = path.join(world.directory, 'previews.json')
  const stored: unknown = JSON.parse(readFileSync(file, 'utf8'))
  assert.ok(Array.isArray(stored))
  const pending: readonly unknown[] = stored
  writeFile(file, JSON.stringify([...pending, { [`pr/${String(number)}/index.html`]: `pr${String(number)}` }]))
}

function page(links: readonly string[]): string {
  return `<html><head></head><body>${links.map(link => `<a href="${link}">x</a>`).join('')}</body></html>`
}

function siteTar(name: string, links: readonly string[] = BAND): (directory: string) => void {
  return (directory) => {
    const tree = path.join(directory, 'tree')
    writeFile(path.join(tree, 'index.html'), page(links))
    writeFile(path.join(tree, 'sub/page.html'), name)
    tar(tree, path.join(directory, 'site.tar'))
  }
}

function reportTar(name: string): (directory: string) => void {
  return (directory) => {
    const tree = path.join(directory, 'tree')
    writeFile(path.join(tree, 'index.html'), '<html><script src="app.js"></script></html>')
    writeFile(path.join(tree, 'app.js'), '')
    writeFile(path.join(tree, 'data/a.json'), '{}')
    writeFile(path.join(tree, 'name.txt'), name)
    tar(tree, path.join(directory, 'report.tar'))
  }
}

function tar(tree: string, file: string): void {
  execFileSync('tar', ['-cf', file, '-C', tree, '.'])
  rmSync(tree, { recursive: true })
}

function isAncestor(world: CiWorld, older: string, newer: string): boolean {
  const { doubledMain } = state(world)
  if (doubledMain !== undefined) return doubledMain.indexOf(older) <= doubledMain.indexOf(newer)
  const { history } = scene(world)
  return doesGitSucceed(history, ['merge-base', '--is-ancestor', older, newer])
}

// 保管用のブランチのファイル。ブランチが無ければ空
function storeFiles(world: CiWorld): Map<string, string> {
  const { remote } = scene(world)
  if (state(world).doubledMain !== undefined) {
    const stored = runGitDouble('double.remote_files(Path(value))', remote) ?? {}
    return new Map(Object.entries(record(stored)).map(([file, content]) => [file, text(content)]))
  }
  const files = new Map<string, string>()
  if (!doesGitSucceed(remote, ['rev-parse', '--verify', '-q', 'refs/heads/pages-store'])) return files
  for (const file of git(remote, ['ls-tree', '-r', '--name-only', 'pages-store']).split('\n')) {
    files.set(file, git(remote, ['show', `pages-store:${file}`]))
  }
  return files
}

function storeRecord(world: CiWorld): Record<string, unknown> {
  return record(JSON.parse(storeFiles(world).get('.pecot-store.json') ?? '{}'))
}

function compareStatus(world: CiWorld, base: string, head: string): string {
  if (base === head) return 'identical'
  if (isAncestor(world, base, head)) return 'ahead'
  return isAncestor(world, head, base) ? 'behind' : 'diverged'
}

// gh のテストダブルが返す、GitHub の REST の応答を作成する
function writeResponses(world: CiWorld, run: Record<string, unknown>, artifact: string): void {
  const { history, gh } = scene(world)
  const { openPulls, closedPulls, doubledMain } = state(world)
  const head = text(run['head_sha'])
  const pull = typeof run['pull_request'] === 'number' ? run['pull_request'] : undefined
  const repository = { full_name: REPO }
  const responses: Record<string, unknown> = {
    [`repos/${REPO}/actions/runs/${RUN_ID}`]: {
      id: Number(RUN_ID),
      name: run['name'],
      path: run['path'],
      event: run['event'],
      head_sha: head,
      head_branch: 'main',
      head_repository: { full_name: run['head_repository'] ?? REPO },
      conclusion: 'success',
      pull_requests: pull === undefined ? [] : [{ number: pull, head: { sha: head }, base: { repo: { url: `https://api.github.com/repos/${REPO}`, name: 'repo' } } }],
    },
    [`repos/${REPO}/compare/${head}...main`]: { behind_by: doubledMain?.includes(head) === true ? 0 : Number(git(history, ['rev-list', '--count', `origin/main..${head}`])) },
    [`repos/${REPO}/actions/runs/${RUN_ID}/artifacts?per_page=100`]: { artifacts: [{ name: artifact }] },
    [`repos/${REPO}/pulls?state=open&per_page=100`]: openPulls.map(number => ({ number, base: { repo: repository } })),
  }
  for (const number of [...openPulls, ...closedPulls]) {
    responses[`repos/${REPO}/pulls/${String(number)}`] = { number, state: openPulls.includes(number) ? 'open' : 'closed', base: { repo: repository }, head: { sha: head } }
  }
  const stored = storeFiles(world).get('.pecot-store.json')
  if (stored !== undefined) {
    responses[`repos/${REPO}/contents/.pecot-store.json?ref=pages-store`] = { content: Buffer.from(stored).toString('base64') }
    const meta = record(JSON.parse(stored))
    const reports = meta['reports'] === undefined || meta['reports'] === null ? {} : record(meta['reports'])
    for (const side of [meta['dev'], reports['dev']]) {
      if (typeof side !== 'object' || side === null) continue
      const sha = text(record(side)['sha'])
      responses[`repos/${REPO}/compare/${sha}...${head}`] = { status: compareStatus(world, sha, head) }
    }
  }
  writeFile(path.join(gh, 'api.json'), JSON.stringify(responses))
}

function outputs(file: string): Map<string, string> {
  const lines = readFileSync(file, 'utf8').split('\n').filter(line => line !== '')
  return new Map(lines.map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
}

// pages-deploy.yml の verify と store の job の step を、ワークフローと同じ順に実行する
function runDeploySteps(world: CiWorld, history: string, environment: Readonly<Record<string, string>>): Run {
  const temporary = path.join(world.directory, `runner-${String(state(world).deploys)}`)
  mkdirSync(temporary)
  const summary = path.join(temporary, 'summary.md')
  const output = path.join(temporary, 'output.txt')
  writeFile(summary, '')
  writeFile(output, '')
  const runner = { ...environment, RUNNER_TEMP: temporary, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output }
  const script = (job: string, step: string): string => {
    const file = path.join(temporary, `${job}.sh`)
    writeFile(file, text(workflowStep('pages-deploy.yml', job, step)['run']))
    return file
  }
  const verified = world.run('bash', ['-eo', 'pipefail', script('verify', 'Verify run')], history, runner)
  let stored: Run = { status: 0, stdout: '', stderr: '' }
  if (verified.status === 0) {
    const result = outputs(output)
    stored = world.run('bash', ['-eo', 'pipefail', script('store', 'Store side')], history, {
      ...runner,
      SIDE: result.get('side') ?? '',
      KIND: result.get('kind') ?? '',
      PR: result.get('pr') ?? '',
      HEAD_SHA: result.get('head_sha') ?? '',
      OPEN_PRS: result.get('open_prs') ?? '[]',
    })
  }
  const done = { status: verified.status === 0 ? stored.status : verified.status, stdout: readFileSync(summary, 'utf8'), stderr: verified.stderr + stored.stderr }
  world.runs.push(done)
  return done
}

function deploy(world: CiWorld, input: string, artifact: ((directory: string) => void) | undefined): Run {
  const { history, gh } = createScene(world)
  const current = state(world)
  const event: unknown = JSON.parse(world.fill(input))
  const run = { ...record(record(event)['workflow_run']), ...current.origin }
  const kind = run['path'] === BUILD ? 'site' : 'report'
  const name = run['event'] === 'pull_request' ? `pages-side-pr-${String(run['pull_request'])}` : (kind === 'site' ? 'pages-side-dev' : 'test-report-dev')
  const build = artifact ?? (kind === 'site' ? siteTar(`site-${String(current.deploys)}`) : reportTar(`report-${String(current.deploys)}`))
  current.deploys += 1
  rmSync(path.join(gh, 'artifacts'), { recursive: true, force: true })
  mkdirSync(path.join(gh, 'artifacts', name), { recursive: true })
  build(path.join(gh, 'artifacts', name))
  writeResponses(world, run, name)

  return runDeploySteps(world, history, { GH_TOKEN: 'token', GH_DOUBLE: gh, REPO, RUN_ID, GIT_CONFIG_GLOBAL: path.join(world.directory, 'gitconfig') })
}

function sandboxClone(world: CiWorld): string {
  return path.join(world.directory, 'sandbox')
}

// GitHub の実行の artifact を取得し、テスト環境のリポの保管用のブランチに保管する
function deployFromSandbox(world: CiWorld, input: string): void {
  const event: unknown = JSON.parse(world.fill(input))
  const run = record(record(event)['workflow_run'])
  runDeploySteps(world, sandboxClone(world), { REPO: sandboxSlug(), RUN_ID: String(run['id']) })
}

function seed(world: CiWorld, run: Record<string, unknown>): void {
  const done = deploy(world, JSON.stringify({ workflow_run: run }), undefined)
  assert.equal(done.status, 0, done.stdout + done.stderr)
}

function remember(world: CiWorld): void {
  state(world).storeBefore = storeFiles(world)
}

function developmentFiles(files: ReadonlyMap<string, string>): [string, string][] {
  return [...files].filter(([file]) => file.startsWith('dev/'))
}

// 開発版を保管した状態で、When の run の出どころを決める
function setOrigin(world: CiWorld, origin: Readonly<Record<string, unknown>>): void {
  if (!existsSync(scene(world).remote)) {
    createScene(world)
    seed(world, { path: BUILD, event: 'push', head_sha: world.value('C1') })
    remember(world)
  }
  Object.assign(state(world).origin, origin)
}

Given(literal('`pages-build.yml` の実行の `head_repository` が、fork のリポジトリになっている'), function (this: CiWorld) {
  setOrigin(this, { head_repository: 'fork/repo' })
})

Given(literal('実行のワークフローの名前が、`pages-build` になっている'), function (this: CiWorld) {
  setOrigin(this, { name: 'pages-build' })
})

Given(literal('そのワークフローのファイルが、`pages-build.yml` と `test-report.yml` のどちらでもない'), function (this: CiWorld) {
  setOrigin(this, { path: '.github/workflows/other.yml' })
})

Given('別の開発版の commit が、main から分岐したブランチにだけある', function (this: CiWorld) {
  const { history } = createScene(this)
  git(history, ['checkout', '-q', '-b', 'topic'])
  git(history, ['commit', '-q', '--allow-empty', '-m', 'topic'])
  this.values.set('TOPIC', git(history, ['rev-parse', 'HEAD']))
})

Given('リモートのリポジトリに、保管用のブランチが無い', function (this: CiWorld) {
  assert.equal(git(createScene(this).remote, ['branch', '--list']), '')
})

Given('`pages-deploy.yml` が保管用のブランチを取得した後、push する前に、別の保管が PR #9 のプレビューを保管する', function (this: CiWorld) {
  const { remote } = createScene(this)
  state(this).openPulls = [9]
  seed(this, { path: BUILD, event: 'push', head_sha: this.value('C0') })
  const intruder = path.join(this.directory, 'intruder')
  const script = path.join(this.directory, 'store-preview.sh')
  writeFile(script, [
    'set -e',
    `"$REAL_GIT" clone -q -b pages-store '${remote}' '${intruder}'`,
    `mkdir -p '${intruder}/pr/9'`,
    `printf pr9 > '${intruder}/pr/9/index.html'`,
    `"$REAL_GIT" -C '${intruder}' add -A`,
    `"$REAL_GIT" -C '${intruder}' -c user.name=other -c user.email=other@example.com commit -q -m 'other store'`,
    `"$REAL_GIT" -C '${intruder}' push -q origin HEAD:pages-store`,
    '',
  ].join('\n'))
  const bin = this.subdirectory('git-before-push')
  symlinkSync(path.join(DOUBLES, 'git-before-push.sh'), path.join(bin, 'git'))
  Object.assign(this.environment, { REAL_GIT: commandPath('git'), GIT_BEFORE_PUSH: script, GIT_BEFORE_PUSH_TIMES: '1', GIT_BEFORE_PUSH_COUNTER: path.join(this.directory, 'pushes') })
  this.prependPath(bin)
})

Given('`pages-deploy.yml` の 1 回目の push の直前に、PR #9 のプレビューが保管される', function (this: CiWorld) {
  createDoubledScene(this)
  state(this).openPulls = [9, 10]
  seed(this, { path: BUILD, event: 'push', head_sha: this.value('C0') })
  storePreviewBeforePush(this, 9)
})

Given('`pages-deploy.yml` の 2 回目の push の直前に、PR #10 のプレビューが保管される', function (this: CiWorld) {
  storePreviewBeforePush(this, 10)
})

for (const step of ['保管用のブランチに、main の新しい commit の開発版が保管されている', '保管用のブランチに、main の commit の開発版が保管されている']) {
  Given(step, function (this: CiWorld) {
    createScene(this)
    seed(this, { path: BUILD, event: 'push', head_sha: this.value('C2') })
    remember(this)
  })
}

Given('保管用のブランチに、新しい commit の開発版の定義書が保管されている', function (this: CiWorld) {
  createScene(this)
  seed(this, { path: BUILD, event: 'push', head_sha: this.value('C2') })
})

Given('開発版のテストレポートは、まだ保管されていない', function (this: CiWorld) {
  assert.equal(storeFiles(this).has('dev/test-report/name.txt'), false)
})

Given('保管用のブランチに、開発版と PR #5 のプレビューが保管されている', function (this: CiWorld) {
  createScene(this)
  state(this).openPulls = [5, 12]
  seed(this, { path: BUILD, event: 'push', head_sha: this.value('C1') })
  seed(this, { path: BUILD, event: 'pull_request', head_sha: this.value('C0'), pull_request: 5 })
  remember(this)
  assert.ok(state(this).storeBefore.has('pr/5/index.html'))
})

Given('オープンの PR が #12 だけになっている', function (this: CiWorld) {
  Object.assign(state(this), { openPulls: [12], closedPulls: [5] })
})

Given('保管用のブランチに、PR #4 のプレビューが保管されている', function (this: CiWorld) {
  createScene(this)
  state(this).openPulls = [4]
  seed(this, { path: BUILD, event: 'pull_request', head_sha: this.value('C1'), pull_request: 4 })
  assert.ok(storeFiles(this).has('pr/4/index.html'))
})

Given('PR #4 がクローズされている', function (this: CiWorld) {
  Object.assign(state(this), { openPulls: [], closedPulls: [4] })
})

Given('開発版の定義書に、保管用のブランチに無い PR のプレビューへのリンクがある', function (this: CiWorld) {
  createScene(this)
  state(this).artifact = siteTar('broken', ['/pecot/pr/77/'])
})

Given('定義書の tar に、シンボリックリンクが含まれている', function (this: CiWorld) {
  createScene(this)
  state(this).artifact = (directory) => {
    const tree = path.join(directory, 'tree')
    writeFile(path.join(tree, 'index.html'), page([]))
    symlinkSync('/etc/passwd', path.join(tree, 'link'))
    tar(tree, path.join(directory, 'site.tar'))
  }
})

for (const step of [
  '`pages-deploy.yml` が、その開発版を受け取る',
  '`pages-deploy.yml` が、開発版の定義書を保管する',
  '`pages-deploy.yml` が、その開発版を保管する',
  '`pages-deploy.yml` が、その tar を受け取る',
  '`pages-deploy.yml` が、それより古い commit の開発版を保管する',
  '`pages-deploy.yml` が、定義書より古い commit の開発版のテストレポートを保管する',
  '`pages-deploy.yml` が、PR #12 のプレビューを保管する',
  'PR #4 のクローズで起動した `pages-build.yml` が完了し、`pages-deploy.yml` が起動する',
  '`pages-deploy.yml` が、その実行の完了を受け取る',
]) {
  When(literal(step), function (this: CiWorld, input: string) {
    if (existsSync(sandboxClone(this))) deployFromSandbox(this, input)
    else deploy(this, input, state(this).artifact)
  })
}

Then('開発版の commit が main の祖先でないことが、概要に表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes(`- 理由: head_sha ${this.value('TOPIC').slice(0, 7)} が main の祖先ではありません`), this.last.stdout)
})

Then('「head_repository がこのリポではありません」と概要に表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes('- 理由: head_repository がこのリポではありません'), this.last.stdout + this.last.stderr)
})

Then('「workflow の path が」で始まる理由が、概要に表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes('- 理由: workflow の path が '), this.last.stdout + this.last.stderr)
})

Then('保管用のブランチが作成されない', function (this: CiWorld) {
  assert.equal(git(scene(this).remote, ['branch', '--list']), '')
})

Then('保管用のブランチに、PR #9 のプレビューと新しい開発版の両方がある', function (this: CiWorld) {
  const files = storeFiles(this)
  assert.deepEqual(
    { status: this.last.status, preview: files.get('pr/9/index.html'), dev: record(storeRecord(this)['dev'])['sha'], second: this.last.stdout.includes('（2 回目の push）') },
    { status: 0, preview: 'pr9', dev: this.value('C1'), second: true },
  )
})

Then('保管用のブランチに、PR #9 と PR #10 のプレビューと、新しい開発版がある', function (this: CiWorld) {
  const files = storeFiles(this)
  assert.deepEqual(
    { status: this.last.status, previews: [files.get('pr/9/index.html'), files.get('pr/10/index.html')], dev: record(storeRecord(this)['dev'])['sha'], third: this.last.stdout.includes('（3 回目の push）') },
    { status: 0, previews: ['pr9', 'pr10'], dev: this.value('C1'), third: true },
    this.last.stderr,
  )
})

Then('終了コード 0 で終了し、開発版を保管しない理由が概要に表示される', function (this: CiWorld) {
  const reason = `- 理由: 開発版: 保管中の ${this.value('C2').slice(0, 7)} より古い run です`
  assert.deepEqual({ status: this.last.status, shown: this.last.stdout.includes(reason) }, { status: 0, shown: true }, this.last.stdout + this.last.stderr)
})

Then('保管用のブランチの内容が変わらない', function (this: CiWorld) {
  assert.deepEqual([...storeFiles(this)], [...state(this).storeBefore])
})

Then('テストレポートが保管される', function (this: CiWorld) {
  const meta = storeRecord(this)
  assert.deepEqual(
    { status: this.last.status, dev: record(meta['dev'])['sha'], report: record(record(meta['reports'])['dev'])['sha'], stored: storeFiles(this).has('dev/test-report/name.txt') },
    { status: 0, dev: this.value('C2'), report: this.value('C1'), stored: true },
  )
})

Then(literal('保管用のブランチに `pr/12/` があり、`pr/5/` が無い'), function (this: CiWorld) {
  const previews = storeFiles(this).keys().filter(file => file.startsWith('pr/')).toArray()
  assert.deepEqual({ status: this.last.status, previews }, { status: 0, previews: ['pr/12/index.html', 'pr/12/sub/page.html'] }, this.last.stderr)
})

Then('開発版の内容が変わらない', function (this: CiWorld) {
  assert.deepEqual(developmentFiles(storeFiles(this)), developmentFiles(state(this).storeBefore))
})

Then(literal('保管用のブランチから `pr/4/` が削除される'), function (this: CiWorld) {
  const previews = storeFiles(this).keys().filter(file => file.startsWith('pr/')).toArray()
  assert.deepEqual({ status: this.last.status, previews }, { status: 0, previews: [] }, this.last.stderr)
})

Then('終了コード 1 で終了し、リンク先の無いリンクがログに表示される', function (this: CiWorld) {
  const isShown = this.last.stderr.includes('`/pecot/pr/77/` の先がありません')
  assert.deepEqual({ status: this.last.status, shown: isShown }, { status: 1, shown: true }, this.last.stderr)
})

Then('終了コード 1 で終了し、誤りの内容がログに表示される', function (this: CiWorld) {
  const isShown = this.last.stderr.includes('`./link`: シンボリックリンクです')
  assert.deepEqual({ status: this.last.status, shown: isShown }, { status: 1, shown: true }, this.last.stderr)
})

// --- pages-publish.yml の deploy の job ---

After(function (this: CiWorld) {
  states.get(this)?.server?.kill()
})

Given('GitHub Pages が公開の成功を返している', function (this: CiWorld) {
  state(this).redeploys = 0
})

Given('ドキュメントサイトの URL が、前の公開の内容を返し続ける', async function (this: CiWorld) {
  const server = spawn('node', [path.join(DOUBLES, 'pages-server.mjs'), 'old-version'], { stdio: ['ignore', 'pipe', 'inherit'] })
  state(this).server = server
  const received: unknown[] = await once(server.stdout, 'data')
  this.values.set('PAGE_URL', `http://127.0.0.1:${String(received.at(0)).trim()}/`)
})

// `steps.<id>.outcome == '値'` と `steps.<id>.outputs.<名前> != '値'` の形の if を判定する
function isMet(expression: unknown, steps: ReadonlyMap<string, ReadonlyMap<string, string>>): boolean {
  if (expression === undefined) return true
  const matched = /^steps\.([\w-]+)\.(?:outputs\.)?([\w-]+) (==|!=) '([^']*)'$/.exec(text(expression))
  if (matched === null) throw new Error(`判定できない if: ${text(expression)}`)
  const [, id = '', name = '', operator, expected] = matched
  const actual = steps.get(id)?.get(name) ?? ''
  return operator === '==' ? actual === expected : actual !== expected
}

// deploy の job の、公開の後の step を、ワークフローと同じ順に実行する。公開し直す action は、成功として数える
When(literal('`pages-publish.yml` が、公開した内容の配信を確認する'), function (this: CiWorld, input: string) {
  const event = record(JSON.parse(this.fill(input)))
  const current = state(this)
  const steps = new Map<string, Map<string, string>>([['deployment', new Map([['outcome', 'success'], ['page_url', text(event['page_url'])]])]])
  const { names, index } = workflowStep('pages-publish.yml', 'deploy', 'Check served')
  const last = workflowStep('pages-publish.yml', 'deploy', 'Check redeployed')['index']
  if (typeof index !== 'number' || typeof last !== 'number' || !Array.isArray(names)) throw new TypeError('step の一覧が無い')
  const following: unknown[] = names.slice(index, last + 1)
  for (const name of following) {
    const step = workflowStep('pages-publish.yml', 'deploy', text(name))
    if (!isMet(step['if'], steps)) continue
    const result = new Map([['outcome', 'success']])
    if (typeof step['id'] === 'string') steps.set(step['id'], result)
    if (typeof step['uses'] === 'string') {
      current.redeploys += 1
      result.set('page_url', text(event['page_url']))
      continue
    }
    const script = text(step['run'])
    if (!script.startsWith('python3 libs/ci/src/pages_site/served.py ')) continue
    const output = path.join(this.directory, `output-${String(this.runs.length)}.txt`)
    writeFile(output, '')
    // 待ち時間だけを 0 秒にして、1 回の読み出しで判定させる
    const done = this.run('bash', ['-c', `${script} --timeout 0 --interval 0 --settle 0`], REPOSITORY, {
      PAGE_URL: steps.get(text(step['name']) === 'Check served' ? 'deployment' : 'redeploy')?.get('page_url') ?? '',
      VERSION: text(event['version']),
      GITHUB_OUTPUT: output,
    })
    for (const [key, value] of outputs(output)) result.set(key, value)
    if (done.status !== 0) break
  }
})

Then('公開が 1 回やり直される', function (this: CiWorld) {
  assert.equal(state(this).redeploys, 1, this.runs.map(run => run.stdout + run.stderr).join('\n'))
})

Then('やり直した後も古い内容のままなので、公開の job が失敗する', function (this: CiWorld) {
  const shown = this.runs.map(run => run.stdout.includes('出そろわなかった（期待した値 new-version）'))
  assert.deepEqual({ statuses: this.runs.map(run => run.status), shown }, { statuses: [0, 1], shown: [true, true] })
})

// --- release_sources.py ---

function root(world: CiWorld): string {
  const directory = path.join(world.directory, 'repository')
  if (!existsSync(directory)) {
    mkdirSync(directory)
    git(directory, ['init', '-q', '-b', 'main'])
    world.values.set('ROOT', directory)
  }
  return directory
}

const VERSION = '{version}'

function group(name: string, pattern = `${name}-v${VERSION}`): Record<string, unknown> {
  return { projects: [name], projectsRelationship: 'fixed', releaseTag: { pattern } }
}

// リリース版の単位を決める targets.json と nx.json を作成する
function writeUnits(directory: string, plugins: Record<string, Record<string, string>>, groups: Record<string, unknown>): void {
  writeFile(path.join(directory, 'libs/docs-site/targets.json'), JSON.stringify({ format: 1, plugins }))
  writeFile(path.join(directory, 'nx.json'), JSON.stringify({ release: { groups } }))
}

function commitUnits(world: CiWorld, plugins: Record<string, Record<string, string>>, groups: Record<string, unknown>): string {
  const directory = root(world)
  writeUnits(directory, plugins, groups)
  git(directory, ['add', '-A'])
  git(directory, ['commit', '-q', '-m', 'units'])
  return git(directory, ['rev-parse', 'HEAD'])
}

function output(world: CiWorld): Record<string, unknown> {
  assert.equal(world.last.status, 0, world.last.stderr)
  return record(JSON.parse(world.last.stdout))
}

Given('プラグイン `a` の最新のタグが、main から分岐したブランチの commit を指している', function (this: CiWorld) {
  const directory = root(this)
  commitUnits(this, { a: {} }, { a: group('a') })
  git(directory, ['checkout', '-q', '-b', 'side'])
  this.values.set('SIDE', commitFile(directory, 'x.txt', 'x', 'side'))
  git(directory, ['tag', 'a-v1.0.0'])
})

Given(literal('プラグイン `a` に、タグ `a-v1.9.0` と `a-v2.0.0-rc.1` がある'), function (this: CiWorld) {
  const directory = root(this)
  this.values.set('FIRST', commitUnits(this, { a: {}, b: {} }, { a: group('a'), b: group('b') }))
  git(directory, ['tag', 'a-v1.9.0'])
  git(directory, ['tag', 'b-v0.1.0'])
  this.values.set('SECOND', commitFile(directory, 'plugins/b/x.txt', 'x', 'second'))
  git(directory, ['tag', 'a-v2.0.0-rc.1'])
})

Given(literal('プラグイン `a` に、タグ `a-v1.9.0` と `a-v1.10.0` がある'), function (this: CiWorld) {
  const directory = this.subdirectory('repository')
  this.values.set('ROOT', directory)
  writeUnits(directory, { a: {} }, { a: group('a') })
  const first = '1'.repeat(40)
  const second = '2'.repeat(40)
  this.values.set('SECOND', second)
  respondGit(this, {
    // git は、タグを名前の順に並べる
    'tag -l': [{ stdout: 'a-v1.10.0\na-v1.9.0\n' }],
    'rev-parse a-v1.9.0^{commit}': [{ stdout: `${first}\n` }],
    'rev-parse a-v1.10.0^{commit}': [{ stdout: `${second}\n` }],
    ...Object.fromEntries([first, second].flatMap(commit => ['main', commit].map(newer => [`merge-base --is-ancestor ${commit} ${newer}`, [{}]]))),
  })
})

Given(literal('プラグイン `b` に、タグ `b-v0.1.0` と `b-v0.2.0` がある'), function (this: CiWorld) {
  git(root(this), ['tag', '-a', '-m', 'b', 'b-v0.2.0'])
})

Given(literal('`acts` のタグの形式が、`acts/v<バージョン>` に設定されている'), function (this: CiWorld) {
  this.values.set('FIRST', commitUnits(this, { acts: { root: 'actions' } }, { acts: group('acts', '{releaseGroupName}/v{version}') }))
})

Given(literal('タグ `acts/v1.0.0` と `acts-v9.0.0` がある'), function (this: CiWorld) {
  const directory = root(this)
  git(directory, ['tag', 'acts/v1.0.0'])
  commitFile(directory, 'actions/x.txt', 'x', 'second')
  git(directory, ['tag', 'acts-v9.0.0'])
})

const LANES = 'libs/ci/src/test_report/report-lanes.json'
const LANE = { project: 'a', target: 'test-mcp', plugin: 'a', results: 'a/test-results/test-mcp/allure-results' }

Given('プラグイン `a` の最新のタグの commit に、`report-lanes.json` がある', function (this: CiWorld) {
  const directory = root(this)
  commitUnits(this, { a: {}, b: {} }, { a: group('a'), b: group('b') })
  git(directory, ['tag', 'b-v1.0.0'])
  this.values.set('SECOND', commitFile(directory, LANES, JSON.stringify([LANE]), 'second'))
  git(directory, ['tag', 'a-v1.0.0'])
})

Given('プラグイン `b` の最新のタグの commit には、`report-lanes.json` が無い', function (this: CiWorld) {
  assert.equal(doesGitSucceed(root(this), ['cat-file', '-e', `b-v1.0.0:${LANES}`]), false)
})

for (const step of ['`pages-build.yml` が、リリース版の定義書の内容を決定する', '`test-report.yml` が、リリース版のテストレポートのテストスイートを決定する']) {
  When(literal(step), function (this: CiWorld, command: string) {
    const [program = '', script = '', ...arguments_] = this.fill(command).trim().split(' ')
    this.run(program, [path.join(REPOSITORY, script), ...arguments_], this.directory)
  })
}

Then('終了コード 1 で終了し、タグの名前と commit が表示される', function (this: CiWorld) {
  const isShown = this.last.stderr.includes(`ERROR: a-v1.0.0（${this.value('SIDE')}）が main の祖先ではありません`)
  assert.deepEqual({ status: this.last.status, shown: isShown }, { status: 1, shown: true }, this.last.stderr)
})

Then(literal('`a` は `a-v1.9.0`、`b` は `b-v0.2.0` の commit の内容になる'), function (this: CiWorld) {
  assert.deepEqual(output(this), {
    tags: { a: 'a-v1.9.0', b: 'b-v0.2.0' },
    commits: { a: this.value('FIRST'), b: this.value('SECOND') },
    skeleton: this.value('SECOND'),
  })
})

Then(literal('`a` は `a-v1.10.0` の commit の内容になる'), function (this: CiWorld) {
  assert.deepEqual(output(this), { tags: { a: 'a-v1.10.0' }, commits: { a: this.value('SECOND') }, skeleton: this.value('SECOND') })
})

Then(literal('`acts` は `acts/v1.0.0` の commit の内容になる'), function (this: CiWorld) {
  assert.deepEqual(output(this), { tags: { acts: 'acts/v1.0.0' }, commits: { acts: this.value('FIRST') }, skeleton: this.value('FIRST') })
})

Then('`a` のテストスイートが、タグの commit の `report-lanes.json` のとおりになる', function (this: CiWorld) {
  const job = { lane: 'a:test-mcp', slug: 'a-test-mcp', results: LANE.results, commit: this.value('SECOND') }
  assert.deepEqual(
    { runs: record(output(this)['sources'])['runs'], matrix: output(this)['matrix'] },
    { runs: [{ commit: this.value('SECOND'), lanes: ['a:test-mcp'] }], matrix: [job] },
  )
})

Then('`b` が、テストレポートに含めないプラグインとして出力される', function (this: CiWorld) {
  assert.deepEqual(record(output(this)['sources'])['missing'], ['b'])
})

const COORDINATOR = 'pecot-coordinator'
const COORDINATOR_LANE = { project: COORDINATOR, target: 'test-skills', plugin: COORDINATOR, results: `plugins/${COORDINATOR}/test-results/test-skills/allure-results` }

// pecot-coordinator は、スキルだけがあり、targets.json に名前の無いプラグイン。
// a のタグは 1 つ目の commit、pecot-coordinator の v0.7.0 は 2 つ目の commit を指す
function prepareCoordinator(world: CiWorld): void {
  const directory = world.subdirectory('repository')
  world.values.set('ROOT', directory)
  writeUnits(directory, { a: {} }, { a: group('a'), [COORDINATOR]: group(COORDINATOR) })
  writeFile(path.join(directory, `plugins/${COORDINATOR}/skills/c-start/SKILL.md`), '---\nname: c-start\n---\n')
  const first = '1'.repeat(40)
  const second = '2'.repeat(40)
  world.values.set('SECOND', second)
  const ancestors: readonly (readonly [string, string])[] = [[first, second], [first, 'main'], [second, 'main'], [first, first], [second, second]]
  respondGit(world, {
    'tag -l': [{ stdout: `a-v1.0.0\n${COORDINATOR}-v0.6.1\n${COORDINATOR}-v0.7.0\n` }],
    'rev-parse a-v1.0.0^{commit}': [{ stdout: `${first}\n` }],
    [`rev-parse ${COORDINATOR}-v0.7.0${PEELED}`]: [{ stdout: `${second}\n` }],
    ...Object.fromEntries(ancestors.map(([older, newer]) => [`merge-base --is-ancestor ${older} ${newer}`, [{}]])),
    [`merge-base --is-ancestor ${second} ${first}`]: [{ status: 1 }],
    [`rev-parse --verify --quiet ${first}:${LANES}`]: [{ status: 1 }],
    [`rev-parse --verify --quiet ${second}:${LANES}`]: [{ stdout: `${'3'.repeat(40)}\n` }],
    [`show ${second}:${LANES}`]: [{ stdout: JSON.stringify([COORDINATOR_LANE]) }],
  })
}

Given(literal('main の commit に、`pecot-coordinator-v0.6.1` と `pecot-coordinator-v0.7.0` のタグがある'), function (this: CiWorld) {
  prepareCoordinator(this)
})

Given(literal('`pecot-coordinator-v0.7.0` の commit の `report-lanes.json` に、pecot-coordinator のテストスイートがある'), function (this: CiWorld) {
  prepareCoordinator(this)
})

for (const step of ['開発者が、リリース版のドキュメントサイトの内容を決定する', '開発者が、リリース版のテストレポートの内容を決定する']) {
  When(literal(step), function (this: CiWorld, command: string) {
    runScript(this, command, this.directory)
  })
}

Then(literal('リリース版の pecot-coordinator のページの内容が、`pecot-coordinator-v0.7.0` の commit の内容になる'), function (this: CiWorld) {
  assert.equal(record(output(this)['commits'])['pecot-coordinator'], this.value('SECOND'))
})

Then(literal('pecot-coordinator のテストの結果が、`pecot-coordinator-v0.7.0` の commit の結果になる'), function (this: CiWorld) {
  assert.deepEqual(record(output(this)['sources'])['runs'], [{ commit: this.value('SECOND'), lanes: [`${COORDINATOR}:test-skills`] }])
})
