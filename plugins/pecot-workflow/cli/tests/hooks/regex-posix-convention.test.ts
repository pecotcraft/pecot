/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは hooks 配下のみ */
// hooks の `[[ =~ ]]` 用 ERE で、glibc 拡張の \s・\S を使っていないことの静的な確認。
// 例外は grep の -P（PCRE）と jq の test 関数（Oniguruma）の行だけ。走査はコメントを除いたコード行に対して行う。
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { hooksDirectory } from './_helpers/paths.js'
import { codeLines } from './_helpers/script-references.js'
import { comparePathParts } from './_helpers/text.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('PW-HOOK-COMMON')

const scripts = [...globSync('*.sh', { cwd: hooksDirectory }), ...globSync('src/**/*.sh', { cwd: hooksDirectory })]
  .filter(relative => !relative.split('/').includes('tests'))
  .toSorted(comparePathParts)

const GNU_CLASS = /\\[sS]/u
const PCRE_GREP = /\bgrep\b[^|]*\s-[A-Za-z]*P/u
const JQ_TEST = /\btest\(/u

function isExempt(line: string): boolean {
  return PCRE_GREP.test(line) || JQ_TEST.test(line)
}

function offending(lines: readonly string[]): string[] {
  return lines.filter(line => GNU_CLASS.test(line) && !isExempt(line)).map(line => line.trim())
}

describe('hooks の ERE の記法の規約', () => {
  it('走査するスクリプトを下限以上の数で列挙できる', async () => {
    await explains('hooks の ERE の記法の規約の静的なテストです。走査するスクリプトを列挙した場合に、件数が下限（20 件）以上であることを確認します。')
    const minimum = givenStepSync('走査するスクリプトの件数の下限が 20 件になっている', () => 20)
    const count = whenStepSync('走査するスクリプトを列挙して数える', () => scripts.length)
    thenStepSync('件数が下限以上になっている', () => {
      expect(count).toBeGreaterThanOrEqual(minimum)
    })
  })

  it.for(scripts.map(label => ({ label })))('$label のコード行に glibc 拡張の \\s・\\S は無い', async (row) => {
    await explains(`hooks の ERE の記法の規約の静的なテストです。\`${row.label}\` のコード行を走査した場合に、glibc 拡張の \`\\s\` と \`\\S\` が含まれないことを確認します。`)
    const text = givenStepSync('スクリプトの本文がある', () => readFileSync(path.join(hooksDirectory, row.label), 'utf8'))
    const found = whenStepSync('コード行から glibc 拡張の行を探す', () => offending(codeLines(text)))
    thenStepSync('glibc 拡張の行が無い', () => {
      expect(found, `${row.label}: glibc 拡張の空白クラスがあります。[[ =~ ]] の ERE には POSIX の [[:space:]]・[^[:space:]] を使ってください`).toEqual([])
    })
  })

  it('検出は glibc 拡張を拾い、POSIX の記法と PCRE・jq の行は拾わない', async () => {
    await explains('hooks の ERE の記法の規約の静的なテストです。検出関数に glibc 拡張の行と、POSIX の記法の行と、PCRE や jq の行を渡した場合に、glibc 拡張の行だけを検出することを確認します。')
    const lines = givenStepSync('glibc 拡張の行 2 つと、POSIX の記法・PCRE・jq の行 3 つがある', () => ({
      glibc: [String.raw`P='git\s+commit'`, String.raw`P='-C\s+\S+'`],
      others: ['P=\'git[[:space:]]+commit\'', String.raw`S=$(grep -m1 -oP '"slug":\s*"\K[^"]+' "$F")`, String.raw`| select(test("^\\s*Implement"))`],
    }))
    const results = whenStepSync('各行を検出関数に渡す', () => ({
      glibc: lines.glibc.map(line => offending([line])),
      others: lines.others.map(line => offending([line])),
    }))
    thenStepSync('glibc 拡張の行だけが検出される', () => {
      expect(results.glibc).toEqual([[String.raw`P='git\s+commit'`], [String.raw`P='-C\s+\S+'`]])
      expect(results.others).toEqual([[], [], []])
    })
  })
})
