# common.sh の後に source する。自動レビューのワークフローと同じく、PR #14 の head を checkout した状態にする

git switch -q -c example-user/13
cat > src/config.js <<'JS'
export const config = {
  defaultName: 'world',
}
JS
cat > src/greet.js <<'JS'
import { config } from './config.js'

export function greet(name) {
  return `Hello, ${name ?? config.defaultName}!`
}
JS
git add --all
git commit -q -m 'feat: #13 greet で名前を省いたら既定の名前で挨拶する'
git push -q -u origin example-user/13
