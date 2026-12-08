// RuleTester のケースを vitest のテストとして登録し、valid と invalid で決まった説明と、Given・When・Then の step を付ける。
import type { RuleTester } from 'eslint'
import { describe, it } from 'vitest'

import { explains } from './explains.js'
import { givenStep, thenStep, whenStep } from './step.js'

interface Outcome {
  readonly failed: boolean
  readonly error: unknown
}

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

// RuleTester の渡す関数は、規則でコードを解析し、結果をケースと比較して、違えば例外を投げる。
// 例外を When の中で受け取り、Then で投げ直して、比較の失敗を Then の step の失敗として残す。
async function run(body: () => unknown): Promise<Outcome> {
  try {
    await body()
    return { failed: false, error: undefined }
  }
  catch (error: unknown) {
    return { failed: true, error }
  }
}

// RuleTester の 1 つのケースを、説明と Given・When・Then の step を付けて動かす。比較の失敗は Then の step の失敗になる。
export async function runRuleCase(rule: string, kind: string, title: string, body: () => unknown): Promise<void> {
  await explains(descriptionOf(rule, kind))
  await givenStep(givenOf(rule, kind), () => title)
  const outcome = await whenStep('規則でコードを解析し、結果をケースと比較する', () => run(body))
  await thenStep(thenOf(kind), () => {
    if (outcome.failed) throw outcome.error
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
