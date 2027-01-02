/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { ScenarioRecord } from '../../src/domain/record.js'
import { recordPath } from '../../src/domain/projects.js'
import { writeScenarioRecord } from '../../src/infra/files.js'

export const WORKFLOW_FEATURES = 'plugins/pecot-workflow/features'
export const PR_FEATURE = `${WORKFLOW_FEATURES}/pw-skill-pr.feature`
export const PR_SKILL = 'plugins/pecot-workflow/skills/w-pr/SKILL.md'
export const PR_SCENARIO = 'PR を頼むと、Issue を閉じる PR を作る'
export const AT_10 = '2026-12-24T10:00:00.000Z'
export const AT_11 = '2026-12-24T11:00:00.000Z'

export const PR_SCENARIO_ID = '@PW-SKILL-PR-001-001'

const prFeatureText = (name: string): string => [
  'Feature: w-pr',
  '',
  `  @system @eval ${PR_SCENARIO_ID}`,
  `  Scenario: ${name}`,
  '    Given 作業のブランチに commit がある',
  '    When 利用者が PR を作るよう頼む',
  '      """',
  '      PR を作ってください',
  '      """',
  '    Then PR が作られる',
  '',
].join('\n')

export function git(repository: string, ...arguments_: readonly string[]): string {
  return execFileSync('git', arguments_, { cwd: repository, encoding: 'utf8' })
}

export function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

export function commitAll(repository: string, message: string): void {
  git(repository, 'add', '--all')
  git(repository, 'commit', '--quiet', '--message', message)
}

export function blobOf(repository: string, content: string): string {
  return execFileSync('git', ['hash-object', '--stdin'], { cwd: repository, input: content, encoding: 'utf8' }).trim()
}

/**
w-pr の .feature と SKILL.md を書く
*/
export function writeSkillFiles(repository: string): void {
  write(path.join(repository, PR_FEATURE), prFeatureText(PR_SCENARIO))
  write(path.join(repository, PR_SKILL), 'w-pr のスキル\n')
}

/**
w-pr の @eval の記録のファイルを、git を実行せずに書く。書いたパスを返す
*/
export function placeRecord(repository: string, record: ScenarioRecord): string {
  const file = recordPath(PR_FEATURE, PR_SCENARIO_ID, record.executed_at, record.commit)
  write(path.join(repository, file), `${JSON.stringify({ schema: 4, feature: PR_FEATURE, scenario: PR_SCENARIO_ID, ...record })}\n`)
  return file
}

/**
w-pr の .feature と SKILL.md を commit した main を持つ、一時の git のリポを作る
*/
export function createSkillRepository(repository: string): void {
  mkdirSync(repository, { recursive: true })
  git(repository, 'init', '--quiet', '--initial-branch=main')
  git(repository, 'config', 'user.name', 'test')
  git(repository, 'config', 'user.email', 'test@example.com')
  git(repository, 'config', 'commit.gpgsign', 'false')
  writeSkillFiles(repository)
  commitAll(repository, 'initial')
}

export interface RecordValues {
  readonly commit: string
  readonly executedAt: string
  readonly passRate?: number
  readonly files?: ScenarioRecord['read_files']['files']
}

export function evalRunRecord(values: RecordValues): ScenarioRecord {
  const passRate = values.passRate ?? 1
  return {
    kind: 'eval',
    result: passRate >= 1 ? 'passed' : 'failed',
    commit: values.commit,
    executed_at: values.executedAt,
    read_files: { known: true, files: values.files ?? [] },
    // eslint-disable-next-line unicorn/no-null -- 記録の JSON の null（data-model）
    eval: { runs: 3, pass_rate: passRate, threshold: 1, previous_pass_rate: null },
  }
}

/**
eval と同じ関数で w-pr の @eval の記録を作成し、commit する
*/
export function commitRecord(repository: string, record: ScenarioRecord): void {
  writeScenarioRecord(repository, PR_FEATURE, PR_SCENARIO_ID, record)
  commitAll(repository, `record ${record.executed_at}`)
}

/**
w-pr の @eval のシナリオの名前だけを変更し、commit する
*/
export function renameScenario(repository: string, name: string): void {
  write(path.join(repository, PR_FEATURE), prFeatureText(name))
  commitAll(repository, 'rename the scenario')
}

// 記録を 1 つのファイルに持つ形ではコンフリクトするので、開発者が取り込む側の記録を採って解消した状態にする
export function mergeTakingTheirs(repository: string, branch: string): void {
  const merge = spawnSync('git', ['merge', '--quiet', '--no-ff', '--no-edit', branch], { cwd: repository, encoding: 'utf8' })
  if (merge.status === 0) return
  git(repository, 'checkout', '--theirs', '--', `${WORKFLOW_FEATURES}/runs`)
  commitAll(repository, `merge ${branch}`)
}

/**
main から作成した 2 つのブランチで記録を 1 つずつ作成し、records の順に main へマージする
*/
export function mergeRecordsOfTwoPulls(repository: string, records: readonly [ScenarioRecord, ScenarioRecord]): void {
  const branches = records.map((record, index) => {
    const branch = `pr-${String(index + 1)}`
    git(repository, 'switch', '--quiet', '--create', branch, 'main')
    commitRecord(repository, record)
    return branch
  })
  git(repository, 'switch', '--quiet', 'main')
  for (const branch of branches) mergeTakingTheirs(repository, branch)
}

/**
最初のコミットから作成したブランチで記録を 1 つ作成し、main へマージする
*/
export function mergeRecordOfPull(repository: string, branch: string, record: ScenarioRecord): void {
  const initial = git(repository, 'rev-list', '--max-parents=0', 'main').trim()
  git(repository, 'switch', '--quiet', '--create', branch, initial)
  commitRecord(repository, record)
  git(repository, 'switch', '--quiet', 'main')
  mergeTakingTheirs(repository, branch)
}
