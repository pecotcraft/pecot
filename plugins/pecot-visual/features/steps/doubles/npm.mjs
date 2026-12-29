/* eslint-disable security/detect-non-literal-fs-filename -- NPM_DOUBLE のディレクトリと、引数のインストール先だけに書く */
// 実行時依存をインストールする npm のテストダブル。引数を記録し、ツールが使用するパッケージだけを、このリポの node_modules から写す。
// それぞれの依存は、このリポの node_modules へのリンクにする
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'

const COPIED = new Set(['@slidev/cli', '@slidev/client', '@slidev/parser', 'dom-to-pptx'])
const RUNTIME = path.resolve(import.meta.dirname, '../../../assets/slidev/runtime/package.json')

function locate(name, from) {
  const directories = createRequire(from).resolve.paths(name) ?? []
  const found = directories.map(directory => path.join(directory, name)).find(directory => existsSync(path.join(directory, 'package.json')))
  if (found === undefined) throw new Error(`npm のテストダブルに依存が無い: ${name}`)
  return realpathSync(found)
}

function link(name, from, modules) {
  const target = path.join(modules, name)
  if (existsSync(target)) return
  mkdirSync(path.dirname(target), { recursive: true })
  symlinkSync(locate(name, from), target)
}

function install(prefix, specs) {
  const modules = path.join(prefix, 'node_modules')
  const names = specs.map(spec => spec.slice(0, spec.lastIndexOf('@'))).filter(name => COPIED.has(name))
  for (const name of names) {
    const source = locate(name, RUNTIME)
    cpSync(source, path.join(modules, name), { recursive: true, filter: file => file === source || path.basename(file) !== 'node_modules' })
  }
  for (const name of names) {
    const manifest = path.join(locate(name, RUNTIME), 'package.json')
    const { dependencies = {} } = JSON.parse(readFileSync(manifest, 'utf8'))
    for (const dependency of Object.keys(dependencies)) link(dependency, manifest, modules)
  }
}

const [command, option, prefix, ...rest] = process.argv.slice(2)
appendFileSync(path.join(process.env.NPM_DOUBLE ?? '', 'calls.log'), `${process.argv.slice(2).join(' ')}\n`)
if (command === 'install' && option === '--prefix') install(prefix, rest.filter(argument => !argument.startsWith('--')))
else {
  process.stderr.write(`npm のテストダブルに応答が無い: ${process.argv.slice(2).join(' ')}\n`)
  process.exitCode = 99
}
