// step 定義のファイルが共有する World。World は 1 回だけ登録する
import type { SpawnSyncReturns } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, World, setDefaultTimeout, setWorldConstructor } from '@cucumber/cucumber'

export interface Report { readonly ruleId: string, readonly message: string, readonly line: number, readonly column: number }

// 一覧の作成に使用する文書の定義（heading-terms-sources.json の sources の 1 件）
export type Source = Readonly<Record<string, unknown>>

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
  run: SpawnSyncReturns<string> | undefined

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

  cleanup(): void {
    if (this.temporary !== '') rmSync(this.temporary, { recursive: true, force: true })
  }
}

setWorldConstructor(JaWritingWorld)
// git の取得と textlint の実行は、Cucumber.js の既定の 5 秒を超えることがある
setDefaultTimeout(60 * 1000)

After(function (this: JaWritingWorld) {
  this.cleanup()
})
