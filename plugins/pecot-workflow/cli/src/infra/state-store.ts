/* eslint-disable security/detect-non-literal-fs-filename -- パスはプロジェクトルート配下の固定の相対パスと、呼び出し側のフラグ名 */
// フック状態（`.pecot/state/` のフラグファイル）と作業ディレクトリ（`.pecot/work/<Issue番号>/`）の読み書き。規則は domain/state.ts にある。

import { closeSync, mkdirSync, openSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { pythonStrip } from '@pecot/workflow-core/domain/python-format.js'
import { FLAG_PECOT_BASE, FLAG_PECOT_SESSION_TITLE, formatBaseRecord, interpretBaseRecord, sessionTitleNumber } from '@pecot/workflow-core/domain/state.js'
import type { BaseReading, BaseRecord } from '@pecot/workflow-core/domain/state.js'
import { OsError, hasErrorCode, isFileNotFound } from '@pecot/workflow-core/infra/os-error.js'
import { projectRoot, STATE_DIR, WORK_DIR } from '@pecot/workflow-core/infra/paths.js'
import { readTextFile } from '@pecot/workflow-core/infra/text-file.js'

export interface StateDirectoryOptions {
  /**
  true なら、無ければ作る
  */
  readonly create?: boolean | undefined
}

/**
状態ディレクトリ（`{プロジェクトルート}/.pecot/state`）
*/
export function getStateDirectory(options: Readonly<StateDirectoryOptions> = {}): string {
  const stateDirectory = path.join(projectRoot(), STATE_DIR)
  if (options.create === true) mkdirSync(stateDirectory, { recursive: true })
  return stateDirectory
}

/**
作業ディレクトリ `.pecot/work/<Issue番号>/` を作って、絶対パスを返す。既にあれば、中身を変更しない
*/
export function ensureWorkDirectory(issueNumber: number): string {
  const workDirectory = path.join(projectRoot(), WORK_DIR, String(issueNumber))
  mkdirSync(workDirectory, { recursive: true })
  return workDirectory
}

/**
フラグファイルを作る（あれば更新時刻を更新する）
*/
export function touchFlag(flagName: string): void {
  const flagFile = path.join(getStateDirectory({ create: true }), flagName)
  closeSync(openSync(flagFile, 'a'))
  const now = new Date()
  utimesSync(flagFile, now, now)
}

/**
フラグファイルを消す。無くてもエラーにならない
*/
export function removeFlag(flagName: string): void {
  try {
    unlinkSync(path.join(getStateDirectory(), flagName))
  }
  catch (error: unknown) {
    if (!isFileNotFound(error)) throw error
  }
}

/**
通常のファイルとして存在するか
*/
export function hasFlag(flagName: string): boolean {
  try {
    return statSync(path.join(getStateDirectory(), flagName)).isFile()
  }
  catch (error: unknown) {
    if (hasErrorCode(error)) return false
    throw error
  }
}

export function writeFlag(flagName: string, content: string): void {
  writeFileSync(path.join(getStateDirectory({ create: true }), flagName), content)
}

/**
フラグファイルの内容（前後の空白を除く）。通常のファイルでなければ undefined。
存在の確認と読み取りの間に hooks が消しても、読んだ結果が無ければ undefined になる
*/
export function readFlag(flagName: string): string | undefined {
  return readFlagFile(path.join(getStateDirectory(), flagName))
}

function readFlagFile(flagFile: string): string | undefined {
  try {
    return pythonStrip(readTextFile(flagFile))
  }
  catch (error: unknown) {
    // 無い・ディレクトリは、通常のファイルではないので undefined
    if (error instanceof OsError && (error.code === 'ENOENT' || error.code === 'EISDIR')) return undefined
    throw error
  }
}

/**
着手のときに選んだ base を .pecot-base に 1 行で書く
*/
export function writeBaseRecord(record: Readonly<BaseRecord>): void {
  writeFlag(FLAG_PECOT_BASE, formatBaseRecord(record))
}

/**
.pecot-base を読む。無ければ開発ブランチから着手したものとして返す
*/
export function readBaseRecord(): BaseReading {
  return interpretBaseRecord(readFlag(FLAG_PECOT_BASE))
}

/**
toplevel の worktree の .pecot-base を読む。無ければ開発ブランチから着手したものとして返す
*/
export function readBaseRecordAt(toplevel: string): BaseReading {
  return interpretBaseRecord(readFlagFile(path.join(toplevel, STATE_DIR, FLAG_PECOT_BASE)))
}

/**
.pecot-session-title の Issue の番号。無いか読めなければ undefined
*/
export function readSessionTitleNumber(): number | undefined {
  return sessionTitleNumber(readFlag(FLAG_PECOT_SESSION_TITLE))
}

/**
toplevel の worktree の .pecot-session-title の Issue の番号。無いか読めなければ undefined
*/
export function readSessionTitleNumberAt(toplevel: string): number | undefined {
  return sessionTitleNumber(readFlagFile(path.join(toplevel, STATE_DIR, FLAG_PECOT_SESSION_TITLE)))
}

/**
作業の Issue の番号を .pecot-session-title に `#<番号>` の形で書く
*/
export function writeSessionTitle(issueNumber: number): void {
  writeFlag(FLAG_PECOT_SESSION_TITLE, `#${String(issueNumber)}`)
}
