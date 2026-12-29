#!/usr/bin/env node
/* eslint-disable security/detect-non-literal-fs-filename -- テストダブルのディレクトリと、引数の npm パッケージだけを読む */
// npm のテストダブル。view と publish は NPM_TEST_DOUBLE_DIR の registry.json で応答し、ほかのコマンドは npm の実物に渡す。
// NPM_TEST_DOUBLE_PACK があれば、pack にも応答する。missing のときは、正常終了して tgz を作成しない
// NPM_TEST_DOUBLE_INSTALL があれば、install にも応答する。そのディレクトリから解決した依存を写し、package-lock.json を作成する
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, globSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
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

function pack(arguments_) {
  const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const filename = `${name.replace('@', '').replace('/', '-')}-${version}.tgz`
  const files = globSync('**/*').filter(file => statSync(file).isFile())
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

// 間接の依存も node_modules の直下に写す。registry.json に latest があるパッケージは、package.json のバージョンだけを latest に書き換える。
// npm の実物とは異なり、ほかのファイルの内容は写した依存のバージョンのままになる
function install(source) {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  const registry = existsSync(registryFile) ? readRegistry() : new Map()
  const packages = new Map([['', { name: manifest.name, version: manifest.version, dependencies: manifest.dependencies }]])
  const pending = Object.keys(manifest.dependencies ?? {}).map(name => ({ name, from: source }))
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
    cpSync(directory, target, { recursive: true, filter: file => file === directory || path.basename(file) !== 'node_modules' })
    writeFileSync(path.join(target, 'package.json'), `${JSON.stringify({ ...stored, version }, undefined, 2)}\n`)
    packages.set(target, { version, dependencies: stored.dependencies })
    pending.push(...Object.keys(stored.dependencies ?? {}).map(dependency => ({ name: dependency, from: directory })))
  }
  writeFileSync('package-lock.json', `${JSON.stringify({ lockfileVersion: 3, packages: Object.fromEntries(packages) }, undefined, 2)}\n`)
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
