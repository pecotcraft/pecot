/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Scenario の PR の本文と添付の結果を書き換える */
/* eslint-disable security/detect-non-literal-fs-filename -- Scenario の一時ディレクトリの下だけを読み書きする */
// PR への画像の添付の Scenario の状態。gh のテストダブルは、PR の本文と添付の結果を、Scenario の一時ディレクトリのファイルに保存する。
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { ExecutableResponse } from './executables.js'
import type { ErrorReply } from './github-errors.js'
import { PULL_REQUEST } from './repository-responses.js'

const ASSETS = 'https://github.com/user-attachments/assets'
const UPLOAD_ENDPOINT = 'https://uploads.github.com/repos/acme/demo/pull_requests/attachments'
const POINTS_LIMIT = 5000
const RESET = 1_800_000_000

export interface AttachmentScenario {
  /**
  PR の本文。最初の実行の前だけに使用する
  */
  body: string
  /**
  添付を拒否される画像の名前と、エラーの応答。拒否は 1 回だけ
  */
  rejected: { readonly name: string, readonly reply: ErrorReply } | undefined
  /**
  画像の添付用の PAT の、レート制限の残り
  */
  remaining: number
}

export function createAttachmentScenario(): AttachmentScenario {
  return { body: '![shot](./shot.png)', rejected: undefined, remaining: POINTS_LIMIT }
}

function fileIn(root: string, name: string): string {
  return path.join(root, 'attachments', name)
}

function millisecondsOf(file: string): number | undefined {
  return existsSync(file) ? statSync(file).mtimeMs : undefined
}

/**
gh のテストダブルが、画像の添付を完了した時刻（epoch のミリ秒）
*/
export function attachmentCompletedAt(root: string): number | undefined {
  return millisecondsOf(fileIn(root, 'completed'))
}

/**
gh のテストダブルが、画像の添付のエラーを受信した時刻（epoch のミリ秒）
*/
export function attachmentRejectedAt(root: string): number | undefined {
  return millisecondsOf(fileIn(root, 'rejected-at'))
}

/**
今の PR の本文
*/
export function pullRequestBody(root: string): string {
  return readFileSync(fileIn(root, 'body.md'), 'utf8')
}

/**
今の PR の本文に、添付した画像 name が表示される回数
*/
export function displayedTimes(root: string, name: string): number {
  return pullRequestBody(root).split(`(${ASSETS}/${name})`).length - 1
}

// gh v2.99.0 と同じ形にする。アップロードの状態コード 429 では Retry-After の値を出力し、ほかでは GitHub の message を出力する
function messageOf({ headers }: ErrorReply): string {
  const retryAfter = headers.get('retry-after')?.(Date.now())
  return retryAfter === undefined
    ? `HTTP 403: API rate limit exceeded for user ID 1. (${UPLOAD_ENDPOINT})`
    : `HTTP 429: rate limited; retry after ${retryAfter} seconds (${UPLOAD_ENDPOINT})`
}

// 画像を指定の順にアップロードし、失敗すると停止する。1 件以上成功していれば、本文を更新する
function editScript(directory: string): string {
  return `
shift 3
directory='${directory}'
cp "$directory/body.md" "$directory/edited.md"
if [ "$1" = --body-file ]; then cp "$2" "$directory/edited.md"; shift 2; fi
uploaded=0
status=0
while [ $# -gt 0 ]; do
  name="\${2#./}"
  if [ -f "$directory/rejected/$name" ]; then
    printf 'failed to upload %s: ' "$2" >&2
    cat "$directory/rejected/$name" >&2
    rm "$directory/rejected/$name"
    : > "$directory/rejected-at"
    status=1
    break
  fi
  if grep -qF "](./$name)" "$directory/edited.md"; then
    sed -i "s#](\\./$name)#](${ASSETS}/$name)#" "$directory/edited.md"
  else
    printf '\\n![%s](%s)\\n' "$name" "${ASSETS}/$name" >> "$directory/edited.md"
  fi
  uploaded=1
  shift 2
done
if [ "$uploaded" = 1 ]; then cp "$directory/edited.md" "$directory/body.md"; fi
if [ "$status" = 0 ]; then : > "$directory/completed"; fi
exit "$status"`
}

/**
画像の添付に使用する gh の呼び出しへの応答。PR の本文と、拒否する画像は、最初の実行の前だけに用意する
*/
export function attachmentCalls(root: string, scenario: AttachmentScenario): readonly ExecutableResponse[] {
  const directory = path.join(root, 'attachments')
  if (!existsSync(directory)) {
    mkdirSync(path.join(directory, 'rejected'), { recursive: true })
    writeFileSync(fileIn(root, 'body.md'), `${scenario.body}\n`)
    if (scenario.rejected !== undefined) writeFileSync(path.join(directory, 'rejected', scenario.rejected.name), `${messageOf(scenario.rejected.reply)}\n`)
  }
  const { remaining } = scenario
  const core = { limit: POINTS_LIMIT, used: POINTS_LIMIT - remaining, remaining, reset: RESET }
  return [
    { start: 'api rate_limit', stdout: JSON.stringify({ resources: { core, graphql: { ...core, used: 0, remaining: POINTS_LIMIT } } }) },
    { start: `pr view ${String(PULL_REQUEST)} --json body --jq .body`, script: `cat '${fileIn(root, 'body.md')}'` },
    { start: `pr edit ${String(PULL_REQUEST)} `, script: editScript(directory) },
  ]
}
