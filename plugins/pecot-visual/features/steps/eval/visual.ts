/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

import { defineEvalContext } from '../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import { parseHistory } from '../../../../../libs/scenario-runs/src/domain/eval-history.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')
const FIXTURES = path.resolve(import.meta.dirname, '../../../cli/tests/fixtures')
const THEME = path.join(FIXTURES, 'themes', 'with-declaration')

function quoted(value: string): string {
  return JSON.stringify(value)
}

function scaffold(setup: EvalSetup, name: string, prefix = ''): void {
  setup.addScaffold(name, `${prefix}${readFileSync(path.join(SUPPORT, 'scaffold', `${name}.sh`), 'utf8')}`)
}

// file: のテーマは install しないので、写しのテーマの dependencies を外す
const THEME_SCRIPT = [
  `cp -R ${quoted(THEME)} theme`,
  `node -e 'const fs = require("node:fs"); const file = process.argv[1]; const manifest = JSON.parse(fs.readFileSync(file, "utf8")); delete manifest.dependencies; fs.writeFileSync(file, JSON.stringify(manifest, undefined, 2))' theme/package.json`,
  '',
].join('\n')

defineEvalContext(/^Claude はスレッドの返信と決定のカードで利用者に伝える$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-thread'))
})

defineEvalContext(/^作業ディレクトリの `docs\/flow\.md` に、注文のキャンセルの 4 つの工程と、支払いの確認での分かれ道が書かれている$/, (setup) => {
  scaffold(setup, 'flow')
})

defineEvalContext(/^作業ディレクトリの `screenshots\/` に、操作の順に `1\.png` から `12\.png` まで番号を付けた PNG が 12 枚ある$/, (setup) => {
  scaffold(setup, 'screenshots', `screenshots_directory=${quoted(path.join(SUPPORT, 'screenshots'))}\n`)
})

defineEvalContext(/^作業ディレクトリに、問い合わせの返信の遅れを調査した報告書がある$/, (setup) => {
  scaffold(setup, 'report')
})

// scaffold の HOME は実行ごとの一時のディレクトリなので、slide_create が使う実行時の依存の置き場を、この環境の HOME で指す
defineEvalContext(/^作業ディレクトリに、テーマを参照する Slidev のプロジェクトがある$/, (setup) => {
  setup.addScaffold('theme', THEME_SCRIPT)
  setup.addScaffold('deck', `HOME=${quoted(homedir())} node ${quoted(path.join(SUPPORT, 'create-project-directory.mjs'))} "$PWD/deck" "$PWD/theme"\n`)
})

defineEvalContext(/^Claude が、5 枚のスライドのアウトラインの承認を利用者に依頼している$/, (setup, _captures, text) => {
  if (text === undefined) throw new Error('前のやりとりを、入力のファイルに書いてください')
  setup.addHistory(parseHistory(text))
})
