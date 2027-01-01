/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { World } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { releaseRepositoryOf, respondGit, useReleaseRepository } from './world.ts'
import { assetPath, auditedCommit, auditRecordPath, createPublishRepository, createWorkspace, failureLog, ghCalls, git, isRecord, isSystem, keepLatestCommit, pluginManifestPath, pluginVersion, readJson, recordPassedAudit, REPO_ROOT, resultOf, runCommandLine, runPublish, runShell, saveResult, setLatestVersion, stateOf, tagHead, writeJson } from './mcp-release-repository.ts'
import type { Plugin } from './mcp-release-repository.ts'
import { assertNoSandboxRelease, assertNothingPublishedToSandbox, assertSandboxWorkflowStarted, createSandboxRelease, createSandboxTag, sandboxAssets, uploadSandboxAsset } from './sandbox-release.ts'
import { runReleaseAudit, useAdvisoryRegistry } from './mcp-audit.steps.ts'
import { assertReleaseVersion, setReleaseVersion } from './release-versions.steps.ts'

const INDENT = ' '.repeat(4)
const PLUGIN = '(pecot-tools|pecot-workflow|pecot-visual)'
const VERSION = String.raw`([\d.]+)`
const OPTIONAL_VERSION = /(?: (1\.2\.\d))?/.source
const ONLY = /(?:だけ)?/.source
const MISMATCHED_FINGERPRINT = 'f'.repeat(64)

// OS を限定する fsevents に依存するパッケージ
const DEPENDS_ON_FSEVENTS = { name: 'chokidar', version: '3.6.0' }

// npm パッケージの作成を省略し、作成済みの内容だけを添付する Scenario
const distributedWorlds = new WeakSet<World>()

// 引数は、このファイルの定数だけにする
function sentence(pattern: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 引数は、このファイルの定数
  return new RegExp(`^${pattern}$`)
}

function tarballName(world: World, plugin: string): string {
  return `${plugin}-mcp-${pluginVersion(world, plugin)}.tgz`
}

// 出力の「tgz の中身」の見出しの後に、4 個の空白で字下げして並ぶファイルのパス
function listedFiles(world: CiWorld): readonly string[] {
  assert.equal(resultOf(world).status, 0, resultOf(world).output)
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

// npm パッケージの中身のうち、プラグインのファイル。同梱した依存のパッケージは、公開された中身のまま含む
function ownFiles(world: CiWorld): readonly string[] {
  const files = listedFiles(world)
  assert.ok(files.includes('cli/dist/main.js'), files.join('\n'))
  return files.filter(file => !file.startsWith('node_modules/'))
}

function releaseTag(world: World): string {
  const { plugin } = stateOf(world)
  return `${plugin}-v${pluginVersion(world, plugin)}`
}

function filesOf(tarball: Buffer): readonly string[] {
  return execFileSync('tar', ['-tz'], { input: tarball, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')
}

function attachedFile(world: World, file: string): string {
  const name = tarballName(world, stateOf(world).plugin)
  return execFileSync('tar', ['-xzOf', assetPath(world, name), `package/${file}`], { encoding: 'utf8' })
}

// git と npm の実物を使用せずに、build 済みの npm パッケージの内容と、バージョン 1.2.3 の pecot-tools を作成する
function createDistribution(world: CiWorld): void {
  const state = stateOf(world)
  if (state.repository !== '') return
  useReleaseRepository(world, 'publish')
  distributedWorlds.add(world)
  state.repository = path.join(state.root, 'repository')
  for (const script of ['attach-mcp-tgz.sh', 'origin-slug.mjs']) {
    cpSync(path.join(REPO_ROOT, 'libs/repo/ci/bin', script), path.join(state.repository, 'libs/repo/ci/bin', script))
  }
  writeJson(pluginManifestPath(world, 'pecot-tools'), { name: 'pecot-tools', version: '1.2.3' })
  writeJson(path.join(state.repository, 'dist/package.json'), { name: '@pecot/tools-mcp', version: '1.2.3' })
  respondGit(world, { '-C . remote get-url origin': [{ stdout: `https://github.com/${stateOf(world).originSlug}.git\n` }] })
}

// リリースの処理が、build の後の npm パッケージの作成から npm への公開の開始までに実行するコマンド
async function attachPackage(world: CiWorld): Promise<void> {
  const state = stateOf(world)
  if (distributedWorlds.has(world)) {
    const { GIT_DOUBLE = '', PATH = '' } = world.environment
    await runCommandLine(world, 'libs/repo/ci/bin/attach-mcp-tgz.sh --dist=dist --tag=pecot-tools-v1.2.3 --package=@pecot/tools-mcp --version=1.2.3 --repo-root=.', {
      GIT_DOUBLE,
      PATH: `${path.join(state.root, 'bin')}${path.delimiter}${PATH}`,
    })
    return
  }
  // build の結果を写したリポジトリでは、build を省略する
  const isBuilt = !isSystem(world) && !hasWorkspace(world)
  await runPublish(world, state.plugin, `bash plugins/${state.plugin}/cli/bin/publish-mcp-dist.sh${isBuilt ? ' --skip-build' : ''}`)
}

function hasWorkspace(world: World): boolean {
  return Object.keys(stateOf(world).workspaceEnvironment).length > 0
}

function writeVersionPlan(world: World, plugins: readonly string[]): void {
  const directory = path.join(stateOf(world).repository, '.nx/version-plans')
  mkdirSync(directory, { recursive: true })
  const bumps = plugins.map(plugin => `${plugin}: patch\n`).join('')
  writeFileSync(path.join(directory, 'release.md'), `---\n${bumps}---\n\nシナリオの version plan。\n`)
  git(world, 'add', '--force', '.nx/version-plans')
  git(world, 'commit', '--quiet', '--message', 'version plan')
}

// ファイルを変更し、git status の行を保存する。@system の Scenario では、git のテストダブルがこの行を応答する
function changeFile(world: World, mark: ' M' | '??', file: string): void {
  const state = stateOf(world)
  appendFileSync(path.join(state.repository, file), '\n')
  state.changedLine = `${mark} ${file}`
  state.statusLines.push(state.changedLine)
}

Given(sentence(`${PLUGIN} のバージョンが、${VERSION} になっている`), function (this: CiWorld, plugin: Plugin, version: string) {
  if (releaseRepositoryOf(this) === 'versions') setReleaseVersion(this, plugin, version)
  else createPublishRepository(this, plugin, version)
})

Given('開発版を公開する環境に、main の最新の commit だけがある', function (this: World) {
  createPublishRepository(this, 'pecot-tools')
  keepLatestCommit(this)
  assert.throws(() => git(this, 'rev-parse', '--verify', 'HEAD^'))
})

// pnpm-lock.yaml にも追加し、リリースの処理の `pnpm install --frozen-lockfile` を正常終了させる
Given('pecot-tools の依存に、macOS だけで動作する fsevents が含まれている', async function (this: World) {
  const { name, version } = DEPENDS_ON_FSEVENTS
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

Given(sentence(`${PLUGIN}${OPTIONAL_VERSION} のリリースのタグ${ONLY}がある`), function (this: World, plugin: Plugin, version: string | null) {
  if (stateOf(this).repository === '') createPublishRepository(this, plugin, version ?? undefined)
  tagHead(this, `${plugin}-v${version ?? pluginVersion(this, plugin)}`)
})

Given('pecot-tools のリリースのタグが無い', function (this: World) {
  if (stateOf(this).repository === '') createPublishRepository(this, 'pecot-tools')
  assert.equal(git(this, 'tag', '--points-at', 'HEAD').trim(), '')
})

// gh のテストダブルは、Release があると応答する
Given(sentence(`${PLUGIN}${OPTIONAL_VERSION} の Release がある`), async function (this: CiWorld, _plugin: Plugin, _version: string | null) {
  if (stateOf(this).isGithubReal) await createSandboxRelease(this, releaseTag(this))
  else createDistribution(this)
  assert.equal(stateOf(this).isReleaseMissing, false)
})

Given('pecot-tools 1.2.3 の Release が無い', async function (this: CiWorld) {
  if (stateOf(this).isGithubReal) {
    await createSandboxTag(this, releaseTag(this))
    assertNoSandboxRelease(releaseTag(this))
    return
  }
  createDistribution(this)
  stateOf(this).isReleaseMissing = true
})

Given('pecot-tools 1.2.3 の Release に、前の実行の npm パッケージが添付されている', async function (this: World) {
  const state = stateOf(this)
  state.attachedBefore = Buffer.from('前の実行で添付したファイル')
  await createSandboxRelease(this, releaseTag(this))
  uploadSandboxAsset(this, tarballName(this, state.plugin), state.attachedBefore)
})

Given('npm パッケージの作成が、正常に終了する', function (this: CiWorld) {
  createDistribution(this)
  stateOf(this).packMode = 'create'
})

Given('npm パッケージのファイルが作成される', function (this: CiWorld) {
  stateOf(this).packMode = 'create'
})

Given('npm パッケージのファイルが作成されない', function (this: CiWorld) {
  stateOf(this).packMode = 'missing'
})

Given('pecot-tools の build が、MCP サーバの実行ファイルとソースマップを出力する', function (this: World) {
  createPublishRepository(this, 'pecot-tools')
  stateOf(this).buildOutputs = ['cli/dist/main.js', 'cli/dist/main.js.map']
})

Given('pecot-tools に、コミットしていない変更がある', function (this: World) {
  changeFile(this, ' M', 'plugins/pecot-tools/cli/docs/mcp-dist-README.md')
})

Given('pecot-tools に、git に追加していないファイルがある', function (this: World) {
  changeFile(this, '??', 'plugins/pecot-tools/cli/src/new.ts')
})

Given('pecot-workflow が同梱する workflow-core に、コミットしていない変更がある', function (this: World) {
  changeFile(this, ' M', 'libs/workflow-core/package.json')
})

Given('pecot-visual が同梱する text-rules に、コミットしていない変更がある', function (this: World) {
  changeFile(this, ' M', 'libs/text-rules/src/rules.ts')
})

// 依存を追加した Scenario では、脆弱性の確認の処理を実行する。ほかの Scenario では、確認の結果の記録だけを作成する
Given(sentence(`${PLUGIN} の(リリースの前|開発版)の脆弱性の確認が、正常に終了している`), async function (this: CiWorld, plugin: Plugin, kind: string) {
  if (hasWorkspace(this)) await runReleaseAudit(this, plugin)
  else await recordPassedAudit(this, plugin, auditedCommit(this, kind))
})

Given(sentence(`pecot-tools のリリースの前の脆弱性の確認が、zod ${VERSION} で正常に終了している`), async function (this: CiWorld, version: string) {
  setLatestVersion(this, 'zod', version)
  await recordPassedAudit(this, 'pecot-tools', auditedCommit(this, 'リリースの前'))
})

Given(sentence(`脆弱性の確認の後に、zod ${VERSION} が npm に公開された`), function (this: World, version: string) {
  setLatestVersion(this, 'zod', version)
})

Given('脆弱性の確認の後に、pecot-tools の依存の新しいバージョンが npm に公開された', async function (this: CiWorld) {
  createPublishRepository(this, 'pecot-tools', '1.2.3')
  tagHead(this, releaseTag(this))
  setLatestVersion(this, 'zod', '4.6.7')
  await recordPassedAudit(this, 'pecot-tools', auditedCommit(this, 'リリースの前'))
  setLatestVersion(this, 'zod', '4.6.8')
})

// npm に公開せず、確認の時点の記録の指紋を、今の npm のレジストリで解決した依存の指紋と異なる値に書き換える
Given('脆弱性の確認の後に、一緒にインストールされるパッケージのバージョンが更新された', function (this: World) {
  const recordPath = auditRecordPath(this, stateOf(this).plugin)
  const record = readJson(recordPath)
  assert.ok(isRecord(record['dist']))
  writeJson(recordPath, { ...record, dist: { ...record['dist'], fingerprint: MISMATCHED_FINGERPRINT } })
  stateOf(this).recordedFingerprint = MISMATCHED_FINGERPRINT
})

Given(/^main に、(pecot-tools|pecot-workflow) の(?: |バージョンを patch で更新する )version plan がある$/, function (this: World, plugin: Plugin) {
  if (stateOf(this).repository === '') createPublishRepository(this, plugin)
  writeVersionPlan(this, [plugin])
})

Given('main に、pecot-tools と pecot-coordinator の version plan がある', function (this: World) {
  createPublishRepository(this, 'pecot-tools')
  writeVersionPlan(this, ['pecot-tools', 'pecot-coordinator'])
})

When(/^GitHub が、(?:リリース|pecot-tools )の npm パッケージの添付を開始する$/, async function (this: CiWorld) {
  await attachPackage(this)
})

When('開発者が、npm パッケージを公開せずに、公開の内容を確認する', async function (this: CiWorld) {
  const { plugin } = stateOf(this)
  await runPublish(this, plugin, `bash plugins/${plugin}/cli/bin/publish-mcp-dist.sh --dry-run${isSystem(this) ? '' : ' --skip-build'}`)
})

// nx release のうち、バージョンの更新までを実行する。続く changelog と publish は、GitHub と npm に接続する
When('開発者が、version plan のあるプラグインのリリースを開始する', async function (this: CiWorld) {
  const result = await runShell(this, 'node_modules/.bin/nx release version --verbose', stateOf(this).repository, { PECOT_AUDIT_REGISTRY: await useAdvisoryRegistry(this) })
  saveResult(this, result)
})

Then('リリースが中止される', function (this: CiWorld) {
  assert.notEqual(resultOf(this).status, 0, resultOf(this).output)
})

Then('リリースが続行される', function (this: CiWorld) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
})

Then(sentence(`Release に、${PLUGIN} ${VERSION} の npm パッケージが添付される`), function (this: CiWorld, plugin: string, version: string) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
  const name = `${plugin}-mcp-${version}.tgz`
  if (stateOf(this).isGithubReal) {
    const assets = sandboxAssets(this)
    assert.deepEqual(assets.keys().toArray(), [name])
    for (const asset of assets.values()) assert.ok(filesOf(asset).includes('package/package.json'))
    return
  }
  const upload = ghCalls(this).find(call => call.startsWith('release upload'))
  const [tag, file, ...options] = (upload ?? '').split(' ').slice(2)
  assert.equal(tag, `${plugin}-v${version}`)
  assert.ok(file !== undefined && path.isAbsolute(file) && path.basename(file) === name, upload)
  assert.deepEqual(options, ['--clobber', '-R', stateOf(this).originSlug])
  const files = filesOf(readFileSync(assetPath(this, name)))
  assert.ok(files.includes('package/package.json'), files.join('\n'))
})

Then('前の実行の npm パッケージが、新しい npm パッケージに置き換えられる', function (this: World) {
  const { attachedBefore, plugin } = stateOf(this)
  assert.ok(attachedBefore !== undefined)
  const assets = sandboxAssets(this)
  assert.deepEqual(assets.keys().toArray(), [tarballName(this, plugin)])
  for (const asset of assets.values()) {
    assert.notDeepEqual(asset, attachedBefore)
    assert.ok(filesOf(asset).includes('package/package.json'))
  }
})

Then('添付された npm パッケージに、build した MCP サーバが含まれる', function (this: World) {
  assert.equal(attachedFile(this, 'cli/dist/main.js'), '// pecot-workflow build\n')
})

Then('添付された npm パッケージに、build した workflow-core が含まれる', function (this: World) {
  assert.equal(attachedFile(this, 'vendor/workflow-core/dist/index.js'), '// workflow-core build\n')
})

// npm への公開は、リリースのタグを指定して起動した publish-npm.yml が行う
async function assertPublishStarted(world: World, tag: string): Promise<void> {
  if (stateOf(world).isGithubReal) {
    await assertSandboxWorkflowStarted(world, tag)
    return
  }
  const calls = ghCalls(world)
  assert.deepEqual(calls.map(call => call.split(' ').slice(0, 2).join(' ')), ['release view', 'release upload', 'workflow run'], calls.join('\n'))
  assert.equal(calls[0], `release view ${tag} -R ${stateOf(world).originSlug}`)
  assert.equal(calls[2], `workflow run publish-npm.yml -f tag=${tag} --ref ${tag} -R ${stateOf(world).originSlug}`)
}

Then(sentence(`${PLUGIN} ${VERSION} の npm への公開が開始される`), async function (this: World, plugin: string, version: string) {
  await assertPublishStarted(this, `${plugin}-v${version}`)
})

Then('リリースと同じタグを指定して、`publish-npm.yml` が起動される', async function (this: World) {
  await assertPublishStarted(this, releaseTag(this))
})

// npm パッケージの添付も、npm への公開の開始も行われない
Then('npm パッケージが公開されない', function (this: World) {
  if (stateOf(this).isGithubReal) {
    assertNothingPublishedToSandbox(this, releaseTag(this))
    return
  }
  const calls = ghCalls(this)
  assert.deepEqual(calls.filter(call => call.startsWith('release upload') || call.startsWith('workflow run')), [], calls.join('\n'))
})

Then('OS か CPU を限定する依存として、fsevents が表示される', function (this: CiWorld) {
  assert.ok(resultOf(this).output.includes('ERROR: OS か CPU を限定する依存は同梱できません:\nnode_modules/fsevents\n'), resultOf(this).output)
})

Then('npm パッケージのファイルが作成されなかったことを示すメッセージが表示される', function (this: CiWorld) {
  assert.match(resultOf(this).output, /^ERROR: npm pack が tgz を作りませんでした: \S+pecot-tools-mcp-1\.2\.3\.tgz$/m)
})

Then('pecot-tools 1.2.3 のリリースのタグが無いことを示すメッセージが表示される', function (this: CiWorld) {
  assert.ok(resultOf(this).output.includes('HEAD に pecot-tools-v1.2.3 が無いため'), resultOf(this).output)
})

Then(/^(?:コミット|git に追加)していないファイルのパスが表示される$/, function (this: CiWorld) {
  const { changedLine } = stateOf(this)
  assert.notEqual(changedLine, '')
  assert.ok(resultOf(this).output.includes(`${changedLine}\n`), resultOf(this).output)
})

Then('npm パッケージの中身に、MCP サーバの実行ファイルがある', function (this: CiWorld) {
  assert.ok(ownFiles(this).includes('cli/dist/main.js'))
})

Then('npm パッケージの中身に、MCP サーバのソースコードが無い', function (this: CiWorld) {
  assert.deepEqual(ownFiles(this).filter(file => file.startsWith('cli/src/')), [])
})

Then('npm パッケージの中身に、ソースマップが無い', function (this: CiWorld) {
  assert.deepEqual(ownFiles(this).filter(file => file.endsWith('.map')), [])
})

Then('npm パッケージの中身に、証明書が無い', function (this: CiWorld) {
  assert.deepEqual(ownFiles(this).filter(file => file.endsWith('.pem')), [])
})

// release not found は、gh が標準エラーに出力する文
Then('Release を確認できない理由が表示される', function (this: CiWorld) {
  assert.match(resultOf(this).output, /ERROR: Release pecot-tools-v1\.2\.3 を確認できません: release not found/)
})

Then(/^(Release を作成した後に )?`attach-mcp-tgz\.yml` を起動する案内が表示される$/, function (this: CiWorld, creation: string | null) {
  const { output } = resultOf(this)
  assert.ok(output.includes(`gh workflow run attach-mcp-tgz.yml -f tag=pecot-tools-v1.2.3 --ref main -R ${stateOf(this).originSlug}`), output)
  assert.equal(output.includes('Release が無いときは、Release を作成した後に'), creation !== null, output)
})

Then('npm パッケージのファイル名が表示される', function (this: CiWorld) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  const name = tarballName(this, stateOf(this).plugin)
  assert.ok(resultOf(this).output.includes(`==> tgz: ${name}\n`), resultOf(this).output)
})

Then('npm パッケージの中身のファイルの一覧が表示される', function (this: CiWorld) {
  const files = listedFiles(this)
  assert.deepEqual(['package.json', 'cli/dist/main.js', 'node_modules/zod/package.json', 'LICENSE'].filter(file => !files.includes(file)), [], files.join('\n'))
})

Then('Release への添付と npm への公開を開始するコマンドが表示される', function (this: CiWorld) {
  const tag = releaseTag(this)
  const { originSlug, plugin } = stateOf(this)
  const { output } = resultOf(this)
  assert.ok(output.includes(`    gh release upload ${tag} ${tarballName(this, plugin)} --clobber -R ${originSlug}\n`), output)
  assert.ok(output.includes(`    gh workflow run publish-npm.yml -f tag=${tag} --ref ${tag} -R ${originSlug}\n`), output)
})

// 確認の記録の指紋だけを書き換えた Scenario では、npm パッケージの依存の指紋が、確認の時点の指紋と同じことも確認する
Then('確認した依存と npm パッケージの依存の不一致が表示される', function (this: CiWorld) {
  const { auditedFingerprint, recordedFingerprint } = stateOf(this)
  const compared = recordedFingerprint === '' ? '' : `監査 ${recordedFingerprint} / 配布 ${auditedFingerprint}`
  const { output } = resultOf(this)
  assert.ok(output.includes('監査した依存ツリーと配布ツリーが一致しません') && output.includes(compared), output)
})

Then(sentence(`(${PLUGIN.slice(1, -1)}|pecot-coordinator) のリリースのコミットとタグが作成されない`), function (this: World, plugin: string) {
  assert.equal(git(this, 'tag', '--list', `${plugin}-v*`).trim(), '')
  assert.equal(git(this, 'status', '--porcelain', '--', `plugins/${plugin}`).trim(), '')
  assert.equal(git(this, 'log', '--format=%s', '-1').trim(), 'version plan')
})

Then(sentence(`${PLUGIN} のバージョンが、${VERSION} になる`), function (this: CiWorld, plugin: Plugin, version: string) {
  if (releaseRepositoryOf(this) === 'versions') {
    assertReleaseVersion(this, plugin, version)
    return
  }
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  assert.equal(pluginVersion(this, plugin), version)
})

Then(sentence(`pecot-tools が起動する npm パッケージのバージョンが、${VERSION} になる`), function (this: World, version: string) {
  const servers = readJson(path.join(stateOf(this).repository, 'plugins/pecot-tools/.mcp.json'))['mcpServers']
  assert.ok(isRecord(servers) && isRecord(servers['pecot-tools']))
  const launched = servers['pecot-tools']['args']
  assert.ok(Array.isArray(launched) && launched.includes(`@pecot/tools-mcp@${version}`), JSON.stringify(launched))
})
