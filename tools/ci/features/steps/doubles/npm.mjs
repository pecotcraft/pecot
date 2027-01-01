#!/usr/bin/env node
/* eslint-disable security/detect-non-literal-fs-filename -- テストダブルのディレクトリと、引数の npm パッケージだけを読む */
// npm のテストダブル。view と publish は NPM_TEST_DOUBLE_DIR の registry.json で応答し、ほかのコマンドは npm の実物に渡す。
// NPM_TEST_DOUBLE_PACK があれば、pack にも応答する。missing のときは、正常終了して tgz を作成しない
// NPM_TEST_DOUBLE_INSTALL があれば、install にも応答する。そのディレクトリから解決した依存を写し、package-lock.json を作成する
// NPM_TEST_DOUBLE_DIR に audit.json があれば、audit にも応答する
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'

const root = process.env.NPM_TEST_DOUBLE_DIR ?? ''
const registryFile = path.join(root, 'registry.json')
const [command, ...rest] = process.argv.slice(2)

// registry.json は、パッケージの名前ごとに、公開したバージョンの一覧と dist-tag を保存する
function readRegistry() {
  const stored = JSON.parse(readFileSync(registryFile, 'utf8'))
  return new Map(Object.entries(stored))
}

function view([spec = '', field = '']) {
  const separator = spec.lastIndexOf('@')
  const name = separator > 0 ? spec.slice(0, separator) : spec
  const version = separator > 0 ? spec.slice(separator + 1) : ''
  const entry = readRegistry().get(name) ?? { versions: [], tags: {} }
  if (field.startsWith('dist-tags.')) {
    process.stdout.write(`${new Map(Object.entries(entry.tags)).get(field.slice('dist-tags.'.length)) ?? ''}\n`)
    return 0
  }
  if (entry.versions.includes(version)) {
    process.stdout.write(`${JSON.stringify(version)}\n`)
    return 0
  }
  process.stdout.write(`${JSON.stringify({ error: { code: 'E404', summary: `No match found for version ${version}` } })}\n`)
  return 1
}

function publish(arguments_) {
  appendFileSync(path.join(root, 'calls.log'), `publish ${arguments_.join(' ')}\n`)
  if (arguments_.includes('--dry-run')) return 0
  const file = arguments_.find(argument => argument.endsWith('.tgz')) ?? ''
  const extracted = spawnSync('tar', ['-xOzf', file, 'package/package.json'], { encoding: 'utf8' })
  if (extracted.status !== 0) {
    process.stderr.write(extracted.stderr)
    return 1
  }
  const manifest = JSON.parse(extracted.stdout)
  const tagIndex = arguments_.indexOf('--tag')
  const tag = tagIndex === -1 ? 'latest' : arguments_.at(tagIndex + 1)
  const registry = readRegistry()
  const entry = registry.get(manifest.name) ?? { versions: [], tags: {} }
  if (entry.versions.includes(manifest.version)) {
    process.stderr.write(`npm error code E403\nnpm error You cannot publish over the previously published versions: ${manifest.version}.\n`)
    return 1
  }
  registry.set(manifest.name, { versions: [...entry.versions, manifest.version], tags: { ...entry.tags, [tag]: manifest.version } })
  writeFileSync(registryFile, `${JSON.stringify(Object.fromEntries(registry), undefined, 2)}\n`)
  return 0
}

// npm の実物が tgz に入れないファイル
const UNPACKED = /^package-lock\.json$|^node_modules\/\.|(?:^|\/)(?:\.git|\.gitignore|\.npmignore|\.npmrc|\.DS_Store)(?:\/|$)/

function pack(arguments_) {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  const { name, version } = manifest
  if (manifest.files !== undefined) throw new Error('npm のテストダブルの pack は、package.json の files に対応しない')
  const filename = `${name.replace('@', '').replace('/', '-')}-${version}.tgz`
  const files = readdirSync('.', { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name))
    .filter(file => !UNPACKED.test(file))
  process.stdout.write(`${JSON.stringify([{ filename, files: files.map(file => ({ path: file })) }])}\n`)
  if (process.env.NPM_TEST_DOUBLE_PACK === 'missing') return 0
  const target = path.join(arguments_.at(arguments_.indexOf('--pack-destination') + 1), filename)
  return spawnSync('tar', ['-czf', target, '--transform', 's,^,package/,', ...files], { stdio: 'inherit' }).status ?? 1
}

// from のディレクトリから、Node.js のモジュールの解決の順に、パッケージのディレクトリを探す。
// 組み込みモジュールと同じ名前のパッケージでは resolve.paths が探す場所を返さないので、別の名前で調べる
function locate(name, from) {
  const directories = createRequire(path.join(from, 'package.json')).resolve.paths('any-package') ?? []
  const found = directories.map(directory => path.join(directory, name)).find(directory => existsSync(path.join(directory, 'package.json')))
  return found === undefined ? undefined : realpathSync(found)
}

// npm の実物が、package.json から package-lock.json に写す項目
const LOCKED_FIELDS = new Set(['version', 'dependencies', 'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta', 'funding', 'engines', 'os', 'cpu', 'libc', 'license', 'bin'])

// コマンドの名前ごとのファイル。npm の実物は、パスの先頭の ./ を除いて記録する
function binsOf({ name, bin = {} }) {
  const commands = typeof bin === 'string' ? { [name.split('/').at(-1)]: bin } : bin
  return Object.fromEntries(Object.entries(commands).map(([command, file]) => [command, path.normalize(file)]))
}

function normalized(manifest) {
  const { funding, license } = manifest
  return {
    ...manifest,
    bin: binsOf(manifest),
    funding: typeof funding === 'string' ? { url: funding } : funding,
    license: license?.type ?? license,
  }
}

function lockedFields(manifest) {
  const fields = Object.entries(normalized(manifest))
    .filter(([key, value]) => LOCKED_FIELDS.has(key) && value && (typeof value !== 'object' || Object.keys(value).length > 0))
  return Object.fromEntries(fields)
}

// 依存の種類ごとの名前。npm の実物は、optional でない peerDependencies もインストールする
function edgesOf({ dependencies = {}, optionalDependencies = {}, peerDependencies = {}, peerDependenciesMeta = {} }, from, parent) {
  const optional = new Set(Object.keys(optionalDependencies))
  const meta = new Map(Object.entries(peerDependenciesMeta))
  return [
    ...Object.keys(dependencies).filter(name => !optional.has(name)).map(name => ({ name, from, parent, kind: 'required' })),
    ...Object.entries(optionalDependencies).map(([name, range]) => ({ name, from, parent, kind: 'optional', range })),
    ...Object.keys(peerDependencies).filter(name => !meta.get(name)?.optional).map(name => ({ name, from, parent, kind: 'peer' })),
  ]
}

// parent から Node.js のモジュールの解決の順に探して、最初に見つかった依存の、node_modules の中のパス
function installedPath(packages, name, parent) {
  for (let directory = parent; ; directory = directory.slice(0, Math.max(0, directory.lastIndexOf('/node_modules/')))) {
    const target = path.posix.join(directory, 'node_modules', name)
    if (packages.has(target)) return target
    if (directory === '') return
  }
}

// 実行ファイルのリンクは、パッケージを写した node_modules の .bin に作成する
function linkBins(manifest, target) {
  const commands = Object.entries(binsOf(manifest))
  const bin = `${target.slice(0, target.lastIndexOf('node_modules/'))}node_modules/.bin`
  for (const [command, file] of commands) {
    mkdirSync(bin, { recursive: true })
    symlinkSync(path.relative(bin, path.join(target, file)), path.join(bin, command))
  }
}

function lockedEntry(name, version, manifest) {
  return {
    ...(manifest.name !== undefined && manifest.name !== name && { name: manifest.name }),
    ...lockedFields({ ...manifest, version }),
    resolved: `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz`,
    integrity: `sha512-${createHash('sha512').update(`${name}@${version}`).digest('base64')}`,
  }
}

// 間接の依存も node_modules の直下に写す。直下に別のバージョンがあれば、依存元の node_modules に写す。
// registry.json に latest があるパッケージは、package.json のバージョンだけを latest に書き換える。npm の実物とは、次の 3 つが異なる
// - 依存のバージョンは、レジストリの最新ではなく、source から解決したバージョンになる。ほかのファイルの内容も、そのバージョンのままになる
// - integrity は、tgz のハッシュではなく、名前とバージョンから計算した値になる
// - この OS で使用しない optional の依存は source に無いので、package-lock.json の os は、この OS を除外する値にする
function install(source, isLockOnly) {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  const registry = existsSync(registryFile) ? readRegistry() : new Map()
  const names = Object.keys(manifest.dependencies ?? {})
  const isBundled = manifest.bundleDependencies === true
  const packages = new Map()
  const pending = edgesOf(manifest, source, '')
  while (pending.length > 0) {
    const { name, from, parent, kind, range } = pending.shift()
    const directory = locate(name, from)
    if (directory === undefined && kind !== 'optional') throw new Error(`npm のテストダブルに依存が無い: ${name}（${from}）`)
    const stored = directory === undefined ? { optional: true, os: [`!${process.platform}`] } : JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'))
    const version = registry.get(name)?.tags.latest ?? stored.version ?? range
    const installed = installedPath(packages, name, parent)
    if (installed !== undefined && (kind === 'peer' || packages.get(installed).version === version)) continue
    const target = path.posix.join(installed === undefined ? '' : parent, 'node_modules', name)
    packages.set(target, { ...lockedEntry(name, version, stored), ...(isBundled && { inBundle: true }) })
    if (directory === undefined) continue
    if (!isLockOnly) {
      cpSync(directory, target, { recursive: true, filter: file => file === directory || path.basename(file) !== 'node_modules' })
      writeFileSync(path.join(target, 'package.json'), `${JSON.stringify({ ...stored, version }, undefined, 2)}\n`)
      linkBins(stored, target)
    }
    pending.push(...edgesOf(stored, directory, target))
  }
  const rootEntry = { name: manifest.name, ...lockedFields(manifest), ...(isBundled && names.length > 0 && { bundleDependencies: names }) }
  const lock = { name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true }
  const entries = Object.fromEntries(packages)
  writeFileSync('package-lock.json', `${JSON.stringify({ ...lock, packages: { '': rootEntry, ...entries } }, undefined, 2)}\n`)
  if (!isLockOnly) {
    mkdirSync('node_modules', { recursive: true })
    writeFileSync('node_modules/.package-lock.json', `${JSON.stringify({ ...lock, packages: entries }, undefined, 2)}\n`)
  }
  process.stdout.write(`\nadded ${packages.size} packages in 1s\n`)
  return 0
}

// audit.json の advisories は、パッケージの名前ごとに、すべてのバージョンに当たる advisory か、その配列を持つ。failure があれば、そのエラーで終了する。
// npm の実物と異なり、脆弱性のあるパッケージに依存するパッケージは、件数に含めない
function audit(auditFile) {
  const { failure, advisories = {} } = JSON.parse(readFileSync(auditFile, 'utf8'))
  if (failure !== undefined) {
    process.stderr.write('npm error audit endpoint returned an error\n')
    process.stdout.write(`${JSON.stringify({ message: failure, error: { summary: '', detail: '' } }, undefined, 2)}\n`)
    return 1
  }
  const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'))
  const nodes = Object.keys(packages).filter(location => location !== '')
  const vulnerabilities = new Map()
  const counts = new Map([['info', 0], ['low', 0], ['moderate', 0], ['high', 0], ['critical', 0], ['total', 0]])
  for (const [name, stored] of Object.entries(advisories)) {
    const matched = [stored].flat()
    const { severity } = matched[0]
    const affected = nodes.filter(location => location.endsWith(`node_modules/${name}`))
    if (affected.length === 0) continue
    const via = matched.map(advisory => ({ name, dependency: name, range: '*', ...advisory }))
    vulnerabilities.set(name, { name, severity, isDirect: affected.includes(`node_modules/${name}`), via, effects: [], range: '*', nodes: affected, fixAvailable: false })
    counts.set(severity, counts.get(severity) + 1)
    counts.set('total', counts.get('total') + 1)
  }
  const dependencies = { prod: nodes.length + 1, dev: 0, optional: 0, peer: 0, peerOptional: 0, total: nodes.length }
  process.stdout.write(`${JSON.stringify({ auditReportVersion: 2, vulnerabilities: Object.fromEntries(vulnerabilities), metadata: { vulnerabilities: Object.fromEntries(counts), dependencies } }, undefined, 2)}\n`)
  return 0
}

const auditFile = path.join(root, 'audit.json')

if (command === 'view') {
  process.exitCode = view(rest.filter(argument => !argument.startsWith('--')))
}
else if (command === 'publish') {
  process.exitCode = publish(rest)
}
else if (command === 'pack' && (process.env.NPM_TEST_DOUBLE_PACK ?? '') !== '') {
  process.exitCode = pack(rest)
}
else if (command === 'install' && (process.env.NPM_TEST_DOUBLE_INSTALL ?? '') !== '') {
  process.exitCode = install(process.env.NPM_TEST_DOUBLE_INSTALL, rest.includes('--package-lock-only'))
}
else if (command === 'audit' && existsSync(auditFile)) {
  process.exitCode = audit(auditFile)
}
else {
  // install のときだけ、Scenario の間で共有するキャッシュを指定する。依存の解決は実物のレジストリで行う
  const shared = command === 'install' ? [`--cache=${process.env.NPM_SHARED_CACHE ?? ''}`, '--prefer-offline'] : []
  const done = spawnSync(process.env.REAL_NPM ?? '', [...process.argv.slice(2), ...shared], { stdio: 'inherit' })
  process.exitCode = done.status ?? 1
}
