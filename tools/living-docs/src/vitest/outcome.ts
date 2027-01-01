// When の step で操作の結果か例外を値として受け取り、Then の step で matcher に渡す補助。
// 書式は .claude/rules/test-steps.md の「Given・When・Then」にある。
export type Outcome<T> = { readonly threw: false, readonly value: T } | { readonly threw: true, readonly error: unknown }

export function outcomeOf<T>(body: () => T): Outcome<T> {
  try {
    return { threw: false, value: body() }
  }
  catch (error) {
    return { threw: true, error }
  }
}

export async function settledOf<T>(body: () => T | PromiseLike<T>): Promise<Outcome<T>> {
  try {
    return { threw: false, value: await body() }
  }
  catch (error) {
    return { threw: true, error }
  }
}

// 例外なら投げ直し、結果ならその値を返す。`expect(() => replay(outcome)).toThrow(…)` の形で今の matcher をそのまま使う。
export function replay<T>(outcome: Outcome<T>): T {
  if (outcome.threw) throw outcome.error
  return outcome.value
}

// `.rejects`・`.resolves` の matcher に渡す版。例外なら拒否され、結果ならその値で解決する Promise を返す。
// eslint-disable-next-line @typescript-eslint/require-await -- async にして、replay の例外を拒否の理由に変える
export async function replayAsync<T>(outcome: Outcome<T>): Promise<T> {
  return replay(outcome)
}
