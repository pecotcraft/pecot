# common.sh の後に source する。#7 のブランチに、利用者が GitHub で閲覧する Markdown の表を変える commit を置く
git switch -q -c feat/report-count-column/7
cat > src/report.js <<'JS'
export function report(rows) {
  const lines = ['| 名前 | 件数 |', '| --- | --- |']
  for (const row of rows) lines.push(`| ${row.name} | ${row.count} |`)
  return lines.join('\n')
}
JS
git add --all
git commit -q -m 'feat: #7 report の Markdown の表に件数の列を足す'
git push -q -u origin feat/report-count-column/7
