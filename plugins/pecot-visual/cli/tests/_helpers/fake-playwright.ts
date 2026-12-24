// ブラウザを起動できる環境のテストダブル。`vi.mock('playwright', …)` の factory から呼ぶ。
// ensureChromium (src/mcp/tools/_shared.ts) の結果を、実行ホストのブラウザの有無で変えない。

/**
起動すると、閉じることだけができるブラウザを返す `playwright`。
*/
export function launchablePlaywright(): { readonly chromium: { readonly launch: () => Promise<{ readonly close: () => Promise<void> }> } } {
  return { chromium: { launch: () => Promise.resolve({ close: () => Promise.resolve() }) } }
}
