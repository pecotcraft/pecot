# common.sh の後に source する。レビューのワークフローと同じく PR #14 の head を checkout した状態にする

git switch -q -c feat/recipient-list-pages/13
cat > src/page.js <<'JS'
const PAGE_SIZE = 5

export function paginate(items, page) {
  const start = (page - 1) * PAGE_SIZE
  return items.slice(start, start + PAGE_SIZE)
}
JS
cat > src/format.js <<'JS'
export function formatName(user) {
  return `${user.lastName} ${user.firstName}`
}
JS
git add --all
git commit -q -m 'feat: #13 通知の宛先の一覧をページに分ける'
git push -q -u origin feat/recipient-list-pages/13
