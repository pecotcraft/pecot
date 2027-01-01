/**
@eval の Scenario の step の種類。Cucumber.js は、`*` の step と、その後の And・But を Unknown にする
*/
export type StepKind = 'Context' | 'Action' | 'Outcome'

const KINDS: ReadonlySet<string> = new Set<StepKind>(['Context', 'Action', 'Outcome'])

function isStepKind(type: string | undefined): type is StepKind {
  return type !== undefined && KINDS.has(type)
}

/**
step の種類。種類の決まらない step は、直前の step と同じ種類にする
*/
export function stepKind(type: string | undefined, previous: StepKind | undefined): StepKind | undefined {
  return isStepKind(type) ? type : previous
}

/**
step に渡す文。doc string か、入力のファイルのどちらか 1 つから取る。どちらも無ければ undefined
*/
export function stepInput(text: string, documentString: string | undefined, contents: ReadonlyMap<string, string>): string | undefined {
  const content = contents.get(text)
  if (documentString !== undefined && content !== undefined) throw new Error(`step の入力が、doc string と steps.json の両方にあります: ${text}`)
  return documentString ?? content
}

/**
steps.json のキーのうち、Scenario のどの step の文とも一致しないもの。
step の文だけを変更すると、Then の採点の定義が使われず、モデルの採点に替わる。それを評価の前に見つける
*/
export function unusedInputs(contents: ReadonlyMap<string, string>, steps: readonly { readonly text: string }[]): string[] {
  const texts = new Set(steps.map(({ text }) => text))
  const unused: string[] = []
  for (const text of contents.keys()) if (!texts.has(text)) unused.push(text)
  return unused
}
