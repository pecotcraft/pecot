// 処理が投げた例外のメッセージ。投げなければテストを落とす
export function thrownMessage(action: () => unknown): string {
  try {
    action()
  }
  catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  throw new Error('例外が投げられませんでした')
}
