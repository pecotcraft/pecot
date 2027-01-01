// テストが確かめる振る舞いの項目の ID を、vitest の annotation で残す。テストレポートには記録しない。

// vitest の TestContext のうち、verifies が使う annotate だけ。
export interface AnnotatingContext {
  readonly annotate: (message: string, type: string) => Promise<unknown>
}

export async function verifies(context: AnnotatingContext, id: string): Promise<void> {
  await context.annotate(id, 'verifies')
}
