// step 定義のファイルが共有する World。World は 1 回だけ登録する
import type { SpawnSyncReturns } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, Before, World, setDefaultTimeout, setWorldConstructor } from '@cucumber/cucumber'

import { installFakeResponses, unexpectedFakeCalls } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.ts'

export interface Report { readonly ruleId: string, readonly message: string, readonly line: number, readonly column: number }

// 一覧の作成に使用する文書の定義（heading-terms-sources.json の sources の 1 件）
export type Source = Readonly<Record<string, unknown>>

// 一覧の作成で起動する外部のシステム
const EXTERNAL = ['git', 'curl', 'pdftotext']

export class JaWritingWorld extends World {
  private temporary = ''
  document = ''
  reports: readonly Report[] = []
  // false にすると、textlint の実行の前に一覧を導入しない
  installTerms = true
  sources: Source[] = []
  repository = ''
  commit = ''
  file = ''
  // ガイドの行
  readonly guideLines: string[] = []
  run: SpawnSyncReturns<string> | undefined
  // システムテストで、外部のシステムのテストダブルを配置するディレクトリ。空なら実物を使用する
  fakeBin = ''

  // Scenario ごとの一時ディレクトリ。初回の参照で作成する
  get directory(): string {
    if (this.temporary === '') this.temporary = mkdtempSync(path.join(tmpdir(), 'pecot-ja-writing-feature-'))
    return this.temporary
  }

  get cache(): string {
    return path.join(this.directory, 'cache')
  }

  // 一覧の導入先
  get terms(): string {
    return path.join(this.cache, 'pecot', 'ja-writing', 'heading-terms')
  }

  // コマンドに渡す環境変数。資源の導入先は一時ディレクトリにする
  get environment(): NodeJS.ProcessEnv {
    const searchPath = [this.fakeBin, process.env['PATH'] ?? ''].filter(directory => directory !== '').join(path.delimiter)
    return { ...process.env, PATH: searchPath, XDG_CACHE_HOME: this.cache }
  }

  cleanup(): void {
    if (this.temporary !== '') rmSync(this.temporary, { recursive: true, force: true })
  }
}

setWorldConstructor(JaWritingWorld)
// git の取得と textlint の実行は、Cucumber.js の既定の 5 秒を超えることがある
setDefaultTimeout(60 * 1000)

// 応答は Given が決める。決めていない呼び出しは失敗する
Before({ tags: '@system' }, function (this: JaWritingWorld) {
  this.fakeBin = mkdtempSync(path.join(tmpdir(), 'pecot-ja-writing-bin-'))
  for (const name of EXTERNAL) installFakeResponses(this.fakeBin, name, [])
})

After(function (this: JaWritingWorld) {
  this.cleanup()
  if (this.fakeBin === '') return
  const unexpected = EXTERNAL.flatMap(name => unexpectedFakeCalls(this.fakeBin, name).map(call => `${name} ${call}`))
  rmSync(this.fakeBin, { recursive: true, force: true })
  if (unexpected.length > 0) throw new Error(`外部のシステムの呼び出しが想定と違います: ${unexpected.join(', ')}`)
})
