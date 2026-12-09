// テストの操作と確かめを、名前の付いた Allure の step として残す。名前は「何を・どうする」で書く（.claude/rules/test-conventions.md）。
// interface-env: NX_TASK_TARGET_TARGET
import { step as allureStep } from 'allure-js-commons'
import { step as allureStepSync } from 'allure-js-commons/sync'
import { TestRunner } from 'vitest'

import { isAllureEnabled } from './allure-reporter.js'

// reporter の無いところで呼ぶと、allure-js-commons が呼ぶたびに警告を標準出力に出す。外では本体を呼ぶだけにする。
export async function step<T>(name: string, body: () => T | PromiseLike<T>): Promise<T> {
  return isAllureEnabled(process.env) ? await allureStep(name, body) : await body()
}

// 本体が同期のテスト向け。allure-vitest の README の「Sync API」の案内どおり、allure-js-commons/sync の step を使う。
export function stepSync<T>(name: string, body: () => T): T {
  return isAllureEnabled(process.env) ? allureStepSync(name, body) : body()
}

// テストが共通で呼ぶ補助向け。動いているテストの中でだけ step にする。
// beforeAll の step は、allure-vitest が describe のテストごとに写す。そこでは本体を呼ぶだけにする（attachJsonInTest と同じ）。
export async function stepInTest<T>(name: string, body: () => T | PromiseLike<T>): Promise<T> {
  return TestRunner.getCurrentTest() === undefined ? await body() : await step(name, body)
}

// stepInTest の、本体が同期の補助向け。
export function stepSyncInTest<T>(name: string, body: () => T): T {
  return TestRunner.getCurrentTest() === undefined ? body() : stepSync(name, body)
}

// シナリオの書式の step（.claude/rules/test-conventions.md）。`then` という名前の export は、module を thenable にするので作らない。
type Marker = 'Given' | 'When' | 'Then'

function marked(marker: Marker, name: string): string {
  return `${marker}: ${name}`
}

export async function givenStep<T>(name: string, body: () => T | PromiseLike<T>): Promise<T> {
  return await step(marked('Given', name), body)
}

export async function whenStep<T>(name: string, body: () => T | PromiseLike<T>): Promise<T> {
  return await step(marked('When', name), body)
}

export async function thenStep<T>(name: string, body: () => T | PromiseLike<T>): Promise<T> {
  return await step(marked('Then', name), body)
}

export function givenStepSync<T>(name: string, body: () => T): T {
  return stepSync(marked('Given', name), body)
}

export function whenStepSync<T>(name: string, body: () => T): T {
  return stepSync(marked('When', name), body)
}

export function thenStepSync<T>(name: string, body: () => T): T {
  return stepSync(marked('Then', name), body)
}
