/**
nx の test-eval から呼ぶ。再実行の選択で選んだ eval のケース（--release なら全件）を claude plugin eval で実行して記録し、終了コードを返す
*/
export function testEval(arguments_: readonly string[], cwd: string): number {
  throw new Error(`test-eval はまだ実装していません: ${cwd} ${arguments_.join(' ')}`)
}
