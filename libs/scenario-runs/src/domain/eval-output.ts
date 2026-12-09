import path from 'node:path'

export interface EvalOutcome {
  /**
  プラグインを読み込む実行の数。runsPerCase は --runs を指定してもケースの既定の値を返すので使わない
  */
  readonly runs: number
  readonly passRate: number
  readonly withoutPluginPassRate: number
  /**
  プラグインを読み込む実行の trace。trace の無い実行は undefined
  */
  readonly tracePaths: readonly (string | undefined)[]
  readonly startedAt: string
}

type JsonObject = Readonly<Record<string, unknown>>

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function objects(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.filter(entry => isObject(entry)) : []
}

function isUngradedError(run: JsonObject): boolean {
  const graders = run['graders']
  return run['error'] !== null && run['error'] !== undefined && (!Array.isArray(graders) || graders.length === 0)
}

/**
claude plugin eval --json の出力から、caseDirectory のケースの結果を読む。記録できない出力は、理由を 1 行で例外にする
*/
export function evalOutcome(output: unknown, caseDirectory: string): EvalOutcome {
  if (!isObject(output)) throw new Error('claude plugin eval --json の出力の形ではありません')
  if (output['partial'] === true) {
    const reason = typeof output['partialReason'] === 'string' ? `: ${output['partialReason']}` : ''
    throw new Error(`出力が途中で打ち切られている（partial）ので記録しません${reason}`)
  }
  const name = path.posix.basename(caseDirectory)
  const found = objects(output['cases']).find(entry => entry['name'] === name)
  if (found === undefined) throw new Error(`出力にケース ${name} がありません`)
  const arms = isObject(found['arms']) ? found['arms'] : {}
  const withPlugin = objects(arms['with'])
  const runs = [...withPlugin, ...objects(arms['without'])]
  const failed = runs.find(run => isUngradedError(run))
  if (failed !== undefined) {
    throw new Error(`error で終わり採点されなかった実行があるので記録しません: ${String(failed['error'])}`)
  }
  if (runs.some(run => run['skippedPaidGraders'] === true)) {
    throw new Error('有料の grader を飛ばした実行（skippedPaidGraders）があるので記録しません')
  }
  const aggregates = isObject(found['aggregates']) ? found['aggregates'] : {}
  const score = aggregates['score']
  const scoreWithout = aggregates['scoreWithout']
  if (typeof scoreWithout !== 'number') throw new TypeError('プラグインを読み込まない実行の通過率（scoreWithout）が無いので記録しません')
  if (typeof score !== 'number') throw new TypeError('ケースの通過率（score）が無いので記録しません')
  const startedAt = output['startedAt']
  if (typeof startedAt !== 'string') throw new TypeError('出力に実行を開始した日時（startedAt）がありません')
  return {
    runs: withPlugin.length,
    passRate: score,
    withoutPluginPassRate: scoreWithout,
    tracePaths: withPlugin.map(run => typeof run['tracePath'] === 'string' ? run['tracePath'] : undefined),
    startedAt,
  }
}
