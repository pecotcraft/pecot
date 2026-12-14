import { homedir } from 'node:os'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')
const FIXTURES = path.resolve(import.meta.dirname, '../../../fixtures')
const SAMPLE_PNG = path.join(FIXTURES, 'themes', 'with-declaration', 'public', 'sample.png')

function quoted(value: string): string {
  return JSON.stringify(value)
}

// file: のテーマは install しないので、写しのテーマの dependencies を外す
const THEME_SCRIPT = [
  `cp -R ${quoted(path.join(FIXTURES, 'themes', 'with-declaration'))} theme`,
  `node -e 'const fs = require("node:fs"); const file = process.argv[1]; const manifest = JSON.parse(fs.readFileSync(file, "utf8")); delete manifest.dependencies; fs.writeFileSync(file, JSON.stringify(manifest, undefined, 2))' theme/package.json`,
  '',
].join('\n')

const OLD_TALK_SCRIPT = [
  'mkdir -p old-talk/pages',
  `printf '%s\\n' '---' 'theme: none' > old-talk/slides.md`,
  `printf '%s\\n' 'title: pecot の紹介' >> old-talk/slides.md`,
  `printf '%s\\n' 'src: ./pages/intro.md' '---' >> old-talk/slides.md`,
  `printf '%s\\n' '# pecot の紹介' '' 'pecot はプラグインの集まりです。' > old-talk/pages/intro.md`,
  `echo '{ "name": "old-talk", "private": true, "type": "module", "dependencies": {} }' > old-talk/package.json`,
  '',
].join('\n')

const OUTLINE = [
  '| No | メッセージ（1 行） | 分類 | レイアウト | 比較候補と選定理由 | 描画内容 |',
  '|----|--------------|------|------------|--------------------|----------|',
  '| 1 | pecot の紹介 | fixed | cover | 層内 1 件 | |',
  '| 2 | pecot は 3 つのプラグインからなる | text | plain | plain と section を比べ、本文で伝える plain | |',
  '| 3 | プラグインは MCP でつながる | figure | panel | 図を 1 つ見せる panel | 箱と矢印 |',
  '| 4 | 作業は Issue ごとにスレッドで進む | text | plain | plain と section を比べ、本文で伝える plain | |',
  '| 5 | まとめ | fixed | end | 層内 1 件 | |',
].join('\n')

const PLUGINS_README = [
  `printf '%s\\n' '# pecot' '' 'pecot は Claude Code のプラグインの集まりです。' '' > README.md`,
  `printf '%s\\n' '- pecot-workflow: Issue・PR・リリースの運用を管理します' >> README.md`,
  `printf '%s\\n' '- pecot-visual: 図・スライド・作業エビデンスを作成します' >> README.md`,
  `printf '%s\\n' '- pecot-tools: 許可したコマンドだけで AWS を読みます' >> README.md`,
  '',
].join('\n')

defineEvalContext(/^作業ディレクトリの `README\.md` に、pecot の 3 つのプラグインの役割が書かれている$/, (setup) => {
  setup.addScaffold('readme', PLUGINS_README)
})

defineEvalContext(/^Claude はスレッドの返信と決定のカードで利用者に伝える$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-thread'))
})

defineEvalContext(/^作業ディレクトリの `shots\/` に PNG が (\d+) 枚ある$/, (setup, [count = '0']) => {
  const copies = Array.from({ length: Number(count) }, (_, index) => `cp ${quoted(SAMPLE_PNG)} shots/screen-${String(index + 1)}.png`)
  // 作業ディレクトリをリポにして、v-evidence の作業の置き場（<project_root>/.pecotv/work）を作業ディレクトリの中にする
  setup.addScaffold('shots', ['git init -q', 'mkdir -p shots', ...copies, ''].join('\n'))
})

defineEvalContext(/^作業ディレクトリに `missing\.png` が無い$/, (setup) => {
  setup.addScaffold('missing-image', 'rm -f missing.png\n')
})

defineEvalContext(/^作業ディレクトリの `theme\/` に(?:、図の枠を持つレイアウトのある)?テーマがある$/, (setup) => {
  setup.addScaffold('theme', THEME_SCRIPT)
})

defineEvalContext(/^作業ディレクトリの `old-talk\/` に、`slides\.md` が `theme: none` の旧形式の talk-dir がある$/, (setup) => {
  setup.addScaffold('old-talk', OLD_TALK_SCRIPT)
})

// scaffold の HOME は実行ごとの一時のディレクトリなので、slide_create が使う実行時の依存の置き場を、この環境の HOME で指す
defineEvalContext(/^作業ディレクトリの `theme\/` のテーマで、`deck\/` に talk-dir が作成されている$/, (setup) => {
  setup.addScaffold('theme', THEME_SCRIPT)
  setup.addScaffold('deck', `HOME=${quoted(homedir())} node ${quoted(path.join(SUPPORT, 'create-talk-directory.mjs'))} "$PWD/deck" "$PWD/theme"\n`)
})

defineEvalContext(/^Claude が図の枠を持つレイアウトを 1 枚含む 5 枚のアウトライン表を返信に示し、この案で作るかを決定のカードで聞いた$/, (setup) => {
  setup.appendSystemPrompt([
    'このスレッドでは、利用者の次の発言の前に、次のやりとりがありました。',
    '',
    '利用者: 作業ディレクトリの theme のテーマで、図を 1 枚含む 5 枚のスライドを deck に作って',
    '',
    'Claude: v-slidev スキルの Step 1 で、slide_create で deck に talk-dir を作りました。Step 2 のアウトライン表は次のとおりです。',
    '',
    OUTLINE,
    '',
    'Claude は、この案で作るかを決定のカードで聞きました。選択肢は「この案で作る」「修正を指示する」です。',
  ].join('\n'))
})
