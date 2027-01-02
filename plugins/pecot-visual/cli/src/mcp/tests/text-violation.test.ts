/**
@module-tag component-integration
*/
// lintText と pecot-text-lint が、ツールの文面確認と同じ規則名を返すことの統合テスト。ツールの文面確認は、各ツールのテストが見る。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { lintText } from '@pecot/text-rules'
import { afterEach, describe, expect, it } from 'vitest'

import { attachOutput } from '../../../tests/_helpers/attach.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { useTemporaryDirectory } from '../../../tests/_helpers/temporary-directory.js'
import { PARITY_RULES, PARITY_TEXT } from '../tools/tests/_text-rules.js'

testFeature('TEXT_RULES-LIBRARY-LINT_TEXT')

const workDirectory = useTemporaryDirectory('pecotv-test-text-violation-')

afterEach(() => {
  rmSync(workDirectory(), { recursive: true, force: true })
})

describe('止める場所ごとの規則名の一致', () => {
  it('fragment を lintText に渡すと、ほかの止める場所と同じ 3 つの規則名を返す', async () => {
    await explains('文章規則を確認する `lintText` に、禁止された表現を含む文を `fragment` として渡した場合のテストです。ほかの確認の場所と同じ、3 つの規則名の違反が返ることを確認します。')
    const text = givenStepSync('禁止された表現を含む文がある', () => PARITY_TEXT)
    const findings = await whenStep('禁止された表現を fragment として lintText に渡す', async () => await lintText(text, 'fragment'))

    thenStepSync('規則名の集合が 3 つの規則名と一致する', () => {
      expect(new Set(findings.map(finding => finding.ruleId))).toStrictEqual(PARITY_RULES)
    })
  })

  it.each([
    ['pecot-text-lint（bin）の .md', 'parity.md', `${PARITY_TEXT}\n`, []],
    ['pecot-text-lint（bin）の .ts の文字列', 'parity.ts', `export const text = '${PARITY_TEXT}'\n`, []],
    ['pecot-text-lint（bin）の .vue の template', 'parity.vue', `<template>\n  <p>${PARITY_TEXT}</p>\n</template>\n`, []],
    ['pecot-text-lint（bin）の --commit-msg', 'COMMIT_EDITMSG', `fix: ${PARITY_TEXT}\n`, ['--commit-msg']],
  ])('%s のとき、ほかの止める場所と同じ 3 つの規則名を返す', async (_name, name, content, options) => {
    await explains('`pecot-text-lint` に、禁止された表現を含むファイルを渡した場合のテストです。終了コードが 1 になり、出力された違反の規則名が、ほかの確認の場所と同じ 3 つになることを確認します。')
    const entry = fileURLToPath(import.meta.resolve('@pecot/text-rules'))
    const bin = path.join(path.dirname(entry), 'bin', 'pecot-text-lint.js')
    const file = workDirectory(name)
    givenStepSync('禁止された表現を含むファイルを置いてある', () => {
      writeFileSync(file, content, 'utf8')
    })

    const result = whenStepSync('pecot-text-lint でファイルを確認する', () => {
      const spawned = spawnSync(process.execPath, [bin, ...options, file], { encoding: 'utf8' })
      attachOutput(`pecot-text-lint ${options.join(' ')} ${name}`, spawned.status ?? undefined, spawned.stdout, spawned.stderr)
      return spawned
    })

    thenStepSync('終了コードが 1 になり、出力された規則名の集合が 3 つの規則名と一致する', () => {
      // 出力行は「file:line:col ruleId message」
      const ruleIds = result.stdout.split('\n').filter(line => /^\S+:\d+:\d+ /.test(line)).map(line => line.split(' ', 2)[1])
      expect(result.status).toBe(1)
      expect(new Set(ruleIds)).toStrictEqual(PARITY_RULES)
    })
  })
})
