#!/usr/bin/env node
/* eslint-disable security/detect-non-literal-fs-filename -- GH_DOUBLE のディレクトリだけを読む */
/* eslint-disable security/detect-object-injection -- 添字は引数の位置 */
// gh のテストダブル。GH_DOUBLE のディレクトリの api.json と artifacts/ から応答し、GET 以外の要求は calls.log に記録する。
// GET 以外の要求の本文（--input -）は inputs.jsonl に記録する。
// api.json に `<メソッド> <route>` の応答があれば、それを返す
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = process.env.GH_DOUBLE ?? ''
const [command, ...rest] = process.argv.slice(2)
// 値を取るオプション。別名は、同じ名前に読み替える
const OPTIONS = new Map([
  ['-X', 'method'], ['--method', 'method'], ['--jq', 'jq'], ['-f', 'field'], ['-H', 'header'],
  ['--name', 'name'], ['-n', 'name'], ['--dir', 'dir'], ['-D', 'dir'], ['-R', 'repo'], ['--input', 'input'],
])

function parse(arguments_) {
  const positional = []
  const options = new Map()
  for (let index = 0; index < arguments_.length; index += 1) {
    const name = OPTIONS.get(arguments_[index])
    if (name === undefined) {
      positional.push(arguments_[index])
      continue
    }
    index += 1
    options.set(name, [...(options.get(name) ?? []), arguments_[index]])
  }
  return { positional, options }
}

function respond(response, options) {
  // raw の Accept には、ファイルの中身をそのまま返す
  const raw = (options.get('header') ?? []).some(header => header.includes('vnd.github.raw'))
  const body = raw && typeof response === 'string' ? response : `${JSON.stringify(response)}\n`
  const filter = options.get('jq')?.[0]
  if (filter === undefined) {
    process.stdout.write(body)
    return 0
  }
  const done = spawnSync('jq', ['-r', filter], { input: body, encoding: 'utf8' })
  process.stdout.write(done.stdout)
  return done.status ?? 1
}

function api({ positional, options }) {
  const fields = options.get('field') ?? []
  const route = fields.length === 0 ? positional[0] : `${positional[0]}?${fields.join('&')}`
  const method = options.get('method')?.[0] ?? 'GET'
  const file = path.join(root, 'api.json')
  const source = existsSync(file) ? readFileSync(file, 'utf8') : '{}'
  const responses = new Map(Object.entries(JSON.parse(source)))
  if (method !== 'GET') {
    appendFileSync(path.join(root, 'calls.log'), `${method} ${route}\n`)
    if (options.get('input')?.[0] === '-') {
      const body = JSON.parse(readFileSync(0, 'utf8'))
      appendFileSync(path.join(root, 'inputs.jsonl'), `${JSON.stringify({ method, route, body })}\n`)
    }
    return responses.has(`${method} ${route}`) ? respond(responses.get(`${method} ${route}`), options) : 0
  }
  if (!responses.has(route)) {
    process.stderr.write(`gh: Not Found (HTTP 404): ${route}\n`)
    return 1
  }
  return respond(responses.get(route), options)
}

function download({ positional, options }) {
  const name = options.get('name')?.[0] ?? ''
  // 実行ごとに中身が異なる artifact は、artifacts/<実行の ID>/<名前> に置く
  const ofRun = path.join(root, 'artifacts', positional[0] ?? '', name)
  const source = existsSync(ofRun) ? ofRun : path.join(root, 'artifacts', name)
  if (!existsSync(source)) {
    process.stderr.write(`no artifact matches: ${name}\n`)
    return 1
  }
  cpSync(source, options.get('dir')?.[0] ?? '', { recursive: true })
  return 0
}

if (command === 'api') process.exitCode = api(parse(rest))
else if (command === 'run' && rest[0] === 'download') process.exitCode = download(parse(rest.slice(1)))
