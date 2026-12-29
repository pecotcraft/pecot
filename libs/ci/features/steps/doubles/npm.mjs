#!/usr/bin/env node
/* eslint-disable security/detect-non-literal-fs-filename -- テストダブルのディレクトリと、引数の npm パッケージだけを読む */
// npm のテストダブル。view と publish は NPM_TEST_DOUBLE_DIR の registry.json で応答し、ほかのコマンドは npm の実物に渡す。
// NPM_TEST_DOUBLE_PACK があれば、pack にも応答する。missing のときは、正常終了して tgz を作成しない
// NPM_TEST_DOUBLE_INSTALL があれば、install にも応答する。そのディレクトリから解決した依存を写し、package-lock.json を作成する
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

// from のディレクトリから、Node.js のモジュールの解決の順に、パッケージのディレクトリを探す
function locate(name, from) {
  const directories = createRequire(path.join(from, 'package.json')).resolve.paths(name) ?? []
  const found = directories.map(directory => path.join(directory, name)).find(directory => existsSync(path.join(directory, 'package.json')))
  if (found === undefined) throw new Error(`npm のテストダブルに依存が無い: ${name}（${from}）`)
  return realpathSync(found)
}

// npm の実物が、package.json から package-lock.json に写す項目
const LOCKED_FIELDS = new Set(['version', 'dependencies', 'peerDependencies', 'peerDependenciesMeta', 'funding', 'engines', 'os', 'cpu', 'libc', 'license', 'bin'])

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

// 応答できない依存があれば、実物と異なる結果を返さずに失敗する
function assertSupported({ name, optionalDependencies = {}, peerDependencies = {}, peerDependenciesMeta = {} }) {
  const required = Object.keys(peerDependencies).filter(peer => !new Map(Object.entries(peerDependenciesMeta)).get(peer)?.optional)
  if (Object.keys(optionalDependencies).length > 0 || required.length > 0) {
    throw new Error(`npm のテストダブルの install は、optionalDependencies と必須の peerDependencies に対応しない: ${name}`)
  }
}

function linkBins(manifest, target) {
  const commands = Object.entries(binsOf(manifest))
  for (const [command, file] of commands) {
    mkdirSync('node_modules/.bin', { recursive: true })
    symlinkSync(path.relative('node_modules/.bin', path.join(target, file)), path.join('node_modules/.bin', command))
  }
}

// 間接の依存も node_modules の直下に写す。registry.json に latest があるパッケージは、package.json のバージョンだけを latest に書き換える。
// npm の実物とは、次の 2 つが異なる
// - 依存のバージョンは、レジストリの最新ではなく、source から解決したバージョンになる。ほかのファイルの内容も、そのバージョンのままになる
// - integrity は、tgz のハッシュではなく、名前とバージョンから計算した値になる
function install(source) {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  assertSupported(manifest)
  const registry = existsSync(registryFile) ? readRegistry() : new Map()
  const names = Object.keys(manifest.dependencies ?? {})
  const isBundled = manifest.bundleDependencies === true
  const packages = new Map()
  const pending = names.map(name => ({ name, from: source }))
  while (pending.length > 0) {
    const { name, from } = pending.shift()
    const target = `node_modules/${name}`
    const directory = locate(name, from)
    const stored = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'))
    const version = registry.get(name)?.tags.latest ?? stored.version
    const installed = packages.get(target)
    if (installed !== undefined) {
      if (installed.version !== version) throw new Error(`npm のテストダブルは、同じ依存の 2 つのバージョンを配置できない: ${name}`)
      continue
    }
    assertSupported(stored)
    cpSync(directory, target, { recursive: true, filter: file => file === directory || path.basename(file) !== 'node_modules' })
    writeFileSync(path.join(target, 'package.json'), `${JSON.stringify({ ...stored, version }, undefined, 2)}\n`)
    linkBins(stored, target)
    packages.set(target, {
      ...lockedFields({ ...stored, version }),
      resolved: `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz`,
      integrity: `sha512-${createHash('sha512').update(`${name}@${version}`).digest('base64')}`,
      ...(isBundled && { inBundle: true }),
    })
    pending.push(...Object.keys(stored.dependencies ?? {}).map(dependency => ({ name: dependency, from: directory })))
  }
  const rootEntry = { name: manifest.name, ...lockedFields(manifest), ...(isBundled && names.length > 0 && { bundleDependencies: names }) }
  const lock = { name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true }
  const entries = Object.fromEntries(packages)
  writeFileSync('package-lock.json', `${JSON.stringify({ ...lock, packages: { '': rootEntry, ...entries } }, undefined, 2)}\n`)
  mkdirSync('node_modules', { recursive: true })
  writeFileSync('node_modules/.package-lock.json', `${JSON.stringify({ ...lock, packages: entries }, undefined, 2)}\n`)
  process.stdout.write(`\nadded ${packages.size} packages in 1s\n`)
  return 0
}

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
  process.exitCode = install(process.env.NPM_TEST_DOUBLE_INSTALL)
}
else {
  // install のときだけ、Scenario の間で共有するキャッシュを指定する。依存の解決は実物のレジストリで行う
  const shared = command === 'install' ? [`--cache=${process.env.NPM_SHARED_CACHE ?? ''}`, '--prefer-offline'] : []
  const done = spawnSync(process.env.REAL_NPM ?? '', [...process.argv.slice(2), ...shared], { stdio: 'inherit' })
  process.exitCode = done.status ?? 1
}
