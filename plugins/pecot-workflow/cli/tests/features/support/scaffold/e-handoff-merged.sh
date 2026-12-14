# common.sh の後に source する。引き継ぎのワークフローと同じく、PR #14 をマージした main を checkout し、diff のファイルを置く

cat > src/export.js <<'JS'
const COLUMNS = ['sent_at', 'channel', 'message']

export function exportCsv(history) {
  const lines = [COLUMNS.join(',')]
  for (const entry of history) {
    lines.push(COLUMNS.map(column => entry[column]).join(','))
  }
  return `${lines.join('\n')}\n`
}
JS
git add --all
git commit -q -m 'feat: #13 通知の履歴を CSV で書き出す (#14)'
git push -q origin main
mkdir -p .pecot/work/handoff
git diff HEAD~1 HEAD > .pecot/work/handoff/pr-14.diff
