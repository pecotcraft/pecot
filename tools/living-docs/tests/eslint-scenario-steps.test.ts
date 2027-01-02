/**
@module-tag component-integration
*/
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { RuleTester } from 'eslint'
import { parser } from 'typescript-eslint'
import { describe, expect, it } from 'vitest'
import { attachOutput } from '../src/vitest/attach.js'
import { scenarioStepsConfig, scenarioStepsPlugin, scenarioStepsRule } from '../src/eslint/scenario-steps.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'
import { useExplainedRuleTester } from '../src/vitest/rule-tester.js'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'

testFeature('LIVING_DOCS-COMMAND-LINT')

useExplainedRuleTester(RuleTester)

const RULE_FILE = path.join(import.meta.dirname, '..', 'src', 'eslint', 'scenario-steps.ts')
const PACKAGE_JSON = path.join(import.meta.dirname, '..', 'package.json')
const SEE = '(see "Given・When・Then" in .claude/rules/test-steps.md)'
const GIVEN = 'givenStepSync(\'g\', () => {})'
const WHEN = 'whenStepSync(\'w\', () => {})'
const THEN = 'thenStepSync(\'t\', () => {})'
const RUN_CASE = `function runCase(row) { ${GIVEN}; ${WHEN}; ${THEN} }`

const ruleTester = new RuleTester({ languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } })

ruleTester.run('test-scenario/steps', scenarioStepsRule, {
  valid: [
    { name: '同期の 3 種類の step を順に持つテストは止めない', code: `it('t', () => { ${GIVEN}; ${WHEN}; ${THEN} })` },
    {
      name: 'async の 3 種類の step を順に持つテストは止めない',
      code: 'it(\'t\', async () => { const a = await givenStep(\'g\', () => 1); const b = await whenStep(\'w\', () => a); await thenStep(\'t\', () => { expect(b).toBe(1) }) })',
    },
    { name: '同じ種類の step が続くテストも止めない', code: `test('t', () => { ${GIVEN}; ${GIVEN}; ${WHEN}; ${THEN}; ${THEN} })` },
    {
      name: '補助の本体の中の入れ子の step は数えない',
      code: `it('t', async () => { ${GIVEN}; await whenStep('w', async () => { await step('入れ子', () => {}); ${GIVEN} }); ${THEN} })`,
    },
    { name: '式の本体の中の step も記述の順に数える', code: `it('t', () => [${GIVEN}, ${WHEN}, ${THEN}])` },
    { name: '補助でない呼び出しに渡した関数の中の step は数える', code: `it('t', () => { [1].forEach(() => ${GIVEN}); ${WHEN}; ${THEN} })` },
    { name: '同じファイルの関数宣言を呼ぶ表のテストは、関数の中の step を数える', code: `${RUN_CASE}\nit.for(rows)('$name を読む', (row) => runCase(row))` },
    {
      name: '同じファイルのアロー関数を呼ぶテストは、関数の中の step を数える',
      code: `const runCase = async (row) => { await whenStep('w', () => row); ${THEN} }\nit('t', async () => { ${GIVEN}; await runCase(1) })`,
    },
    { name: '本体が識別子のテストは、その関数の本体を読む', code: `async function run() { ${GIVEN}; ${WHEN}; ${THEN} }\nit('t', run)` },
    { name: '本体の中で定義した関数も、呼び出しの位置で数える', code: `it('t', () => { const check = function () { ${THEN} }; ${GIVEN}; ${WHEN}; check() })` },
    { name: '同じ関数を 2 回呼ぶ関数も、読んだ結果で数える', code: `function arrange() { ${GIVEN} }\nit('t', () => { arrange(); arrange(); ${WHEN}; ${THEN} })` },
    { name: '自分を呼ぶ再帰の関数も、1 回だけ読んで数える', code: `function walk(n) { ${GIVEN}; if (n > 0) walk(n - 1); ${WHEN}; ${THEN} }\nit('t', () => walk(2))` },
    { name: '宣言の無い関数の呼び出しは、step を数えずに飛ばす', code: `it('t', () => { prepare(); ${GIVEN}; ${WHEN}; ${THEN} })` },
    { name: 'it.todo は本体を持たないので見ない', code: 'it.todo(\'あとで書く\')' },
    { name: 'beforeEach などのフックは見ない', code: 'test.beforeEach(() => {})' },
    { name: 'it と test 以外の呼び出しは見ない', code: 'describe(\'d\', () => { run() })' },
    { name: '本体と識別子の無い it は見ない', code: 'it(\'t\')' },
  ],
  invalid: [
    { name: 'Then の step が無いテストを止める', code: `it('t', () => { ${GIVEN}; ${WHEN} })`, errors: [{ message: `missing Then step ${SEE}` }] },
    { name: 'Given と Then の step が無いテストを止める', code: `it('t', () => { ${WHEN} })`, errors: [{ message: `missing Given and Then steps ${SEE}` }] },
    { name: 'step を 1 つも持たないテストを止める', code: 'it(\'t\', () => {})', errors: [{ message: `missing Given, When and Then steps ${SEE}` }] },
    {
      name: '入れ子の step だけでは種類がそろわない',
      code: `it('t', () => { givenStepSync('g', () => { ${WHEN}; ${THEN} }) })`,
      errors: [{ message: `missing When and Then steps ${SEE}` }],
    },
    {
      name: 'When・Given・Then の順のテストを止める',
      code: `it('t', () => { ${WHEN}; ${GIVEN}; ${THEN} })`,
      errors: [{ message: `steps out of order: When, Given, Then; expected Given, When, Then ${SEE}` }],
    },
    {
      name: 'Then の後に When を再び置いたテストを止める',
      code: `it('t', () => { ${GIVEN}; ${WHEN}; ${THEN}; ${WHEN}; ${THEN} })`,
      errors: [{ message: `steps out of order: Given, When, Then, When, Then; expected Given, When, Then ${SEE}` }],
    },
    {
      name: '同じ関数を 2 回呼んで Then の後に When が来るテストを止める',
      code: `function act() { ${WHEN}; ${THEN} }\nit('t', () => { ${GIVEN}; act(); act() })`,
      errors: [{ message: `steps out of order: Given, When, Then, When, Then; expected Given, When, Then ${SEE}` }],
    },
    {
      name: '本体の中で定義しただけで呼ばない関数の step は数えない',
      code: `it('t', () => { function arrange() { ${GIVEN} }; ${WHEN}; ${THEN} })`,
      errors: [{ message: `missing Given step ${SEE}` }],
    },
    {
      name: 'import した関数を呼ぶだけの表のテストは、読めない関数の名前を挙げて止める',
      code: 'import { runCase } from \'./cases.js\'\nit.for(rows)(\'$name を読む\', (row) => runCase(row))',
      errors: [{ message: `missing Given, When and Then steps; cannot read function 'runCase' in this file ${SEE}` }],
    },
    {
      name: '本体が import した識別子のテストも、読めない関数の名前を挙げて止める',
      code: 'import run from \'./run.js\'\nit(\'t\', run)',
      errors: [{ message: `missing Given, When and Then steps; cannot read function 'run' in this file ${SEE}` }],
    },
    {
      name: '関数を返す呼び出しで作った関数と引数の関数は、読めない関数として挙げる',
      code: `const arrange = makeArrange()\nit('t', (check) => { arrange(); ${WHEN}; check() })`,
      errors: [{ message: `missing Given and Then steps; cannot read functions 'arrange' and 'check' in this file ${SEE}` }],
    },
    {
      name: '同じファイルの関数の中で呼んだ読めない関数も挙げる',
      code: `import { act } from './act.js'\nfunction runCase() { ${GIVEN}; act() }\nit('t', () => runCase())`,
      errors: [{ message: `missing When and Then steps; cannot read function 'act' in this file ${SEE}` }],
    },
    {
      name: 'explains・step・expect は読めない関数として挙げない',
      code: `import { explains, step } from './h.js'\nimport { expect } from 'vitest'\nit('t', async () => { await explains('x'); await step('s', () => { expect(1).toBe(1) }); ${GIVEN} })`,
      errors: [{ message: `missing When and Then steps ${SEE}` }],
    },
    {
      name: '再帰の関数で Then が欠けるテストも止める',
      code: `function walk(n) { ${GIVEN}; if (n > 0) walk(n - 1); ${WHEN} }\nit('t', () => walk(2))`,
      errors: [{ message: `missing Then step ${SEE}` }],
    },
    {
      name: '本体が宣言の無い識別子のテストは、名前を挙げずに止める',
      code: 'it(\'t\', undeclared)',
      errors: [{ message: `missing Given, When and Then steps ${SEE}` }],
    },
    {
      name: '設定の globals の関数を呼ぶだけのテストも、名前を挙げずに止める',
      code: 'it(\'t\', () => runCase())',
      languageOptions: { globals: { runCase: 'readonly' } },
      errors: [{ message: `missing Given, When and Then steps ${SEE}` }],
    },
    { name: 'it.each の表のテストも止める', code: `it.each(rows)('$name', () => { ${GIVEN} })`, errors: [{ message: `missing When and Then steps ${SEE}` }] },
    { name: 'skipIf で修飾したテストも止める', code: `test.skipIf(c)('t', () => { ${THEN} })`, errors: [{ message: `missing Given and When steps ${SEE}` }] },
    {
      name: '入れ子の describe の中のテストも止める',
      code: `describe('d', () => { describe('e', () => { it('t', () => { ${GIVEN}; ${THEN} }) }) })`,
      errors: [{ message: `missing When step ${SEE}` }],
    },
  ],
})

const typedTester = new RuleTester({ languageOptions: { parser, ecmaVersion: 'latest', sourceType: 'module' } })

typedTester.run('test-scenario/steps の typescript-eslint の parser', scenarioStepsRule, {
  valid: [
    {
      name: '型引数と型の注釈を持つテストも、3 種類の step を数える',
      code: 'const runCase = async (row: { n: number }): Promise<void> => { await thenStep(\'t\', () => row) }\nit(\'t\', async () => { const n = await givenStep<number>(\'g\', () => 1); await whenStep(\'w\', () => n satisfies number); await runCase({ n }) })',
    },
  ],
  invalid: [
    {
      name: '型の注釈を持つテストでも、Then が欠けていれば止める',
      code: 'it(\'t\', async (): Promise<void> => { const n: number = await givenStep<number>(\'g\', () => 1); await whenStep(\'w\', () => n) })',
      errors: [{ message: `missing Then step ${SEE}` }],
    },
  ],
})

describe('scenarioStepsConfig', () => {
  it('渡した files に、test-scenario/steps を当てるブロックを返す', async () => {
    await explains('`scenarioStepsConfig` の返す flat config のテストです。2 つの glob を `files` に同じ順で持ち、規則を error で有効にすることを確認します。')
    const files = givenStepSync('対象のファイルの glob が 2 つある', () => ['src/**/tests/**/*.ts', '**/*.test.ts'])
    const block = whenStepSync('glob を渡して、flat config のブロックを作成する', () => scenarioStepsConfig(files))
    thenStepSync('glob を同じ順に持ち、規則を error で有効にするブロックを返す', () => {
      expect(block.files).toEqual(['src/**/tests/**/*.ts', '**/*.test.ts'])
      expect(block.rules).toEqual({ 'test-scenario/steps': 'error' })
      expect(block.plugins['test-scenario'].rules.steps).toBe(scenarioStepsRule)
    })
  })

  it('plugin が、名前と package.json の版を meta に持つ', async () => {
    await explains('plugin の `meta` のテストです。名前と namespace が `test-scenario` で、版が `package.json` の version と一致することを確認します。')
    givenStepSync('living-docs の package.json がある', () => PACKAGE_JSON)
    const packageJson: unknown = whenStepSync<unknown>('package.json を読み込む', () => JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')))
    thenStepSync('plugin の meta が、名前と package.json の版を持つ', () => {
      expect(packageJson).toMatchObject({ version: scenarioStepsPlugin.meta.version })
      expect(scenarioStepsPlugin.meta).toMatchObject({ name: 'test-scenario', namespace: 'test-scenario' })
    })
  })
})

describe('規則のファイル', () => {
  it('子プロセスの node が、型を除去して import できる', async () => {
    await explains('子プロセスの node で規則の `.ts` を直接 import するテストです。型の除去だけで読み込め、`scenarioStepsConfig` を関数として取得できることを確認します。')
    const url = givenStepSync('規則の .ts のファイルがある', () => pathToFileURL(RULE_FILE).href)
    const output = whenStepSync('子プロセスの node で、規則のファイルを import する', () => {
      const printed = execFileSync(
        process.execPath,
        ['--input-type=module', '--eval', `const m = await import(${JSON.stringify(url)}); console.log(typeof m.scenarioStepsConfig)`],
        { encoding: 'utf8' },
      )
      attachOutput(`node --eval import ${path.basename(RULE_FILE)}`, 0, printed, '')
      return printed
    })
    thenStepSync('設定を作る関数を取得できる', () => {
      expect(output.trim()).toBe('function')
    })
  })
})
