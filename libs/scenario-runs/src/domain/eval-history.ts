import type { HistoryCard, HistoryTurn } from './eval-case.js'

// 本番のスレッドは、coordinator が送る /<プラグイン>:<スキル> の発言でスキルを読み込んで始まる
const SKILL_COMMAND = /^\/([\w-]+:[\w-]+)(?=\s|$)/

const SPEAKERS: ReadonlyMap<string, HistoryTurn['role']> = new Map([['利用者:', 'user'], ['Claude:', 'assistant']])

const CARD = /\n*^Claude が出した決定のカード:\n問い: (.+)\n選択肢: (.+)$/m
const CARD_OPTION = /([^、（）]+)（([^（）]+)）/g

function splitCard(body: string): { readonly text: string, readonly card?: HistoryCard } {
  const found = CARD.exec(body)
  if (found === null) return { text: body }
  const options = Array.from((found[2] ?? '').matchAll(CARD_OPTION), ([, label = '', consequence = '']) => ({ label, consequence }))
  if (options.length < 2) throw new Error(`決定のカードの選択肢は「<名前>（<説明>）」を「、」でつないで 2 つ以上書いてください: ${found[2] ?? ''}`)
  return { text: body.slice(0, found.index).trimEnd(), card: { question: found[1] ?? '', options } }
}

/**
「利用者:」「Claude:」の行で区切ったやりとりの文を、発言の並びにする。利用者の発言から始まり、交互に並ぶ
*/
export function parseHistory(text: string): HistoryTurn[] {
  const turns: { role: HistoryTurn['role'], lines: string[] }[] = []
  for (const line of text.split('\n')) {
    const role = SPEAKERS.get(line.trim())
    if (role !== undefined) {
      turns.push({ role, lines: [] })
      continue
    }
    const current = turns.at(-1)
    if (current === undefined) {
      if (line.trim() !== '') throw new Error(`やりとりは「利用者:」の行から書いてください: ${line}`)
      continue
    }
    current.lines.push(line)
  }
  if (turns.length === 0) throw new Error('やりとりに「利用者:」「Claude:」の行がありません')
  return turns.map(({ role, lines }, index) => {
    const expected = index % 2 === 0 ? 'user' : 'assistant'
    if (role !== expected) throw new Error(`やりとりは、利用者と Claude の発言を交互に並べてください（${String(index + 1)} 番目）`)
    const body = lines.join('\n').trim()
    if (body === '') throw new Error(`${String(index + 1)} 番目の発言が空です`)
    if (role === 'assistant') return { role, ...splitCard(body) }
    const command = SKILL_COMMAND.exec(body) ?? undefined
    return command === undefined
      ? { role, text: body }
      : { role, text: body, skill: { name: command[1] ?? '', args: body.slice(command[0].length).trim() } }
  })
}
