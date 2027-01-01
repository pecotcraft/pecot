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
import { commandPath, commitFile, doesGitSucceed, DOUBLES, git, PEELED, record, REPOSITORY, respondGit, runScript, text, workflowStep, writeFile } from './world.ts'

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
  // Given が決める、When の開発版の commit の値の名前
  head: string
  // ドキュメントサイトのテストダブルのプロセス
  server: ChildProcess | undefined
  redeploys: number
  // git のテストダブルを使用するときの、main の commit。古い順に並べる
  doubledMain: readonly string[] | undefined
}

const states = new WeakMap<CiWorld, State>()

function state(world: CiWorld): State {
  const found = states.get(world) ?? { openPulls: [], closedPulls: [], artifact: undefined, storeBefore: new Map(), deploys: 0, origin: {}, head: 'C1', server: undefined, redeploys: 0, doubledMain: undefined }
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
  return JSON.parse(execFileSync('python3', ['-B', '-c', source, JSON.stringify(value)], { cwd: path.join(REPOSITORY, 'libs/repo/ci/tests'), encoding: 'utf8' }))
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
  symlinkSync(path.join(REPOSITORY, 'libs/repo/ci/tests/git_double.py'), path.join(bin, 'git'))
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

function deploy(world: CiWorld, input: Readonly<Record<string, unknown>>, artifact: ((directory: string) => void) | undefined): Run {
  const { history, gh } = createScene(world)
  const current = state(world)
  const run: Record<string, unknown> = { ...input, ...current.origin }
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
function deployFromSandbox(world: CiWorld): void {
  runDeploySteps(world, sandboxClone(world), { REPO: sandboxSlug(), RUN_ID: world.value('RUN_ID') })
}

function seed(world: CiWorld, run: Record<string, unknown>): void {
  const done = deploy(world, run, undefined)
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
  state(world).head = 'C2'
  Object.assign(state(world).origin, origin)
}

Given('fork のリポジトリの実行が、開発版のドキュメントサイトを作成している', function (this: CiWorld) {
  setOrigin(this, { head_repository: 'fork/repo' })
})

Given('ドキュメントサイトのワークフローと同じ名前の、別のワークフローの実行が、開発版を作成している', function (this: CiWorld) {
  setOrigin(this, { name: 'pages-build', path: '.github/workflows/other.yml' })
})

Given('別の開発版の commit が、main に無い', function (this: CiWorld) {
  const { history } = createScene(this)
  git(history, ['checkout', '-q', '-b', 'topic'])
  git(history, ['commit', '-q', '--allow-empty', '-m', 'topic'])
  this.values.set('TOPIC', git(history, ['rev-parse', 'HEAD']))
  state(this).head = 'TOPIC'
})

Given('保管用のブランチが無い', function (this: CiWorld) {
  assert.equal(git(createScene(this).remote, ['branch', '--list']), '')
})

Given('開発版の保管の途中で、保管用のブランチに PR #9 のプレビューが追加される', function (this: CiWorld) {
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

Given('開発版の 1 回目の保管の途中で、保管用のブランチに PR #9 のプレビューが追加される', function (this: CiWorld) {
  createDoubledScene(this)
  state(this).openPulls = [9, 10]
  seed(this, { path: BUILD, event: 'push', head_sha: this.value('C0') })
  storePreviewBeforePush(this, 9)
})

Given('開発版の 2 回目の保管の途中で、保管用のブランチに PR #10 のプレビューが追加される', function (this: CiWorld) {
  storePreviewBeforePush(this, 10)
})

Given('保管用のブランチに、main の新しい commit の開発版が保管されている', function (this: CiWorld) {
  createScene(this)
  seed(this, { path: BUILD, event: 'push', head_sha: this.value('C2') })
  remember(this)
})

Given('保管用のブランチに、開発版のテストレポートが無い', function (this: CiWorld) {
  assert.equal(storeFiles(this).has('dev/test-report/name.txt'), false)
})

Given('保管用のブランチに、開発版が保管されている', function (this: CiWorld) {
  createScene(this)
  state(this).openPulls = [5, 12]
  seed(this, { path: BUILD, event: 'push', head_sha: this.value('C1') })
})

Given('保管用のブランチに、PR #5 のプレビューが保管されている', function (this: CiWorld) {
  seed(this, { path: BUILD, event: 'pull_request', head_sha: this.value('C0'), pull_request: 5 })
  remember(this)
  assert.ok(state(this).storeBefore.has('pr/5/index.html'))
})

Given('開いている PR が、PR #12 だけになっている', function (this: CiWorld) {
  Object.assign(state(this), { openPulls: [12], closedPulls: [5] })
})

Given('保管用のブランチに、開いている PR のプレビューが保管されている', function (this: CiWorld) {
  createScene(this)
  state(this).openPulls = [4]
  seed(this, { path: BUILD, event: 'pull_request', head_sha: this.value('C1'), pull_request: 4 })
  assert.ok(storeFiles(this).has('pr/4/index.html'))
})

Given('開発版に、公開されていないプレビューへのリンクがある', function (this: CiWorld) {
  createScene(this)
  state(this).artifact = siteTar('broken', ['/pecot/pr/77/'])
})

Given('開発版に、シンボリックリンクがある', function (this: CiWorld) {
  createScene(this)
  state(this).artifact = (directory) => {
    const tree = path.join(directory, 'tree')
    writeFile(path.join(tree, 'index.html'), page([]))
    symlinkSync('/etc/passwd', path.join(tree, 'link'))
    tar(tree, path.join(directory, 'site.tar'))
  }
})

// 保管を開始するイベント。commit は、値の名前で指定する
function startDeploy(world: CiWorld, head: string, run: Readonly<Record<string, unknown>>): void {
  deploy(world, { ...run, head_sha: world.value(head) }, state(world).artifact)
}

for (const step of ['GitHub が、開発版の保管を開始する', 'GitHub が、その commit の開発版の保管を開始する', 'GitHub が、それより古い commit の開発版の保管を開始する']) {
  When(step, function (this: CiWorld) {
    if (existsSync(sandboxClone(this))) deployFromSandbox(this)
    else startDeploy(this, state(this).head, { path: BUILD, event: 'push' })
  })
}

When('GitHub が、それより古い commit のテストレポートの保管を開始する', function (this: CiWorld) {
  startDeploy(this, 'C1', { path: '.github/workflows/test-report.yml', event: 'workflow_run' })
})

When('GitHub が、PR #12 のプレビューの保管を開始する', function (this: CiWorld) {
  startDeploy(this, 'C2', { path: BUILD, event: 'pull_request', pull_request: 12 })
})

When('開発者が、その PR をクローズする', function (this: CiWorld) {
  Object.assign(state(this), { openPulls: [], closedPulls: [4] })
  startDeploy(this, 'C1', { path: BUILD, event: 'pull_request', pull_request: 4 })
})

Then('開発版の commit が main に無いことが表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes(`- 理由: head_sha ${this.value('TOPIC').slice(0, 7)} が main の祖先ではありません`), this.last.stdout)
})

Then('このリポジトリの実行でないことが表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes('- 理由: head_repository がこのリポではありません'), this.last.stdout + this.last.stderr)
})

Then('ドキュメントサイトのワークフローの実行でないことが表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes('- 理由: workflow の path が '), this.last.stdout + this.last.stderr)
})

Then('保管用のブランチが作成されない', function (this: CiWorld) {
  assert.equal(git(scene(this).remote, ['branch', '--list']), '')
})

Then('{int} 回目の試行で、開発版が保管される', function (this: CiWorld, times: number) {
  assert.deepEqual(
    { status: this.last.status, dev: record(storeRecord(this)['dev'])['sha'], shown: this.last.stdout.includes(`（${String(times)} 回目の push）`) },
    { status: 0, dev: this.value('C1'), shown: true },
    this.last.stderr,
  )
})

Then('PR #{int} のプレビューが、保管用のブランチに残る', function (this: CiWorld, number: number) {
  assert.equal(storeFiles(this).get(`pr/${String(number)}/index.html`), `pr${String(number)}`)
})

Then('保管済みの開発版より古いことが表示される', function (this: CiWorld) {
  assert.ok(this.last.stdout.includes(`- 理由: 開発版: 保管中の ${this.value('C2').slice(0, 7)} より古い run です`), this.last.stdout + this.last.stderr)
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

function previews(world: CiWorld): readonly string[] {
  return storeFiles(world).keys().filter(file => file.startsWith('pr/')).toArray()
}

Then('PR #12 のプレビューが保管される', function (this: CiWorld) {
  const stored = previews(this).filter(file => file.startsWith('pr/12/'))
  assert.deepEqual({ status: this.last.status, stored }, { status: 0, stored: ['pr/12/index.html', 'pr/12/sub/page.html'] }, this.last.stderr)
})

Then('PR #5 のプレビューが削除される', function (this: CiWorld) {
  assert.deepEqual(previews(this).filter(file => !file.startsWith('pr/12/')), [])
})

Then('開発版の内容が変わらない', function (this: CiWorld) {
  assert.deepEqual(developmentFiles(storeFiles(this)), developmentFiles(state(this).storeBefore))
})

Then('その PR のプレビューが削除される', function (this: CiWorld) {
  assert.deepEqual({ status: this.last.status, previews: previews(this) }, { status: 0, previews: [] }, this.last.stderr)
})

Then('リンク先の無いリンクが表示される', function (this: CiWorld) {
  assert.ok(this.last.stderr.includes('`/pecot/pr/77/` の先がありません'), this.last.stderr)
})

Then('シンボリックリンクがあることを示すメッセージが表示される', function (this: CiWorld) {
  assert.ok(this.last.stderr.includes('`./link`: シンボリックリンクです'), this.last.stderr)
})

// --- pages-publish.yml の deploy の job ---

After(function (this: CiWorld) {
  states.get(this)?.server?.kill()
})

Given('GitHub Pages が、公開の要求に成功を返す', function (this: CiWorld) {
  state(this).redeploys = 0
})

Given('ドキュメントサイトが、前に公開した内容を返し続ける', async function (this: CiWorld) {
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

// 公開した内容のバージョン。ドキュメントサイトのテストダブルは、別のバージョンを返す
const PUBLISHED_VERSION = 'new-version'

// deploy の job の、公開の後の step を、ワークフローと同じ順に実行する。公開し直す action は、成功として数える
When('GitHub が、公開した内容の配信の確認を開始する', function (this: CiWorld) {
  const pageUrl = this.value('PAGE_URL')
  const current = state(this)
  const steps = new Map<string, Map<string, string>>([['deployment', new Map([['outcome', 'success'], ['page_url', pageUrl]])]])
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
      result.set('page_url', pageUrl)
      continue
    }
    const script = text(step['run'])
    if (!script.startsWith('python3 libs/repo/ci/src/pages_site/served.py ')) continue
    const output = path.join(this.directory, `output-${String(this.runs.length)}.txt`)
    writeFile(output, '')
    // 待ち時間だけを 0 秒にして、1 回の読み出しで判定させる
    const done = this.run('bash', ['-c', `${script} --timeout 0 --interval 0 --settle 0`], REPOSITORY, {
      PAGE_URL: steps.get(text(step['name']) === 'Check served' ? 'deployment' : 'redeploy')?.get('page_url') ?? '',
      VERSION: PUBLISHED_VERSION,
      GITHUB_OUTPUT: output,
    })
    for (const [key, value] of outputs(output)) result.set(key, value)
    if (done.status !== 0) break
  }
})

Then('公開が 1 回やり直される', function (this: CiWorld) {
  assert.equal(state(this).redeploys, 1, this.runs.map(run => run.stdout + run.stderr).join('\n'))
})

Then('ドキュメントサイトの公開が失敗する', function (this: CiWorld) {
  assert.deepEqual(this.runs.map(run => run.status), [0, 1])
})

Then('公開した内容が配信されないことを示すメッセージが表示される', function (this: CiWorld) {
  assert.deepEqual(this.runs.map(run => run.stdout.includes(`出そろわなかった（期待した値 ${PUBLISHED_VERSION}）`)), [true, true])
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
  writeFile(path.join(directory, 'libs/repo/docs-site/targets.json'), JSON.stringify({ format: 1, plugins }))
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

Given('プラグイン A の最新のリリースのタグが、main に無い commit を指している', function (this: CiWorld) {
  const directory = root(this)
  commitUnits(this, { a: {} }, { a: group('a') })
  git(directory, ['checkout', '-q', '-b', 'side'])
  this.values.set('SIDE', commitFile(directory, 'x.txt', 'x', 'side'))
  git(directory, ['tag', 'a-v1.0.0'])
})

Given('プラグイン A に、正式版の 1.9.0 とプレリリースの 2.0.0-rc.1 のタグがある', function (this: CiWorld) {
  const directory = root(this)
  this.values.set('FIRST', commitUnits(this, { a: {}, b: {} }, { a: group('a'), b: group('b') }))
  git(directory, ['tag', 'a-v1.9.0'])
  git(directory, ['tag', 'b-v0.1.0'])
  this.values.set('SECOND', commitFile(directory, 'plugins/b/x.txt', 'x', 'second'))
  git(directory, ['tag', 'a-v2.0.0-rc.1'])
})

Given('プラグイン A に、正式版の 1.9.0 と 1.10.0 のタグがある', function (this: CiWorld) {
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

Given('プラグイン B に、正式版の 0.1.0 と 0.2.0 のタグがある', function (this: CiWorld) {
  git(root(this), ['tag', '-a', '-m', 'b', 'b-v0.2.0'])
})

Given('pecot-actions のタグの形式が、プラグインのタグと異なる形式に設定されている', function (this: CiWorld) {
  this.values.set('FIRST', commitUnits(this, { acts: { root: 'actions' } }, { acts: group('acts', '{releaseGroupName}/v{version}') }))
})

Given('pecot-actions に、設定された形式の 1.0.0 と、プラグインと同じ形式の 9.0.0 のタグがある', function (this: CiWorld) {
  const directory = root(this)
  git(directory, ['tag', 'acts/v1.0.0'])
  commitFile(directory, 'actions/x.txt', 'x', 'second')
  git(directory, ['tag', 'acts-v9.0.0'])
})

const LANES = 'libs/repo/ci/src/test_report/report-lanes.json'
const LANE = { project: 'a', target: 'test-mcp', plugin: 'a', results: 'a/test-results/test-mcp/allure-results' }

Given('プラグイン A の最新のリリースに、テストレポートの対象のテストスイートの一覧がある', function (this: CiWorld) {
  const directory = root(this)
  commitUnits(this, { a: {}, b: {} }, { a: group('a'), b: group('b') })
  git(directory, ['tag', 'b-v1.0.0'])
  this.values.set('SECOND', commitFile(directory, LANES, JSON.stringify([LANE]), 'second'))
  git(directory, ['tag', 'a-v1.0.0'])
})

Given('プラグイン B の最新のリリースに、テストレポートの対象のテストスイートの一覧が無い', function (this: CiWorld) {
  assert.equal(doesGitSucceed(root(this), ['cat-file', '-e', `b-v1.0.0:${LANES}`]), false)
})

const RELEASE_SOURCES = 'python3 libs/repo/ci/src/pages_site/release_sources.py --root $ROOT --main main'

When('GitHub が、リリース版のドキュメントサイトの作成を開始する', function (this: CiWorld) {
  runScript(this, RELEASE_SOURCES, this.directory)
})

When('GitHub が、リリース版のテストレポートの作成を開始する', function (this: CiWorld) {
  runScript(this, `${RELEASE_SOURCES} --report release`, this.directory)
})

Then('プラグイン A のタグと commit が表示される', function (this: CiWorld) {
  assert.ok(this.last.stderr.includes(`ERROR: a-v1.0.0（${this.value('SIDE')}）が main の祖先ではありません`), this.last.stderr)
})

// Given が nx.json に設定した、リリースの対象の名前
function releasedPlugins(world: CiWorld): ReadonlySet<string> {
  const file = path.join(world.value('ROOT'), 'nx.json')
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  const release = record(record(parsed)['release'])
  const groups = record(release['groups'])
  return new Set(Object.keys(groups))
}

// ページの名前とバージョンごとの、タグと commit の値の名前
const PAGES = [
  { page: 'プラグイン A', version: '1.9.0', name: 'a', tag: 'a-v1.9.0', commit: 'FIRST' },
  { page: 'プラグイン A', version: '1.10.0', name: 'a', tag: 'a-v1.10.0', commit: 'SECOND' },
  { page: 'プラグイン B', version: '0.2.0', name: 'b', tag: 'b-v0.2.0', commit: 'SECOND' },
  { page: 'pecot-actions', version: '1.0.0', name: 'acts', tag: 'acts/v1.0.0', commit: 'FIRST' },
  { page: 'pecot-coordinator', version: '0.7.0', name: 'pecot-coordinator', tag: 'pecot-coordinator-v0.7.0', commit: 'SECOND' },
]
for (const { page: title, version, name, tag, commit } of PAGES) {
  Then(`${title} のページが、${version} の commit から作成される`, function (this: CiWorld) {
    const { tags, commits, skeleton } = output(this)
    const plugins = releasedPlugins(this)
    const released = record(tags)
    const actual = [tags, commits].map(values => new Map(Object.entries(record(values))).get(name))
    assert.deepEqual({ actual, plugins: new Set(Object.keys(released)) }, { actual: [tag, this.value(commit)], plugins })
    // プラグインが 1 つだけのときは、共通のページも同じ commit から作成される
    if (plugins.size === 1) assert.equal(skeleton, this.value(commit))
  })
}

Then('プラグインに共通のページが、最も新しい 0.2.0 の commit から作成される', function (this: CiWorld) {
  assert.equal(output(this)['skeleton'], this.value('SECOND'))
})

Then('プラグイン A のテストの結果が、最新のリリースの一覧のとおりに含まれる', function (this: CiWorld) {
  const job = { lane: 'a:test-mcp', slug: 'a-test-mcp', results: LANE.results, commit: this.value('SECOND') }
  assert.deepEqual(
    { runs: record(output(this)['sources'])['runs'], matrix: output(this)['matrix'] },
    { runs: [{ commit: this.value('SECOND'), lanes: ['a:test-mcp'] }], matrix: [job] },
  )
})

Then('プラグイン B が、テストレポートの対象から除外される', function (this: CiWorld) {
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

Given('pecot-coordinator に、正式版の 0.6.1 と 0.7.0 のタグがある', function (this: CiWorld) {
  prepareCoordinator(this)
})

Given('pecot-coordinator 0.7.0 に、テストレポートの対象のテストスイートの一覧がある', function (this: CiWorld) {
  prepareCoordinator(this)
})

Then('pecot-coordinator のテストの結果が、0.7.0 の結果になる', function (this: CiWorld) {
  assert.deepEqual(record(output(this)['sources'])['runs'], [{ commit: this.value('SECOND'), lanes: [`${COORDINATOR}:test-skills`] }])
})
