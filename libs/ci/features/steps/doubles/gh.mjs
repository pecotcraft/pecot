#!/usr/bin/env node
/* eslint-disable security/detect-non-literal-fs-filename -- GH_DOUBLE のディレクトリだけを読む */
// gh のテストダブル。GH_DOUBLE のディレクトリの api.json と artifacts/ から応答する
import { cpSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = process.env.GH_DOUBLE ?? ''
const [command, ...rest] = process.argv.slice(2)

function api(route) {
  const source = readFileSync(path.join(root, 'api.json'), 'utf8')
  const responses = new Map(Object.entries(JSON.parse(source)))
  if (!responses.has(route)) {
    process.stderr.write('gh: Not Found (HTTP 404)\n')
    return 1
  }
  process.stdout.write(`${JSON.stringify(responses.get(route))}\n`)
  return 0
}

function download(arguments_) {
  const name = arguments_[arguments_.indexOf('--name') + 1]
  const source = path.join(root, 'artifacts', name)
  if (!existsSync(source)) {
    process.stderr.write(`no artifact matches: ${name}\n`)
    return 1
  }
  cpSync(source, arguments_[arguments_.indexOf('--dir') + 1], { recursive: true })
  return 0
}

if (command === 'api') process.exitCode = api(rest[0])
else if (command === 'run' && rest[0] === 'download') process.exitCode = download(rest)
