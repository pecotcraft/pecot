/* eslint-disable security/detect-non-literal-fs-filename -- パスは呼び出し側が作った実行のディレクトリの中 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

/**
eval の子の PATH の先頭に置く、mock の gh のディレクトリ
*/
export const GH_MOCK_BIN = path.resolve(import.meta.dirname, '../../bin/gh-mock')

/**
mock の github のディレクトリの、gh api の REST のパスの fixture。order を渡すと、同じパスの order 回目の応答の fixture
*/
export function ghMockFixture(githubMocks: string, restPath: string, order?: number): string {
  return path.join(githubMocks, 'fixtures', 'gh-api', `${restPath}${order === undefined ? '' : `.${String(order)}`}.json`)
}

const SERVER_START_MILLISECONDS = 10_000
const POLL_MILLISECONDS = 50

export interface GithubMockServer {
  /**
  子の PECOT_GITHUB_API_URL に渡す URL
  */
  readonly url: string
  readonly stop: () => void
}

/**
mock の github の fixture を REST で返すサーバを、別のプロセスで起動する。claude plugin eval を同期で待つ間も応答できるよう、プロセスを分ける
*/
export function startGithubMockServer(githubMocks: string, directory: string): GithubMockServer {
  const urlFile = path.join(directory, 'github-mock-url')
  const child = spawn(process.execPath, [path.join(GH_MOCK_BIN, 'server.mjs'), githubMocks, urlFile], { stdio: 'ignore' })
  const deadline = Date.now() + SERVER_START_MILLISECONDS
  const pause = new Int32Array(new SharedArrayBuffer(4))
  while (!existsSync(urlFile) || readFileSync(urlFile, 'utf8') === '') {
    if (Date.now() > deadline) {
      child.kill()
      throw new Error('mock の github のサーバを起動できません')
    }
    Atomics.wait(pause, 0, 0, POLL_MILLISECONDS)
  }
  return {
    url: readFileSync(urlFile, 'utf8'),
    stop: () => {
      child.kill()
    },
  }
}
