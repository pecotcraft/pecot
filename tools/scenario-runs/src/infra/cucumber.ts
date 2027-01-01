import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

const RUNNER = path.resolve(import.meta.dirname, '../cucumber/run-profile.mjs')

export interface ProfileRun {
  /**
  cucumber.mjs のパス。cwd からの相対パスか絶対パス
  */
  readonly config: string
  readonly profile: 'default' | 'eval'
  readonly tags: string
  /**
  実行する <feature>:<line>。空なら profile の paths のすべて
  */
  readonly paths: readonly string[]
  readonly cwd: string
}

export type RunProfile = (run: ProfileRun) => number

/**
cucumber-js の profile を、別の node のプロセスで実行し、終了コードを返す。profile ごとに読み込む step 定義が違うので、プロセスを分ける
*/
export const runProfile: RunProfile = (run) => {
  const child = spawnSync(process.execPath, [RUNNER, run.config, run.profile, run.tags, ...run.paths], { cwd: run.cwd, stdio: 'inherit' })
  return child.status ?? 1
}
