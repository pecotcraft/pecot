import assert from 'node:assert/strict'

import { Given } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { DISABLE, DOUBLED, DOUBLED_PHRASE, ENABLE } from './sentences.js'
import { stateOf } from './state.js'

const STRING_LINE = 'export const text = '

Given('コードのコメントに、助詞「も」を 2 回含む文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('src/sample.ts', `// ${DOUBLED}\n`)
})

Given('同じコードの文字列に、助詞「も」を 2 回含む文がある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => `${text}${STRING_LINE}'${DOUBLED}'\n`)
})

Given('同じコードの変数の名前に、助詞「も」が 2 回ある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => text.replace(STRING_LINE, () => `export const ${DOUBLED_PHRASE} = 1\n${STRING_LINE}`))
})

Given('コードの文字列に、助詞「も」を 2 回含む文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('src/message.py', `x = "${DOUBLED}"\n`)
})

Given('文の前に、改行のエスケープと「あ」のエスケープがある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => text.replace(DOUBLED, () => String.raw`a\n\u3042 ${DOUBLED}`))
})

Given('コードのファイルの文字列に、文書と同じ内容がある', function (this: World) {
  const state = stateOf(this)
  const [document] = state.targets
  assert.ok(document !== undefined, '文書を作成する Given の step が実行されていない')
  const code = document.replace(/^docs\/(.+)\.md$/, 'src/$1.py')
  state.writeTarget(code, `x = """\n${state.read(document)}"""\n`)
})

Given('JSON のキーと値のそれぞれに、助詞「も」を 2 回含む文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('data/sample.json', `{\n  "${DOUBLED}": 1,\n  "value": "${DOUBLED}"\n}\n`)
})

Given('YAML のキーと値のそれぞれに、助詞「も」を 2 回含む文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget('data/sample.yaml', `${DOUBLED}: 1\nvalue: ${DOUBLED}\n`)
})

interface Source {
  readonly file: string
  readonly head: string
  // 違反のある文を記載した、1 つ目と 2 つ目の部分
  readonly sentences: readonly [string, string]
  readonly tail: string
  readonly comment: (text: string) => string
}

const FEATURE_SCENARIO = `  Scenario: ${DOUBLED}\n    Given 前提がある\n`

const SOURCES: readonly Source[] = [
  {
    file: 'src/sample.ts',
    head: '',
    sentences: [`export const a = '${DOUBLED}'\n`, `export const b = '${DOUBLED}'\n`],
    tail: '',
    comment: text => `// ${text}\n`,
  },
  {
    file: 'src/sample.vue',
    head: '<template>\n',
    sentences: [`  <p>${DOUBLED}</p>\n`, `  <p>${DOUBLED}</p>\n`],
    tail: '</template>\n',
    comment: text => `  ${text}\n`,
  },
  {
    file: 'features/sample.feature',
    head: 'Feature: 名前\n\n',
    sentences: [`${FEATURE_SCENARIO}\n`, FEATURE_SCENARIO],
    tail: '',
    comment: text => `  # ${text}\n`,
  },
]

Given('TypeScript・Vue・.feature のファイルのそれぞれに、違反のある文が 2 つある', function (this: World) {
  const state = stateOf(this)
  for (const { file, head, sentences, tail } of SOURCES) state.writeTarget(file, [head, ...sentences, tail].join(''))
})

Given('どのファイルでも、1 つ目の文が、textlint-disable のコメントと textlint-enable のコメントの間にある', function (this: World) {
  const state = stateOf(this)
  for (const { file, head, sentences, tail, comment } of SOURCES) {
    const [first, second] = sentences
    state.writeTarget(file, [head, comment(DISABLE), first, comment(ENABLE), second, tail].join(''))
  }
})
