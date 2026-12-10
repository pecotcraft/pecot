#!/usr/bin/env bash
# @eval の Scenario の準備。common.sh が作ったボードの設定に集約リポジトリを書き、その設定をアクティブにする
# project_get はアクティブな設定だけを読む。利用者の手元では、w-onboarding の project_activate が設定をアクティブにする
set -euo pipefail

node -e '
const fs = require("node:fs")
const file = ".pecot/config/projects/github.com_example-org_1.json"
const config = JSON.parse(fs.readFileSync(file, "utf8"))
config.aggregation_repo = "example-org/example-app"
fs.writeFileSync(file, `${JSON.stringify(config, undefined, 2)}\n`)
'
printf 'github.com_example-org_1.json\n' > .pecot/config/projects/.active
