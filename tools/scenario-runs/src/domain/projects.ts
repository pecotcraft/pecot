import path from 'node:path'

export interface ScenarioProject {
  readonly project: string
  readonly root: string
  readonly features: string
  /**
  テスト環境につなぐ target ごとの、実行する Scenario のタグ。無ければ、1 つの target が @system と @system-integration のすべてを実行する
  */
  readonly outsideTags?: readonly string[]
}

// シナリオは project の直下の features/ の .feature に書く。pecot のサーバの名前は root のディレクトリの名前と同じ
export const SCENARIO_PROJECTS: readonly ScenarioProject[] = [
  { project: 'pecot-workflow', root: 'plugins/pecot-workflow', features: 'plugins/pecot-workflow/features' },
  { project: 'pecot-visual', root: 'plugins/pecot-visual', features: 'plugins/pecot-visual/features' },
  { project: 'pecot-tools', root: 'plugins/pecot-tools', features: 'plugins/pecot-tools/features' },
  { project: 'pecot-coordinator', root: 'plugins/pecot-coordinator', features: 'plugins/pecot-coordinator/features' },
  { project: 'pecot-actions', root: 'packages/pecot-actions', features: 'packages/pecot-actions/features' },
  { project: 'scenario-runs', root: 'tools/scenario-runs', features: 'tools/scenario-runs/features' },
  { project: 'ci', root: 'tools/ci', features: 'tools/ci/features', outsideTags: ['@github', '@aws'] },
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

// 開発ツールと開発スキルのシナリオは要件の番号とシナリオの番号、ほかのシナリオはシナリオの番号を、記録のファイル名に使用する
const SCENARIO_IDS = [/^@scenario-[\da-z_-]+-(\d{3,})$/u, /^@[A-Z_]+-[A-Z]+-[\dA-Z_]+-(\d{3,}-\d{3,})$/u]

function scenarioNumber(tag: string): string | undefined {
  return SCENARIO_IDS.map(pattern => pattern.exec(tag)?.[1]).find(number => number !== undefined)
}

/**
タグの中の、シナリオの識別子（@scenario-<.feature の名前>-<番号> か、@<project の名前>-<適用する範囲>-<機能>-<要件の番号>-<番号>）。無ければ undefined
*/
export function scenarioIdOf(tags: Iterable<string>): string | undefined {
  return [...tags].find(tag => scenarioNumber(tag) !== undefined)
}

/**
1 回の実行の記録のファイルのパス。名前は <実行の日時>-<commit の先頭 7 桁>-<シナリオの識別子の番号>.json
*/
export function recordPath(feature: string, id: string, executedAt: string, commit: string): string {
  const number = scenarioNumber(id)
  if (number === undefined) throw new Error(`シナリオの識別子の形ではありません: ${id}`)
  const executed = executedAt.replaceAll(/[-:.]/gu, '')
  return path.posix.join(recordDirectory(feature), `${executed}-${commit.slice(0, 7)}-${number}.json`)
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
