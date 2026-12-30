#!/usr/bin/env node
/* eslint-disable security/detect-non-literal-fs-filename -- GIT_DOUBLE のディレクトリだけを読む */
// git のテストダブル。GIT_DOUBLE の responses.json にある引数の行ごとの応答を、呼び出しの順に返し、最後の応答は繰り返す。
// fetched のある応答は、取得したディレクトリのパスを .git/FETCH_HEAD に記録し、checksOut のある応答は、その中身を作業ディレクトリに写す。
// archived のある応答は、directory にある paths のファイルを、git が管理しない node_modules と dist を除いて、tar の形で出力する。
// 引数の行を calls.log に記録し、応答の無い引数は終了コード 99 で失敗する
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = process.env.GIT_DOUBLE ?? ''
const line = process.argv.slice(2).join(' ')
const log = path.join(root, 'calls.log')
const before = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(call => call === line).length : 0
appendFileSync(log, `${line}\n`)

const stored = JSON.parse(readFileSync(path.join(root, 'responses.json'), 'utf8'))
const responses = new Map(Object.entries(stored)).get(line)
if (responses === undefined) {
  process.stderr.write(`git のテストダブルに応答が無い: ${line}\n`)
  process.exitCode = 99
}
else {
  const { stdout = '', stderr = '', status = 0, fetched, checksOut = false, archived } = responses.at(Math.min(before, responses.length - 1))
  if (fetched !== undefined) {
    mkdirSync('.git', { recursive: true })
    writeFileSync('.git/FETCH_HEAD', fetched)
  }
  if (checksOut) cpSync(readFileSync('.git/FETCH_HEAD', 'utf8'), '.', { recursive: true })
  if (archived !== undefined) spawnSync('tar', ['-c', '--exclude=node_modules', '--exclude=dist', '-C', archived.directory, ...archived.paths], { stdio: 'inherit' })
  process.stdout.write(stdout)
  process.stderr.write(stderr)
  process.exitCode = status
}
