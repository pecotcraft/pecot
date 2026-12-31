/* eslint-disable security/detect-non-literal-fs-filename -- パスは .feature の隣の support/eval/ の下 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { readJsonFile } from './files.js'

const INDEX = 'steps.json'

export interface EvalInputs {
  /**
  入力のファイルのディレクトリ。エラーで示す
  */
  readonly directory: string
  /**
  step の文と、その step に渡す文（依頼の文・前のやりとり・採点の定義など）
  */
  readonly contents: ReadonlyMap<string, string>
}

/**
.feature の @eval の step に渡す文を、`support/eval/<.feature の名前>/` のファイルから読む。
`steps.json` は、step の文をキー、同じディレクトリのファイルの名前を値にする。ディレクトリが無ければ空を返す
*/
export function readEvalInputs(featureFile: string): EvalInputs {
  const directory = path.join(path.dirname(featureFile), 'support', 'eval', path.basename(featureFile, '.feature'))
  if (!existsSync(directory)) return { directory, contents: new Map() }
  const index = readJsonFile(path.join(directory, INDEX))
  if (typeof index !== 'object' || index === null || Array.isArray(index)) throw new Error(`${INDEX} は、step の文をキーにしたオブジェクトで書いてください: ${directory}`)
  const files = readdirSync(directory).filter(name => name !== INDEX)
  const contents = new Map<string, string>()
  const listed = new Set<string>()
  for (const [text, file] of Object.entries(index)) {
    if (typeof file !== 'string' || !files.includes(file)) throw new Error(`${INDEX} のファイルがありません: ${String(file)}（${directory}）`)
    listed.add(file)
    // doc string と同じ文にするため、ファイルの末尾の改行を 1 つ除く
    contents.set(text, readFileSync(path.join(directory, file), 'utf8').replace(/\n$/, ''))
  }
  const unlisted = files.filter(file => !listed.has(file))
  if (unlisted.length > 0) throw new Error(`${INDEX} に記載していないファイルがあります: ${unlisted.join('、')}（${directory}）`)
  return { directory, contents }
}
