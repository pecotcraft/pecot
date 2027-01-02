/**
@module-tag component-integration
*/
// Chromium の置き場の判定と、取得のコマンドの実行のコンポーネント統合テスト。代わりの CLI を起動し、ダウンロードはしない。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリ配下のみ */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  browsersRoot,
  installChromium,
} from '../chromium.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

const temporaryDirectories: string[] = []

function createTemporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'pecotv-chromium-unit-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  vi.unstubAllEnvs()
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('browsersRoot', () => {
  it('PLAYWRIGHT_BROWSERS_PATH が設定されている場合は、その値を返す', async () => {
    await explains('ブラウザの置き場を求める `browsersRoot` のテストです。環境変数 `PLAYWRIGHT_BROWSERS_PATH` に `/elsewhere/ms-playwright` を設定した場合に、その値が返ることを確認します。')
    givenStepSync('PLAYWRIGHT_BROWSERS_PATH を設定する', () => {
      vi.stubEnv('PLAYWRIGHT_BROWSERS_PATH', '/elsewhere/ms-playwright')
    })

    const root = whenStepSync('環境変数で指定された置き場を求める', () => browsersRoot())

    thenStepSync('指定した値がそのまま返る', () => {
      expect(root).toBe('/elsewhere/ms-playwright')
    })
  })

  it('PLAYWRIGHT_BROWSERS_PATH が未設定の場合は、HOME 配下の .cache/ms-playwright を返す', async () => {
    await explains('ブラウザの置き場を求める `browsersRoot` のテストです。`HOME` が `/home/someone` の場合に、`/home/someone/.cache/ms-playwright` が返ることを確認します。')
    givenStepSync('PLAYWRIGHT_BROWSERS_PATH を空にし、HOME を設定する', () => {
      vi.stubEnv('PLAYWRIGHT_BROWSERS_PATH', '')
      vi.stubEnv('HOME', '/home/someone')
    })

    const root = whenStepSync('HOME 配下の既定の置き場を求める', () => browsersRoot())

    thenStepSync('キャッシュのルートが HOME 配下の .cache/ms-playwright になっている', () => {
      expect(root).toBe('/home/someone/.cache/ms-playwright')
    })
  })

  it('PLAYWRIGHT_BROWSERS_PATH が 0 の場合は、場所を特定できないため undefined を返す', async () => {
    await explains('ブラウザの置き場を求める `browsersRoot` のテストです。`PLAYWRIGHT_BROWSERS_PATH` が `0` の場合は、`undefined` が返ることを確認します。')
    givenStepSync('PLAYWRIGHT_BROWSERS_PATH が 0 に設定されている', () => {
      vi.stubEnv('PLAYWRIGHT_BROWSERS_PATH', '0')
    })

    const root = whenStepSync('0 指定のときの置き場を求める', () => browsersRoot())

    thenStepSync('undefined になる', () => {
      expect(root).toBeUndefined()
    })
  })

  it('PLAYWRIGHT_BROWSERS_PATH と HOME のどちらも未設定の場合は、undefined を返す', async () => {
    await explains('ブラウザの置き場を求める `browsersRoot` のテストです。`PLAYWRIGHT_BROWSERS_PATH` と `HOME` がどちらも空の場合に、`undefined` が返ることを確認します。')
    givenStepSync('PLAYWRIGHT_BROWSERS_PATH と HOME が空に設定されている', () => {
      vi.stubEnv('PLAYWRIGHT_BROWSERS_PATH', '')
      vi.stubEnv('HOME', '')
    })

    const root = whenStepSync('環境変数が無いときの置き場を求める', () => browsersRoot())

    thenStepSync('置き場が決まらず undefined になる', () => {
      expect(root).toBeUndefined()
    })
  })
})

/**
playwright CLI の代わりに起動する最小スクリプトを置く。
*/
function writeFakeCli(body: string): string {
  const directory = createTemporaryDirectory()
  const cliPath = path.join(directory, 'fake-cli.cjs')
  writeFileSync(cliPath, body)
  return cliPath
}

describe('installChromium', () => {
  it('取得のコマンドを起動し、標準出力と終了コードをそのまま返す', async () => {
    await explains('Chromium を取得する `installChromium` のテストです。代わりの CLI を渡した場合に、終了コードが 0 で、標準出力が引数の `install chromium --only-shell` になることを確認します。')
    const cliPath = givenStepSync('引数を出力する代わりの CLI がある', () => {
      return writeFakeCli('process.stdout.write(process.argv.slice(2).join(" "))\n')
    })

    const result = await whenStep('代わりの CLI に install chromium を渡して取得する', async () => await installChromium(undefined, () => cliPath))

    thenStepSync('終了コードが 0 で、標準出力に install chromium --only-shell が出ている', () => {
      expect(result.exitCode).toBe(0)
      // ウィンドウを表示する Chromium は使わないので、headless shell だけを取得する。
      expect(result.stdout).toBe('install chromium --only-shell')
    })
  })

  it('取得のコマンドが失敗した場合は、終了コードと標準エラー出力をそのまま返す', async () => {
    await explains('Chromium を取得する `installChromium` のテストです。代わりの CLI が終了コード 1 で終わる場合に、その終了コードと標準エラー出力が返ることを確認します。')
    const cliPath = givenStepSync('失敗する代わりの CLI がある', () => {
      return writeFakeCli('process.stderr.write("download failed\\n"); process.exit(1)\n')
    })

    const result = await whenStep('失敗する代わりの CLI で取得する', async () => await installChromium(undefined, () => cliPath))

    thenStepSync('終了コードが 1 で、標準エラーに download failed が出ている', () => {
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain('download failed')
    })
  })

  it('NODE_EXTRA_CA_CERTS が未設定の場合は、未設定のまま取得のプロセスへ渡す', async () => {
    // pecot は証明書を足さない。空文字とも区別して、子が受け取った値そのものを見る。
    await explains('Chromium を取得する `installChromium` のテストです。`NODE_EXTRA_CA_CERTS` が未設定の場合に、起動したプロセスでも未設定のまま（`<unset>`）になることを確認します。')
    const cliPath = givenStepSync('NODE_EXTRA_CA_CERTS を未設定にし、その値を出力する代わりの CLI がある', () => {
      vi.stubEnv('NODE_EXTRA_CA_CERTS', undefined)
      return writeFakeCli('process.stdout.write(process.env.NODE_EXTRA_CA_CERTS ?? "<unset>")\n')
    })

    const result = await whenStep('未設定のまま子プロセスを起動して取得する', async () => await installChromium(undefined, () => cliPath))

    thenStepSync('<unset> が出力される', () => {
      expect(result.stdout).toBe('<unset>')
    })
  })

  it('NODE_EXTRA_CA_CERTS が設定されている場合は、その値のまま取得のプロセスへ渡す', async () => {
    // 利用者の値を pecot が書き換えないことを確かめる。
    await explains('Chromium を取得する `installChromium` のテストです。`NODE_EXTRA_CA_CERTS` に `/etc/ssl/corp.pem` を設定した場合に、起動したプロセスにも同じ値が渡ることを確認します。')
    const cliPath = givenStepSync('NODE_EXTRA_CA_CERTS を設定し、その値を出力する代わりの CLI がある', () => {
      vi.stubEnv('NODE_EXTRA_CA_CERTS', '/etc/ssl/corp.pem')
      return writeFakeCli('process.stdout.write(process.env.NODE_EXTRA_CA_CERTS ?? "<unset>")\n')
    })

    const result = await whenStep('設定した値を引き継ぐ子プロセスを起動して取得する', async () => await installChromium(undefined, () => cliPath))

    thenStepSync('設定した証明書のパスが出力される', () => {
      expect(result.stdout).toBe('/etc/ssl/corp.pem')
    })
  })

  it('signal が中断された場合は、子プロセスを終了させる', async () => {
    // 配線していないと、クライアントが諦めたあとも取得が続き、ロックを保持し続ける。
    await explains('Chromium を取得する `installChromium` のテストです。実行中の `signal` が中断された場合は、終了コードが `null` で、シグナルが `SIGTERM` の結果が返ることを確認します。')
    const cliPath = givenStepSync('60 秒止まる代わりの CLI がある', () => {
      return writeFakeCli('setTimeout(() => {}, 60_000)\n')
    })
    const result = await whenStep('50 ミリ秒で中断される signal を渡して Chromium を取得する', async () => await installChromium(AbortSignal.timeout(50), () => cliPath))

    thenStepSync('SIGTERM で終了した', () => {
      expect(result.exitCode).toBeNull()
      expect(result.signal).toBe('SIGTERM')
    })
  })

  it('中断済みの signal を渡した場合は、起動の直後に子プロセスを終了させる', async () => {
    // abort 済みの signal に後からリスナを足しても発火しない。
    // 現在値を先に見ていないと、クライアントが既に諦めた要求で 120MB の取得が最後まで続く。
    await explains('Chromium を取得する `installChromium` のテストです。すでに中断された `signal` を渡した場合に、終了コードが `null` で、シグナルが `SIGTERM` の結果が返ることを確認します。')
    const cliPath = givenStepSync('止まったままの代わりの CLI がある', () => {
      return writeFakeCli('setTimeout(() => {}, 60_000)\n')
    })

    const result = await whenStep('中断済みの signal を渡して Chromium を取得する', async () => await installChromium(AbortSignal.abort(), () => cliPath))

    thenStepSync('起動の直後に SIGTERM で終了した', () => {
      expect(result.exitCode).toBeNull()
      expect(result.signal).toBe('SIGTERM')
    })
  })
})
