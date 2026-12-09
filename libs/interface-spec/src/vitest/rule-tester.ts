// RuleTester のケースを vitest のテストとして登録し、valid と invalid で決まった説明と、Given・When・Then の step を付ける。
import type { RuleTester } from 'eslint'
import { describe, it } from 'vitest'

import { explains } from './explains.js'
import { replay, settledOf } from './outcome.js'
import { givenStep, thenStep, whenStep } from './step.js'

function descriptionOf(rule: string, kind: string): string {
  return kind === 'invalid'
    ? `ESLint の規則 \`${rule}\` に、違反のあるコードを読ませるテストです。ケースに書いたエラーの種類と位置で報告することを確認します。`
    : `ESLint の規則 \`${rule}\` に従ったコードを読ませるテストです。エラーを 1 つも報告しないことを確認します。`
}

function givenOf(rule: string, kind: string): string {
  return kind === 'invalid' ? `規則 \`${rule}\` の違反のあるコードのケースがある` : `規則 \`${rule}\` に従ったコードのケースがある`
}

function thenOf(kind: string): string {
  return kind === 'invalid' ? 'ケースに書いたエラーを、種類と位置のとおりに報告する' : 'エラーを 1 つも報告しない'
}

// RuleTester の 1 つのケースを、説明と Given・When・Then の step を付けて動かす。
// RuleTester の本体は、比較が違うと例外を投げる。例外を When で受け取り、Then で投げ直して、Then の step の失敗にする。
export async function runRuleCase(rule: string, kind: string, title: string, body: () => unknown): Promise<void> {
  await explains(descriptionOf(rule, kind))
  await givenStep(givenOf(rule, kind), () => title)
  const outcome = await whenStep('規則でコードを解析し、結果をケースと比較する', () => settledOf(body))
  await thenStep(thenOf(kind), () => {
    replay(outcome)
  })
}

// RuleTester は describe(規則の名前) の中に describe('valid') と describe('invalid') を作り、その中でケースごとに it を呼ぶ。
// vitest は describe の本体を後で呼ぶので、呼ばれた時点の題の並びを本体ごとに持たせる。
export function useExplainedRuleTester(tester: typeof RuleTester): void {
  let scopes: readonly string[] = []
  const register = (isOnly: boolean) => (title: string, body: () => unknown): void => {
    const [rule = '', kind = ''] = scopes
    const define = isOnly ? it.only : it
    define(title, () => runRuleCase(rule, kind, title, body))
  }
  tester.describe = (title: string, body: () => void): void => {
    const path = [...scopes, title]
    describe(title, () => {
      const saved = scopes
      scopes = path
      try {
        body()
      }
      finally {
        scopes = saved
      }
    })
  }
  tester.it = register(false)
  tester.itOnly = register(true)
}
