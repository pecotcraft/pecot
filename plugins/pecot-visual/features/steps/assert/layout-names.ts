// シナリオに記載するレイアウトの呼び名と、テーマのレイアウトの名前
const LAYOUTS: ReadonlyMap<string, string> = new Map([['表紙', 'cover'], ['章の見出し', 'section'], ['結び', 'end']])

/**
「・」で区切った呼び名を、テーマのレイアウトの名前に置き換える
*/
export function layoutsNamed(names: string): readonly string[] {
  return names.split('・').map((name) => {
    const layout = LAYOUTS.get(name)
    if (layout === undefined) throw new Error(`step 定義に、このレイアウトの呼び名がありません: ${name}`)
    return layout
  })
}
