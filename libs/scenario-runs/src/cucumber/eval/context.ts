import type { HistoryTurn } from '../../domain/eval-case.js'

/**
@eval の Scenario の Given が、claude plugin eval のケースに足すもの
*/
export interface EvalSetup {
  /**
  plugins/<name> の写しを、子のセッションに読み込ませる
  */
  readonly loadPlugin: (name: string) => void
  /**
  作業ディレクトリを準備するスクリプト。case.yaml の scaffold_script が、足した順に source する
  */
  readonly addScaffold: (name: string, script: string) => void
  /**
  ディレクトリの中身を、eval のディレクトリの mocks/ に写す
  */
  readonly addMocks: (directory: string) => void
  /**
  ケースの mocks/<server>/<tool>.md に、ツールの結果を置く
  */
  readonly addMock: (server: string, tool: string, content: string) => void
  /**
  子のセッションのシステムプロンプトに足す文。prompt.md の append_system_prompt に、足した順に書く
  */
  readonly appendSystemPrompt: (text: string) => void
  /**
  依頼の前のやりとり。case.yaml の context.history_file に、足した順に書く
  */
  readonly addHistory: (turns: readonly HistoryTurn[]) => void
}

export type EvalContextHandler = (setup: EvalSetup, captures: readonly string[], documentString: string | undefined) => void

interface EvalContext {
  readonly pattern: RegExp
  readonly handler: EvalContextHandler
}

const contexts: EvalContext[] = []

/**
@eval の Scenario の Given の文と、その準備を登録する。プラグインの features/steps/eval/ の step 定義もこれで登録する
*/
export function defineEvalContext(pattern: RegExp, handler: EvalContextHandler): void {
  contexts.push({ pattern, handler })
}

export interface MatchedContext {
  readonly handler: EvalContextHandler
  readonly captures: readonly string[]
}

export function matchEvalContexts(text: string): MatchedContext[] {
  const matched: MatchedContext[] = []
  for (const { pattern, handler } of contexts) {
    const match = pattern.exec(text)
    if (match !== null) matched.push({ handler, captures: match.slice(1) })
  }
  return matched
}
