# common.sh の後に source する。引き継ぎのワークフローと同じく、PR #14 をマージした main を checkout する

cat > src/cache.js <<'JS'
let cached

export function readHistoryCached(readHistory) {
  cached ??= readHistory()
  return cached
}
JS
cat > src/export.js <<'JS'
import { readHistoryCached } from './cache.js'

const COLUMNS = ['sent_at', 'channel', 'message']

export function exportCsv(readHistory) {
  const lines = [COLUMNS.join(',')]
  for (const entry of readHistoryCached(readHistory)) {
    lines.push(COLUMNS.map(column => entry[column]).join(','))
  }
  return `${lines.join('\n')}\n`
}
JS
git add --all
git commit -q -m 'feat: #13 通知の履歴を CSV で書き出す (#14)'
git push -q origin main
