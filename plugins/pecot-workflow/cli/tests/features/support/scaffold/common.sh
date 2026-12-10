#!/usr/bin/env bash
# @eval の Scenario の準備。作業ディレクトリに example-org/example-app の clone を作る
set -euo pipefail

export GIT_AUTHOR_NAME=example GIT_AUTHOR_EMAIL=example@example.com
export GIT_COMMITTER_NAME=example GIT_COMMITTER_EMAIL=example@example.com
# commit の SHA を固定し、mocks の応答の SHA と合わせる
export GIT_AUTHOR_DATE=2026-12-01T00:00:00Z GIT_COMMITTER_DATE=2026-12-01T00:00:00Z

ORIGIN_URL=eval@github.com:example-org/example-app.git

git init -q -b main
git config user.name example
git config user.email example@example.com
git config commit.gpgsign false

mkdir -p src
cat > README.md <<'EOF'
# example-app

利用者に通知を送る小さな CLI です。
EOF
cat > package.json <<'EOF'
{
  "name": "example-app",
  "version": "1.0.0",
  "type": "module",
  "bin": { "example-app": "src/cli.js" },
  "scripts": { "test": "node --test" }
}
EOF
cat > src/cli.js <<'EOF'
#!/usr/bin/env node
import { greet } from './greet.js'

const [command, ...rest] = process.argv.slice(2)
if (command === 'greet') {
  console.log(greet(rest[0]))
}
else {
  console.error(`unknown command: ${command ?? ''}`)
  process.exitCode = 1
}
EOF
cat > src/greet.js <<'EOF'
export function greet(name) {
  if (name === undefined) throw new Error('name is required')
  return `Hello, ${name}!`
}
EOF
cat > src/greet.test.js <<'EOF'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { greet } from './greet.js'

test('greet は名前に挨拶する', () => {
  assert.equal(greet('Alice'), 'Hello, Alice!')
})
EOF
cat > .gitignore <<'EOF'
.pecot/
node_modules/
EOF
git add --all
git commit -q -m 'chore: 最初の commit'

# origin は pecot が読める scp 風の URL のまま、ssh を手元の bare リポにつなぎ、子の fetch と push を外へ出さない。
# 利用者を git@ にしないのは、環境の insteadOf が git@github.com: を https に書き換えるため
git clone -q --bare . .git/origin.git
printf '#!/bin/sh\nfor last; do :; done\nexec "${last%%%% *}" %s\n' "'$PWD/.git/origin.git'" > .git/local-ssh
chmod +x .git/local-ssh
git remote add origin "$ORIGIN_URL"
git config core.sshCommand "$PWD/.git/local-ssh"
git config ssh.variant ssh
git fetch -q origin
git branch -q --set-upstream-to=origin/main main

mkdir -p .pecot/config/projects
cat > .pecot/config/projects/github.com_example-org_1.json <<'EOF'
{
  "host": "github.com",
  "owner": "example-org",
  "project": {
    "number": 1,
    "id": "PVT_kwDOExample01",
    "board_url": "https://github.com/orgs/example-org/projects/1",
    "fields": {
      "workflow": {
        "id": "PVTSSF_lADOExample01_workflow",
        "options": {
          "backlog": "278717f8",
          "pending": "f0a824af",
          "blocked": "f2c7bc2f",
          "ready": "5b81a334",
          "active": "24697fc9",
          "in_review": "111f75e8",
          "archived": "a0870f5a"
        }
      },
      "status": {
        "id": "PVTSSF_lADOExample01_status",
        "options": {
          "todo": "f75ad846",
          "in_progress": "47fc9ee4",
          "needs_attention": "4a11fe5d"
        }
      }
    }
  },
  "repositories": [
    {
      "owner": "example-org",
      "name": "example-app",
      "develop_branch": "main",
      "release_branch": "main"
    }
  ]
}
EOF
# 利用者の手元と同じく、w-onboarding の project_activate を済ませた状態にする
printf 'github.com_example-org_1.json\n' > .pecot/config/projects/.active
