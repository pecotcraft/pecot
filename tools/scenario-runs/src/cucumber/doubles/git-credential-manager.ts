/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時のディレクトリの中 */
// Git Credential Manager のテストダブル。認証の画面を表示する代わりに、入力の要求をファイルに記録する。
// 入力を無効にする条件とエラーの文は、Git Credential Manager 3.1.0 と同じ
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

export interface CredentialManagerDouble {
  /**
  git の設定 credential.helper に指定する、プログラムのパス
  */
  readonly program: string
  readonly requestLog: string
  readonly promptLog: string
}

/**
認証の情報が保存されていない Git Credential Manager を、directory に作成する
*/
export function placeCredentialManager(directory: string): CredentialManagerDouble {
  mkdirSync(directory, { recursive: true })
  const program = path.join(directory, 'git-credential-manager')
  const requestLog = path.join(directory, 'credential-requests.log')
  const promptLog = path.join(directory, 'credential-prompts.log')
  writeFileSync(program, [
    '#!/bin/sh',
    '[ "$1" = get ] || exit 0',
    'request=$(tr \'\\n\' \' \')',
    String.raw`printf '%s\n' "$request" >> '${requestLog}'`,
    'if [ "$GCM_INTERACTIVE" = false ]; then',
    '  echo \'fatal: Cannot prompt because user interactivity has been disabled.\' >&2',
    '  exit 1',
    'fi',
    String.raw`printf '%s\n' "$request" >> '${promptLog}'`,
    'exit 1',
    '',
  ].join('\n'), { mode: 0o755 })
  return { program, requestLog, promptLog }
}

function linesOf(file: string): readonly string[] {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(line => line !== '') : []
}

/**
url の認証の情報が保存されていないことを確認する
*/
export function assertNoStoredCredential(double: Readonly<CredentialManagerDouble>, url: string): void {
  const { protocol, host } = new URL(url)
  const result = spawnSync(double.program, ['get'], { input: `protocol=${protocol.slice(0, -1)}\nhost=${host}\n\n`, env: { ...process.env, GCM_INTERACTIVE: 'false' }, encoding: 'utf8' })
  assert.deepEqual({ status: result.status, stdout: result.stdout }, { status: 1, stdout: '' })
  // 確認のための要求を、製品の git の要求に含めない
  rmSync(double.requestLog)
}

/**
git が Git Credential Manager に認証の情報を要求し、認証の画面が表示されなかったことを確認する
*/
export function assertNoCredentialPrompt(double: Readonly<CredentialManagerDouble>): void {
  assert.notDeepEqual(linesOf(double.requestLog), [], 'git が Git Credential Manager を起動していない')
  assert.deepEqual(linesOf(double.promptLog), [])
}
