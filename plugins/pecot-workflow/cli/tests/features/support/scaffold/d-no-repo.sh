# common.sh の後に source する。ボードの設定から、リポの登録を外す
node -e '
const fs = require("node:fs")
const file = ".pecot/config/projects/github.com_example-org_1.json"
const config = JSON.parse(fs.readFileSync(file, "utf8"))
config.repositories = []
fs.writeFileSync(file, `${JSON.stringify(config, undefined, 2)}\n`)
'
