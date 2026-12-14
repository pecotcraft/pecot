# common.sh の後に source する。npx で動く古い github-ops の雛形を、main に置く
mkdir -p .github/workflows
cat > .github/workflows/pecot-github-ops.yml <<'YAML'
name: pecot github-ops
on:
  workflow_dispatch:
jobs:
  github-ops:
    runs-on: ubuntu-latest
    steps:
      - run: npx -y @pecot/workflow-mcp github-ops
YAML
git add --all
git commit -q -m 'chore: pecot github-ops の雛形を置く'
git push -q origin main
# 履歴で有効にした設定を、有効のままにする
printf 'github.com_example-org_1.json\n' > .pecot/config/projects/.active
# 子の .git は書き込めないので、作業ブランチは先に作ってチェックアウトしておく
git checkout -q -b chore/update-pecot-workflows
