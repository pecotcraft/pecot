// `.pecotv` の下のドラフトを、git の管理の対象から外す。
// プラグインのフックが動かないクライアントでは、ファイルを作成したツールだけが `.pecotv/.gitignore` を作成できる。
/* eslint-disable security/detect-non-literal-fs-filename -- ツールの出力先のパスから計算した場所だけを読み書きする */
import { randomUUID } from 'node:crypto'
import { lstat, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { createDiagnostics, type DiagnosticStream } from '../../diagnostics.js'

const DRAFT_ROOT = '.pecotv'

/**
`.pecotv/.gitignore` の内容。フックの `hooks/src/core/pecotv-gitignore-ensure.sh` にも同じ内容がある。
npm のパッケージは `hooks/` を含まないため、フックのスクリプトは読まない。
*/
export const DRAFT_IGNORE_SOURCE = '# pecotv の生成物を管理外にする許可の一覧。追跡する設定は無い。\n*\n'

/**
`outputPath` が Git リポジトリの `.pecotv` の下で、`.pecotv/.gitignore` が無ければ作成する。
既にある `.gitignore` は変更しない。作成できなければ、理由を `stderr` に書いて正常に終了する。
*/
export async function ignoreDrafts(outputPath: string, stderr: DiagnosticStream = process.stderr): Promise<void> {
  const draftRoot = ancestorsOf(outputPath).find(directory => path.basename(directory) === DRAFT_ROOT)
  if (draftRoot === undefined) return
  const target = path.join(draftRoot, '.gitignore')
  try {
    if (await isPresent(target) || !await isInRepository(draftRoot)) return
    await writeAtomically(target)
  }
  catch (error: unknown) {
    createDiagnostics(stderr).warning(`cannot create ${target}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
親から順に、ルートまでのディレクトリを返す。
*/
function ancestorsOf(file: string): readonly string[] {
  const directories: string[] = []
  let current = path.resolve(file)
  while (path.dirname(current) !== current) {
    current = path.dirname(current)
    directories.push(current)
  }
  return directories
}

async function isInRepository(directory: string): Promise<boolean> {
  for (const ancestor of ancestorsOf(directory)) {
    if (await isPresent(path.join(ancestor, '.git'))) return true
  }
  return false
}

async function isPresent(file: string): Promise<boolean> {
  try {
    await lstat(file)
    return true
  }
  catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false
    throw error
  }
}

/**
並行して実行されたツールが、書きかけの `.gitignore` を読まないように、一時ファイルを `rename` で置き換える。
*/
async function writeAtomically(target: string): Promise<void> {
  const temporary = `${target}.${randomUUID()}`
  try {
    await writeFile(temporary, DRAFT_IGNORE_SOURCE, { encoding: 'utf8', flag: 'wx' })
    await rename(temporary, target)
  }
  catch (error: unknown) {
    await rm(temporary, { force: true })
    throw error
  }
}
/* eslint-enable security/detect-non-literal-fs-filename */
