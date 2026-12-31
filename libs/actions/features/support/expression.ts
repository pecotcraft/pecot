import { Evaluator, Lexer, Parser, data } from '@actions/expressions'
import type { FunctionDefinition } from '@actions/expressions/funcs/info'
import { truthy } from '@actions/expressions/result'

/**
job と step の結果。skipped と cancelled では、success() と failure() のどちらも偽になる
*/
export type JobStatus = 'success' | 'failure' | 'skipped' | 'cancelled'

/**
式の文脈（github・vars など）の名前と値
*/
export type Contexts = Readonly<Record<string, unknown>>

function statusFunction(name: string, isTrue: boolean): FunctionDefinition {
  return { name, minArgs: 0, maxArgs: 0, call: () => new data.BooleanData(isTrue) }
}

// 状態の関数は @actions/expressions に無い。実行全体の取り消しは扱わないので、cancelled() はいつも偽になる
function statusFunctions(status: JobStatus): FunctionDefinition[] {
  return [
    statusFunction('success', status === 'success'),
    statusFunction('failure', status === 'failure'),
    statusFunction('cancelled', false),
    statusFunction('always', true),
  ]
}

function evaluate(expression: string, contexts: Contexts, status: JobStatus): data.ExpressionData {
  const dictionary: unknown = JSON.parse(JSON.stringify(contexts), data.reviver)
  if (!(dictionary instanceof data.Dictionary)) throw new TypeError('式の文脈を辞書にできません')
  const functions = statusFunctions(status)
  const tree = new Parser(new Lexer(expression).lex().tokens, Object.keys(contexts), functions).parse()
  return new Evaluator(tree, dictionary, new Map(functions.map(definition => [definition.name, definition]))).evaluate()
}

/**
式の値を、runner が input と環境変数へ渡す文字列に変換する
*/
export function evaluateText(expression: string, contexts: Contexts, status: JobStatus): string {
  return evaluate(expression, contexts, status).coerceString()
}

/**
if の式が真か
*/
export function isConditionMet(expression: string, contexts: Contexts, status: JobStatus): boolean {
  return truthy(evaluate(expression, contexts, status))
}
