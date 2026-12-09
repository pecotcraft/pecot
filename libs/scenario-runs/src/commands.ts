import path from 'node:path'

import type { Kind, PluginProject } from './domain/projects.js'
import { cujProject, isRunRecord } from './domain/projects.js'
import { readFiles, requiredProjects } from './domain/read-files.js'
import type { ProjectReference, ReadFilesInput } from './domain/read-files.js'
import { buildRecord } from './domain/record.js'
import type { Result, RunRecord } from './domain/record.js'
import { selectScenarios } from './domain/select.js'
import type { Selection } from './domain/select.js'
import { listScenarios, readRecord, readStream, writeRecord } from './infra/files.js'
import { filesDifferingFromHead, headBlobs, headCommit, repositoryFiles, workingTreeBlobs } from './infra/git.js'
import { buildTargetInputs, commandProjects } from './infra/nx.js'

export interface ListEntry {
  readonly scenario: string
  readonly title: string
  readonly result: Result | null
  readonly commit: string | null
  readonly executed_at: string | null
}

export function listCommand(repositoryRoot: string, kind: Kind, projects: readonly PluginProject[]): ListEntry[] {
  return projects.flatMap(project => listScenarios(repositoryRoot, kind, project)).map((entry) => {
    const record = readRecord(repositoryRoot, kind, entry.scenario)
    return {
      scenario: entry.scenario,
      title: entry.title,
      // eslint-disable-next-line unicorn/no-null -- 記録の無いシナリオは JSON の null（contracts の list）
      result: record?.result ?? null,
      // eslint-disable-next-line unicorn/no-null -- 同上
      commit: record?.commit ?? null,
      // eslint-disable-next-line unicorn/no-null -- 同上
      executed_at: record?.executed_at ?? null,
    }
  })
}

export function selectCommand(repositoryRoot: string, kind: Kind, projects: readonly PluginProject[], isRelease: boolean): Selection[] {
  const scenarios = projects.flatMap(project => listScenarios(repositoryRoot, kind, project)).map(entry => entry.scenario)
  const records = new Map<string, RunRecord>()
  for (const scenario of scenarios) {
    const record = readRecord(repositoryRoot, kind, scenario)
    if (record !== undefined) records.set(scenario, record)
  }
  const paths = new Set<string>()
  for (const record of records.values()) {
    for (const file of record.read_files.files) paths.add(file.path)
  }
  return selectScenarios({ scenarios, records, currentBlobs: workingTreeBlobs(repositoryRoot, [...paths]), release: isRelease })
}

export interface RecordCujInput {
  readonly repositoryRoot: string
  /**
  CUJ のテストの .feature。リポのルートからのパスか絶対パス
  */
  readonly scenario: string
  readonly result: Result
  /**
  子のセッションの stream-json のファイル。依頼の文を入力したときだけ
  */
  readonly stream?: string | undefined
  /**
  利用者が実行したコマンドの行
  */
  readonly commands?: readonly string[] | undefined
  /**
  実行を開始した日時（ISO 8601）。省くと今
  */
  readonly executedAt?: string | undefined
}

function repositoryRelative(repositoryRoot: string, file: string): string {
  return path.isAbsolute(file) ? path.relative(repositoryRoot, file).split(path.sep).join('/') : path.posix.normalize(file)
}

function hasCommands(commands: readonly string[] | undefined): boolean {
  return commands !== undefined && commands.length > 0
}

/**
CUJ のテストの実行を、<tests>/cuj/runs/<名前>.json に記録する。読み込まれたファイルのどれかが作業ツリーで HEAD から変わっていれば中止する
*/
export function recordCuj(input: RecordCujInput): RunRecord {
  const scenario = repositoryRelative(input.repositoryRoot, input.scenario)
  cujProject(scenario)
  const base: ReadFilesInput = {
    scenario,
    repoFiles: repositoryFiles(input.repositoryRoot),
    stream: input.stream === undefined ? undefined : readStream(input.stream),
    commands: input.commands,
    commandProjects: hasCommands(input.commands) ? commandProjects(input.repositoryRoot) : new Map<string, ProjectReference>(),
  }
  const targetInputs = new Map<string, readonly string[]>()
  for (const project of requiredProjects(base)) {
    const files = buildTargetInputs(input.repositoryRoot, project.project)
    if (files !== undefined) targetInputs.set(project.project, files)
  }
  const read = readFiles({ ...base, targetInputs })
  const differing = filesDifferingFromHead(input.repositoryRoot, read.files.filter(file => !isRunRecord(file)))
  if (differing.length > 0) {
    throw new Error(`作業ツリーで HEAD と違うファイルがあるので記録しません。commit してから実行し直してください: ${differing.join(', ')}`)
  }
  const record = buildRecord({
    kind: 'cuj',
    scenario,
    result: input.result,
    commit: headCommit(input.repositoryRoot),
    executedAt: input.executedAt ?? new Date().toISOString(),
    readFiles: read,
    blobs: headBlobs(input.repositoryRoot),
  })
  writeRecord(input.repositoryRoot, record)
  return record
}
