import { createHash } from 'node:crypto'
import path from 'node:path'

export interface ScenarioProject {
  readonly project: string
  readonly root: string
  readonly features: string
  /**
  テスト環境につなぐ target が実行する Scenario のタグ。無ければ、@system と @system-integration のすべて
  */
  readonly outsideTag?: '@github'
}

// シナリオは project の直下の features/ の .feature に書く。pecot のサーバの名前は root のディレクトリの名前と同じ
export const SCENARIO_PROJECTS: readonly ScenarioProject[] = [
  { project: 'pecot-workflow', root: 'plugins/pecot-workflow', features: 'plugins/pecot-workflow/features' },
  { project: 'pecot-visual', root: 'plugins/pecot-visual', features: 'plugins/pecot-visual/features' },
  { project: 'pecot-tools', root: 'plugins/pecot-tools', features: 'plugins/pecot-tools/features' },
  { project: 'pecot-coordinator', root: 'plugins/pecot-coordinator', features: 'plugins/pecot-coordinator/features' },
  { project: 'pecot-actions', root: 'libs/actions', features: 'libs/actions/features' },
  { project: 'scenario-runs', root: 'libs/scenario-runs', features: 'libs/scenario-runs/features' },
  { project: 'ci', root: 'libs/ci', features: 'libs/ci/features', outsideTag: '@github' },
]

/**
Scenario の判定の手段。@eval のタグがあれば eval、無ければ 1 回の実行の assert
*/
export type Kind = 'assert' | 'eval'

export function scenarioProject(name: string): ScenarioProject {
  const found = SCENARIO_PROJECTS.find(entry => entry.project === name)
  if (found === undefined) {
    throw new Error(`シナリオを持つ project ではありません: ${name}（${SCENARIO_PROJECTS.map(entry => entry.project).join('・')}）`)
  }
  return found
}

export function featuresDirectory(project: ScenarioProject): string {
  return project.features
}

/**
.feature の記録のディレクトリ。同じディレクトリの runs/<名前>
*/
export function recordDirectory(feature: string): string {
  return path.posix.join(path.posix.dirname(feature), 'runs', path.posix.basename(feature, '.feature'))
}

/**
1 回の実行の記録のファイルのパス。名前は <実行の日時>-<commit の先頭 7 桁>-<Scenario の名前の sha1 の先頭 8 桁>.json
*/
export function recordPath(feature: string, scenario: string, executedAt: string, commit: string): string {
  const executed = executedAt.replaceAll(/[-:.]/gu, '')
  const hash = createHash('sha1').update(scenario).digest('hex').slice(0, 8)
  return path.posix.join(recordDirectory(feature), `${executed}-${commit.slice(0, 7)}-${hash}.json`)
}

/**
.feature のパスが、どの project の features/ の下にあるかを求める。どれの下にも無ければ undefined
*/
export function featureProject(feature: string): ScenarioProject | undefined {
  return feature.endsWith('.feature')
    ? SCENARIO_PROJECTS.find(entry => feature.startsWith(`${featuresDirectory(entry)}/`))
    : undefined
}

// 記録のファイルは、同じ実行で続けて書くので HEAD と比べない
export function isRunRecord(file: string): boolean {
  const parts = file.split('/')
  const name = parts.at(-1) ?? ''
  return parts.at(-3) === 'runs' && name.length > '.json'.length && name.endsWith('.json') && parts.slice(0, -3).includes('features')
}
