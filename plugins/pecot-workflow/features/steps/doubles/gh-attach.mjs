/* eslint-disable security/detect-non-literal-fs-filename -- step 定義が指定した、一時ディレクトリの PR の本文だけを読み書きする */
// github-ops の pr-attach が実行する gh のテストダブル。PR の本文はファイルに保存し、添付した画像の参照を URL に変更する。
// 引数は、本文のファイル・応答の種類・gh の引数の順。応答の種類は、ok・expired・forbidden か、アップロードを拒否する画像の名前
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const [file = '', mode = '', group = '', command = '', , ...options] = process.argv.slice(2)

function valuesOf(name) {
  return options.flatMap((option, index) => option === name ? [options[index + 1] ?? ''] : [])
}

function withUrl(body, name) {
  const url = `https://github.com/user-attachments/assets/${name}`
  const parts = body.split(`](./${name})`)
  return parts.length === 1 ? `${body}\n\n![${name}](${url})` : parts.join(`](${url})`)
}

function edit(body) {
  const [bodyFile] = valuesOf('--body-file')
  let current = bodyFile === undefined ? body : readFileSync(bodyFile, 'utf8')
  let failure
  for (const image of valuesOf('--attach')) {
    const name = path.basename(image)
    if (name === mode) {
      failure = `could not upload ${image}: attachment rejected`
      break
    }
    current = withUrl(current, name)
  }
  writeFileSync(file, current)
  return failure
}

// 失敗の文を返す。成功なら undefined
function run() {
  if (group !== 'pr' || !['view', 'edit'].includes(command)) return `gh のテストダブルに無い呼び出しです: ${group} ${command}`
  if (mode === 'expired') return 'HTTP 401: Bad credentials (https://api.github.com/graphql)\nTry authenticating with:  gh auth login'
  const body = readFileSync(file, 'utf8')
  if (command === 'view') {
    process.stdout.write(`${body}\n`)
    return
  }
  return mode === 'forbidden' ? `could not upload ${valuesOf('--attach')[0]}: attaching files requires write access to the repository` : edit(body)
}

const failure = run()
if (failure !== undefined) {
  process.stderr.write(`${failure}\n`)
  process.exitCode = 1
}
