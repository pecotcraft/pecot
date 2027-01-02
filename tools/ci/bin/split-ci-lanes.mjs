// テストスイートの一覧を ci.yml の job ごとに分け、`<名前>=<値>` の行で出力する。
// env: LANES・ADDED・EVENT_NAME・FORK_PR・PR_MAIN。LANES と ADDED は list-test-lanes.sh、PR_MAIN は find-pr-ci-base.sh の出力。
// lanes と count は、この実行で job を作成するすべての要素。ci-result の job が読む。
import process from 'node:process'

import { splitLanes } from '../src/ci-lanes.mjs'

const { LANES = '[]', ADDED = '[]', EVENT_NAME, FORK_PR, PR_MAIN = '' } = process.env
const groups = splitLanes({
  lanes: JSON.parse(LANES),
  added: JSON.parse(ADDED),
  isQueue: EVENT_NAME === 'merge_group',
  isFork: FORK_PR === 'true',
  isPrRunFound: PR_MAIN !== '',
})
for (const [prefix, entries] of Object.entries(groups)) {
  process.stdout.write(`${prefix}lanes=${JSON.stringify(entries)}\n${prefix}count=${String(entries.length)}\n`)
}
