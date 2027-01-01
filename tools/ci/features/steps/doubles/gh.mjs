#!/usr/bin/env node
/* eslint-disable security/detect-non-literal-fs-filename -- GH_DOUBLE のディレクトリだけを読む */
/* eslint-disable security/detect-object-injection -- 添字は引数の位置 */
// gh のテストダブル。GH_DOUBLE のディレクトリの api.json と artifacts/ から応答し、GET 以外の要求は calls.log に記録する。
// GET 以外の要求の本文（--input -）は inputs.jsonl に、すべての要求は requests.log に記録する。
// failures.json に `<メソッド> <route>` のエラーがあれば、指定した回数だけ、そのエラーを返す。
// api.json に `<メソッド> <route>` の応答があれば、それを返す。-i を指定すると、本文の前にステータス行とヘッダーを出力する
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
    if (arguments_[index] === '-i') {
      options.set('include', [])
      continue
    }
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

function writeHead(status, options) {
  if (options.has('include')) process.stdout.write(`HTTP/2.0 ${status}\nContent-Type: application/json\r\n\r\n`)
}

function respond(response, options) {
  writeHead('200 OK', options)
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

// 同じ要求を受けた回数が、指定した回数に達するまで、エラーを返す
function failureOf(label) {
  const log = path.join(root, 'requests.log')
  const received = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(line => line === label).length : 0
  appendFileSync(log, `${label}\n`)
  const file = path.join(root, 'failures.json')
  const source = existsSync(file) ? readFileSync(file, 'utf8') : '{}'
  const failures = new Map(Object.entries(JSON.parse(source)))
  const failure = failures.get(label)
  return failure !== undefined && received < failure.times ? failure : undefined
}

function api({ positional, options }) {
  const fields = options.get('field') ?? []
  const route = fields.length === 0 ? positional[0] : `${positional[0]}?${fields.join('&')}`
  const method = options.get('method')?.[0] ?? 'GET'
  const file = path.join(root, 'api.json')
  const source = existsSync(file) ? readFileSync(file, 'utf8') : '{}'
  const responses = new Map(Object.entries(JSON.parse(source)))
  const failure = failureOf(`${method} ${route}`)
  if (failure !== undefined) {
    writeHead(`${failure.status} Error`, options)
    process.stderr.write(`gh: ${failure.message} (HTTP ${failure.status})\n`)
    return 1
  }
  if (method !== 'GET') {
    appendFileSync(path.join(root, 'calls.log'), `${method} ${route}\n`)
    if (options.get('input')?.[0] === '-') {
      const body = JSON.parse(readFileSync(0, 'utf8'))
      appendFileSync(path.join(root, 'inputs.jsonl'), `${JSON.stringify({ method, route, body })}\n`)
    }
    if (responses.has(`${method} ${route}`)) return respond(responses.get(`${method} ${route}`), options)
    writeHead('204 No Content', options)
    return 0
  }
  if (!responses.has(route)) {
    writeHead('404 Not Found', options)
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
