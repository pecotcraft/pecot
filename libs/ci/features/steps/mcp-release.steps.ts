/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { World } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { literal, respondGit } from './world.ts'
import { assetPath, auditedCommit, auditRecordPath, createPublishRepository, createWorkspace, ghCalls, git, isRecord, keepLatestCommit, pluginManifestPath, pluginVersion, readJson, recordPassedAudit, REPO_ROOT, resultOf, runCommandLine, runPublish, runShell, setLatestVersion, stateOf, tagHead, writeJson } from './mcp-release-repository.ts'
import type { Plugin } from './mcp-release-repository.ts'
import { assertNoSandboxRelease, assertNothingPublishedToSandbox, assertSandboxWorkflowStarted, createSandboxRelease, createSandboxTag, sandboxAssets, uploadSandboxAsset } from './sandbox-release.ts'
import { runReleaseAudit, useAdvisoryRegistry } from './mcp-audit.steps.ts'

const INDENT = ' '.repeat(4)
const PLUGIN = '(pecot-tools|pecot-workflow|pecot-visual)'
const MISMATCHED_FINGERPRINT = 'f'.repeat(64)

const CHANGED_FILE = 'plugins/pecot-tools/cli/docs/mcp-dist-README.md'

function packageName(world: World): string {
  return `pecot-tools-mcp-${pluginVersion(world, 'pecot-tools')}.tgz`
}

// 出力の「tgz の中身」の見出しの後に、4 個の空白で字下げして並ぶファイルのパス
function listedFiles(world: World): readonly string[] {
  const lines = resultOf(world).output.split('\n')
  const start = lines.findIndex(line => line.startsWith('==> tgz の中身'))
  assert.notEqual(start, -1, resultOf(world).output)
  const files: string[] = []
  const listed = lines.slice(start + 1)
  for (const line of listed) {
    if (!line.startsWith(INDENT)) break
    files.push(line.trim())
  }
  return files
}

function releaseTag(world: World): string {
  return `pecot-tools-v${pluginVersion(world, 'pecot-tools')}`
}

function filesOf(tarball: Buffer): readonly string[] {
  return execFileSync('tar', ['-tz'], { input: tarball, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')
}

function assertNothingPublished(world: World): void {
  if (stateOf(world).isGithubReal) {
    assertNothingPublishedToSandbox(world, releaseTag(world))
    return
  }
  const calls = ghCalls(world)
  assert.deepEqual(calls.filter(call => call.startsWith('release upload') || call.startsWith('workflow run')), [], calls.join('\n'))
}

// nx release のうち、バージョンの更新までを実行する。続く changelog と publish は、GitHub と npm に接続する
async function runRelease(world: World): Promise<void> {
  const state = stateOf(world)
  const result = await runShell(world, 'node_modules/.bin/nx release version --verbose', state.repository, { PECOT_AUDIT_REGISTRY: await useAdvisoryRegistry(world) })
  state.result = result
  world.attach(result.output, 'text/plain')
}

// git と npm の実物を使用せずに、build 済みの npm パッケージの内容と、バージョン 1.2.3 のプラグインを作成する
function createDistribution(world: CiWorld): void {
  const state = stateOf(world)
  if (state.repository !== '') return
  state.repository = path.join(state.root, 'repository')
  for (const script of ['attach-mcp-tgz.sh', 'origin-slug.mjs']) {
    cpSync(path.join(REPO_ROOT, 'libs/ci/bin', script), path.join(state.repository, 'libs/ci/bin', script))
  }
  writeJson(pluginManifestPath(world, 'pecot-tools'), { name: 'pecot-tools', version: '1.2.3' })
  writeJson(path.join(state.repository, 'dist/package.json'), { name: '@pecot/tools-mcp', version: '1.2.3' })
  respondGit(world, { '-C . remote get-url origin': [{ stdout: `https://github.com/${stateOf(world).originSlug}.git\n` }] })
}

function writeVersionPlan(world: World, plugins: readonly string[]): void {
  const directory = path.join(stateOf(world).repository, '.nx/version-plans')
  mkdirSync(directory, { recursive: true })
  const bumps = plugins.map(plugin => `${plugin}: patch\n`).join('')
  writeFileSync(path.join(directory, 'release.md'), `---\n${bumps}---\n\nシナリオの version plan。\n`)
  git(world, 'add', '--force', '.nx/version-plans')
  git(world, 'commit', '--quiet', '--message', 'version plan')
}

function assertNotReleased(world: World, plugin: string): void {
  assert.notEqual(resultOf(world).status, 0, resultOf(world).output)
  assert.equal(git(world, 'tag', '--list', `${plugin}-v*`).trim(), '')
  assert.equal(git(world, 'status', '--porcelain', '--', `plugins/${plugin}`).trim(), '')
  assert.equal(git(world, 'log', '--format=%s', '-1').trim(), 'version plan')
}

Given(/^(pecot-tools|pecot-workflow|pecot-visual) の(?:版|バージョン)が、([\d.]+) になっている$/, function (this: World, plugin: Plugin, version: string) {
  createPublishRepository(this, plugin, version)
})

Given(/^pecot-tools の版が ([\d.]+) で、HEAD にタグ `([^`]+)` がない$/, function (this: World, version: string, tag: string) {
  createPublishRepository(this, 'pecot-tools', version)
  assert.equal(git(this, 'tag', '--list', tag).trim(), '')
})

Given(literal('`publish-npm.yml` の checkout が、main の最新の commit 1 件だけを取得している'), function (this: World) {
  createPublishRepository(this, 'pecot-tools')
  keepLatestCommit(this)
  assert.throws(() => git(this, 'rev-parse', '--verify', 'HEAD^'))
})

// pnpm-lock.yaml にも追加し、リリースの処理の `pnpm install --frozen-lockfile` を正常終了させる
Given(/^pecot-tools の依存に `([^`]+)` ([\d.]+) があり、`[^`]+` が `[^`]+` に依存している$/, async function (this: World, name: string, version: string) {
  createWorkspace(this, 'pecot-tools')
  const added = await runShell(this, `pnpm --filter @pecot/pecot-tools-cli add ${name}@${version} --lockfile-only`, stateOf(this).repository)
  assert.equal(added.status, 0, added.output)
  // npm パッケージに入れる依存の名前は、dist-manifest.mjs の一覧が決める
  const manifest = path.join(stateOf(this).repository, 'plugins/pecot-tools/cli/bin/dist-manifest.mjs')
  const source = readFileSync(manifest, 'utf8')
  const extended = source.replace(/^const RUNTIME_DEPS = \[/m, start => `${start}'${name}', `)
  assert.notEqual(extended, source)
  writeFileSync(manifest, extended)
  git(this, 'commit', '--quiet', '--all', '--message', `${name} の追加`)
})

Given('HEAD に、pecot-tools のリリースのタグと、そのタグの Release がある', function (this: World) {
  tagHead(this, `pecot-tools-v${pluginVersion(this, 'pecot-tools')}`)
})

Given(literal('pecot-tools のリリースの前の脆弱性の確認が、`audit-mcp-dist.sh` で正常終了している'), async function (this: World) {
  await runReleaseAudit(this, 'pecot-tools')
})

Given('HEAD に pecot-tools のリリースのタグがない', function (this: World) {
  createPublishRepository(this, 'pecot-tools')
  assert.equal(git(this, 'tag', '--points-at', 'HEAD').trim(), '')
})

Given(/^HEAD に、タグ `([^`]+)` と、そのタグの Release がある$/, async function (this: World, tag: string) {
  tagHead(this, tag)
  if (stateOf(this).isGithubReal) await createSandboxRelease(this, tag)
})

Given(/^HEAD に、タグ `([^`]+)` があり、そのタグの Release がない$/, async function (this: World, tag: string) {
  tagHead(this, tag)
  await createSandboxTag(this, tag)
  assertNoSandboxRelease(tag)
})

Given(/^HEAD に、タグ `([^`]+)` がある$/, function (this: World, tag: string) {
  tagHead(this, tag)
})

Given(/^HEAD に、タグ `([^`]+)` だけがある$/, function (this: World, tag: string) {
  tagHead(this, tag)
})

Given(/^`plugins\/pecot-tools` に、git に追加していないファイル `([^`]+)` がある$/, function (this: World, name: string) {
  const file = path.posix.join('plugins/pecot-tools', name)
  const { repository, statusLines } = stateOf(this)
  writeFileSync(path.join(repository, file), '')
  statusLines.push(`?? ${file}`)
})

Given(/^pecot-tools の build が、`([^`]+)` と `([^`]+)` を出力する$/, function (this: World, script: string, sourceMap: string) {
  createPublishRepository(this, 'pecot-tools')
  stateOf(this).buildOutputs = [script, sourceMap]
})

Given(/^`plugins\/pecot-tools` に、コミットしていない変更がある$/, function (this: World) {
  const state = stateOf(this)
  state.changedFile = CHANGED_FILE
  appendFileSync(path.join(state.repository, CHANGED_FILE), '\nコミットしていない変更\n')
})

Given(literal('`libs/workflow-core` に、コミットしていない変更がある'), function (this: World) {
  const state = stateOf(this)
  state.changedFile = 'libs/workflow-core/package.json'
  state.statusLines.push(` M ${state.changedFile}`)
  appendFileSync(path.join(state.repository, state.changedFile), '\n')
})

Given(literal('`libs/text-rules/src/rules.ts` に、コミットしていない変更がある'), function (this: World) {
  const { repository, statusLines } = stateOf(this)
  const file = 'libs/text-rules/src/rules.ts'
  appendFileSync(path.join(repository, file), '\n')
  statusLines.push(` M ${file}`)
})

Given(/^そのタグの Release に、`([^`]+)` が添付されている$/, async function (this: World, name: string) {
  const state = stateOf(this)
  state.attachedBefore = Buffer.from('前の実行で添付したファイル')
  await createSandboxRelease(this, releaseTag(this))
  uploadSandboxAsset(this, name, state.attachedBefore)
})

const recordAudit = async function (this: CiWorld, plugin: Plugin, kind: string): Promise<void> {
  await recordPassedAudit(this, plugin, auditedCommit(this, kind))
}

Given(new RegExp(`^${PLUGIN} の(リリースの前|開発版)の脆弱性の確認が正常終了している$`), recordAudit)
Given(new RegExp(`^${PLUGIN} の(リリースの前|開発版)の脆弱性の確認が、正常終了している$`), recordAudit)

Given(/^pecot-tools のリリースの前の脆弱性の確認が、zod の ([\d.]+) で正常終了している$/, async function (this: CiWorld, version: string) {
  setLatestVersion(this, 'zod', version)
  await recordPassedAudit(this, 'pecot-tools', auditedCommit(this, 'リリースの前'))
})

Given(/^確認の後に、npm の zod の最新のバージョンが ([\d.]+) になった$/, function (this: World, version: string) {
  setLatestVersion(this, 'zod', version)
})

// npm に公開せず、確認の時点の記録の指紋を、今の npm のレジストリで解決した依存の指紋と異なる値に書き換える
Given('確認の後に、一緒にインストールされるパッケージのバージョンが、npm で更新された', function (this: World) {
  const recordPath = ['pecot-tools', 'pecot-workflow', 'pecot-visual'].map(plugin => auditRecordPath(this, plugin)).find(file => existsSync(file))
  assert.ok(recordPath !== undefined)
  const record = readJson(recordPath)
  assert.ok(isRecord(record['dist']))
  writeJson(recordPath, { ...record, dist: { ...record['dist'], fingerprint: MISMATCHED_FINGERPRINT } })
})

Given(/^main に、(pecot-tools|pecot-workflow|pecot-visual) の(?: |バージョンを patch で更新する )version plan がある$/, function (this: World, plugin: Plugin) {
  if (stateOf(this).repository === '') createPublishRepository(this, plugin)
  writeVersionPlan(this, [plugin])
})

Given('main に、pecot-tools と pecot-coordinator の version plan がある', function (this: World) {
  createPublishRepository(this, 'pecot-tools')
  writeVersionPlan(this, ['pecot-tools', 'pecot-coordinator'])
})

Given(literal('GitHub に、タグ `pecot-tools-v1.2.3` の Release がある'), function (this: CiWorld) {
  createDistribution(this)
  assert.equal(stateOf(this).isReleaseMissing, false)
})

Given(/^GitHub に、タグ `pecot-tools-v1\.2\.3` の Release が(?:無い|ない)$/, function (this: CiWorld) {
  createDistribution(this)
  stateOf(this).isReleaseMissing = true
})

Given(literal('`npm pack` が、`pecot-tools-mcp-1.2.3.tgz` を作成する'), function (this: CiWorld) {
  stateOf(this).packMode = 'create'
})

// 確認の時点の zod のバージョンを、確認の後に更新する
Given('脆弱性の確認の後に、pecot-tools の依存の新しいバージョンが npm に公開された', async function (this: CiWorld) {
  createPublishRepository(this, 'pecot-tools', '1.2.3')
  tagHead(this, 'pecot-tools-v1.2.3')
  setLatestVersion(this, 'zod', '4.6.7')
  await recordPassedAudit(this, 'pecot-tools', auditedCommit(this, 'リリースの前'))
  setLatestVersion(this, 'zod', '4.6.8')
})

Given(literal('`npm pack` が正常終了する'), function (this: CiWorld) {
  createDistribution(this)
  stateOf(this).packMode = 'create'
})

Given(literal('`pecot-tools-mcp-1.2.3.tgz` は作成されない'), function (this: CiWorld) {
  stateOf(this).packMode = 'missing'
})

When(/^`release\.yml` が、?\s?pecot-tools の npm パッケージを Release に添付する$/, async function (this: CiWorld, commandLine: string) {
  const bin = path.join(stateOf(this).root, 'bin')
  const { GIT_DOUBLE = '', PATH = '' } = this.environment
  const { status, output } = commandLine.includes('publish-mcp-dist.sh')
    ? await runPublish(this, 'pecot-tools', commandLine)
    : await runCommandLine(this, commandLine, { GIT_DOUBLE, PATH: `${bin}${path.delimiter}${PATH}` })
  this.runs.push({ status, stdout: output, stderr: '' })
})

When(/^`(?:release|publish-npm)\.yml` が `bash plugins\/(pecot-tools|pecot-workflow|pecot-visual)\/cli\/bin\/publish-mcp-dist\.sh(?: --dry-run)?` を実行する$/, async function (this: CiWorld, plugin: Plugin, commandLine: string) {
  const { status, output } = await runPublish(this, plugin, commandLine)
  this.runs.push({ status, stdout: output, stderr: '' })
})

When('開発者が、version plan のあるコミットで、`release.yml` を本番で実行する', async function (this: World, input: string) {
  assert.deepEqual(JSON.parse(input), { 'dry-run': false })
  await runRelease(this)
})

Then(/^Release に `([^`]+)` が添付される$/, function (this: World, name: string) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  if (stateOf(this).isGithubReal) {
    const assets = sandboxAssets(this)
    assert.deepEqual(assets.keys().toArray(), [name])
    for (const asset of assets.values()) assert.ok(filesOf(asset).includes('package/package.json'))
    return
  }
  const upload = ghCalls(this).find(call => call.startsWith('release upload'))
  const [tag, file, ...options] = (upload ?? '').split(' ').slice(2)
  const plugin = name.replace(/-mcp-.*$/, '')
  assert.equal(tag, `${plugin}-v${pluginVersion(this, plugin)}`)
  assert.ok(file !== undefined && path.isAbsolute(file) && path.basename(file) === name, upload)
  assert.deepEqual(options, ['--clobber', '-R', stateOf(this).originSlug])
  const files = filesOf(readFileSync(assetPath(this, name)))
  assert.ok(files.includes('package/package.json'), files.join('\n'))
})

Then('添付された npm パッケージに、ビルドした MCP サーバと workflow-core が含まれる', function (this: World) {
  const tarball = assetPath(this, `pecot-workflow-mcp-${pluginVersion(this, 'pecot-workflow')}.tgz`)
  const read = (file: string): string => execFileSync('tar', ['-xzOf', tarball, `package/${file}`], { encoding: 'utf8' })
  assert.equal(read('cli/dist/main.js'), '// pecot-workflow build\n')
  assert.equal(read('vendor/workflow-core/dist/index.js'), '// workflow-core build\n')
})

Then(/^(?:`tag` に|タグ) `([^`]+)` を指定して、`publish-npm\.yml` が起動される$/, async function (this: World, tag: string) {
  if (stateOf(this).isGithubReal) {
    await assertSandboxWorkflowStarted(this, tag)
    return
  }
  const calls = ghCalls(this)
  assert.deepEqual(calls.map(call => call.split(' ').slice(0, 2).join(' ')), ['release view', 'release upload', 'workflow run'], calls.join('\n'))
  assert.equal(calls[0], `release view ${tag} -R ${stateOf(this).originSlug}`)
  assert.equal(calls[2], `workflow run publish-npm.yml -f tag=${tag} --ref ${tag} -R ${stateOf(this).originSlug}`)
})

Then(/^終了コードが (\d+) になる$/, function (this: World, status: string) {
  assert.equal(resultOf(this).status, Number(status), resultOf(this).output)
})

Then(/^Release に npm パッケージが添付されず、`publish-npm\.yml` も起動されない$/, function (this: World) {
  assertNothingPublished(this)
})

Then(literal('「OS か CPU を限定する依存は同梱できません」と `node_modules/fsevents` が表示される'), function (this: World) {
  assert.ok(resultOf(this).output.includes('ERROR: OS か CPU を限定する依存は同梱できません:\nnode_modules/fsevents\n'), resultOf(this).output)
})

Then('「npm pack が tgz を作りませんでした」が表示される', function (this: World) {
  assert.match(resultOf(this).output, /^ERROR: npm pack が tgz を作りませんでした: \S+pecot-tools-mcp-1\.2\.3\.tgz$/m)
})

Then(/^「(HEAD に pecot-tools-v1\.2\.3 が無いため|監査した依存ツリーと配布ツリーが一致しません|監査未実施のため中止)」が表示される$/, function (this: World, message: string) {
  assert.ok(resultOf(this).output.includes(message), resultOf(this).output)
})

Then(/^`((?:plugins|libs)\/[^`]+)` が表示される$/, function (this: World, file: string) {
  const line = stateOf(this).statusLines.find(candidate => candidate.endsWith(` ${file}`))
  assert.ok(line !== undefined)
  assert.ok(resultOf(this).output.includes(`${line}\n`), resultOf(this).output)
})

Then(/^npm パッケージの中身の一覧に、`([^`]+)` が表示され(る|ない)$/, function (this: World, file: string, ending: string) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  assert.equal(listedFiles(this).includes(file), ending === 'る', resultOf(this).output)
})

// release not found は、gh が標準エラーに出力する文
function assertReleaseNotFound(world: World): void {
  assert.match(resultOf(world).output, /ERROR: Release \S+ を確認できません: release not found/)
}

Then(/^終了コードが (\d+) になり、`gh release view` のエラーの出力が表示される$/, function (this: World, status: string) {
  assert.equal(resultOf(this).status, Number(status), resultOf(this).output)
  assertReleaseNotFound(this)
})

Then(literal('「Release pecot-tools-v1.2.3 を確認できません」と、`gh release view` のエラーの出力が表示される'), function (this: World) {
  assertReleaseNotFound(this)
})

Then(/^(Release を作成した後に、)?`tag` に `([^`]+)` を指定して `attach-mcp-tgz\.yml` を起動する案内が表示される$/, function (this: World, creation: string | null, tag: string) {
  const { output } = resultOf(this)
  assert.ok(output.includes(`gh workflow run attach-mcp-tgz.yml -f tag=${tag} --ref main -R ${stateOf(this).originSlug}`), output)
  assert.equal(output.includes('Release が無いときは、Release を作成した後に'), creation !== null, output)
})

Then('npm パッケージのファイル名と、中身のファイルの一覧が表示される', function (this: World) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  assert.ok(resultOf(this).output.includes(`==> tgz: ${packageName(this)}\n`), resultOf(this).output)
  const files = listedFiles(this)
  for (const file of ['package.json', 'cli/dist/main.js', 'node_modules/zod/package.json', 'LICENSE']) assert.ok(files.includes(file), files.join('\n'))
})

Then(/^`gh release upload` と `gh workflow run publish-npm\.yml` のコマンドが表示される$/, function (this: World) {
  const tag = `pecot-tools-v${pluginVersion(this, 'pecot-tools')}`
  const { output } = resultOf(this)
  assert.ok(output.includes(`    gh release upload ${tag} ${packageName(this)} --clobber -R ${stateOf(this).originSlug}\n`), output)
  assert.ok(output.includes(`    gh workflow run publish-npm.yml -f tag=${tag} --ref ${tag} -R ${stateOf(this).originSlug}\n`), output)
})

Then(/^終了コードが (\d+) になり、変更したファイルのパスが表示される$/, function (this: World, status: string) {
  assert.equal(resultOf(this).status, Number(status), resultOf(this).output)
  assert.ok(resultOf(this).output.includes(` M ${stateOf(this).changedFile}\n`), resultOf(this).output)
})

Then(/^終了コードが (\d+) になり、Release の `([^`]+)` が置き換えられる$/, function (this: World, status: string, name: string) {
  assert.equal(resultOf(this).status, Number(status), resultOf(this).output)
  const { attachedBefore } = stateOf(this)
  assert.ok(attachedBefore !== undefined)
  const assets = sandboxAssets(this)
  assert.deepEqual(assets.keys().toArray(), [name])
  for (const asset of assets.values()) {
    assert.notDeepEqual(asset, attachedBefore)
    assert.ok(filesOf(asset).includes('package/package.json'))
  }
})

Then(/^中身の一覧に、`cli\/src\/` のファイルと、拡張子が `\.map`・`\.pem` のファイルがない$/, function (this: World) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  const files = listedFiles(this)
  assert.ok(files.includes('cli/dist/main.js'), files.join('\n'))
  // 同梱した依存のパッケージは、公開された中身のまま含む
  const own = files.filter(file => !file.startsWith('node_modules/'))
  assert.deepEqual(own.filter(file => file.startsWith('cli/src/') || /\.(?:map|pem)$/.test(file)), [])
})

Then(/^終了コードが (\d+) になり、確認した依存と npm パッケージの依存の不一致が表示される$/, function (this: World, status: string) {
  assert.equal(resultOf(this).status, Number(status), resultOf(this).output)
  assert.ok(resultOf(this).output.includes('監査した依存ツリーと配布ツリーが一致しません'), resultOf(this).output)
})

// 記録の指紋だけが異なることを、npm パッケージの依存の指紋が確認の時点の指紋と同じことで確認する
Then('比較した npm パッケージの依存が、確認の時点の依存と一致する', function (this: World) {
  assert.ok(resultOf(this).output.includes(`監査 ${MISMATCHED_FINGERPRINT} / 配布 ${stateOf(this).auditedFingerprint}`), resultOf(this).output)
})

// eslint-disable-next-line security/detect-non-literal-regexp -- 引数は、このファイルの定数
Then(new RegExp(`^(${PLUGIN.slice(1, -1)}|pecot-coordinator) のリリースのコミットとタグが作成されない$`), function (this: World, plugin: string) {
  assertNotReleased(this, plugin)
})

Then('同じ実行でリリースする pecot-coordinator のリリースのコミットとタグも作成されない', function (this: World) {
  assertNotReleased(this, 'pecot-coordinator')
})

Then(/^pecot-tools の `plugin\.json` のバージョンが ([\d.]+) になる$/, function (this: World, version: string) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  assert.equal(pluginVersion(this, 'pecot-tools'), version)
})

Then(/^pecot-tools の `\.mcp\.json` が `([^`]+)` を指定する$/, function (this: World, specifier: string) {
  const servers = readJson(path.join(stateOf(this).repository, 'plugins/pecot-tools/.mcp.json'))['mcpServers']
  assert.ok(isRecord(servers) && isRecord(servers['pecot-tools']))
  const launched = servers['pecot-tools']['args']
  assert.ok(Array.isArray(launched) && launched.includes(specifier), JSON.stringify(launched))
})
