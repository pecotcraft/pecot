// 形態素と文節。形態素解析は kuromojin（kuromoji.js と IPADIC。textlint の日本語の規則が共通に使う）に任せる。
import { tokenize } from 'kuromojin'
import type { KuromojiToken } from 'kuromojin'

export interface Token {
  readonly surface: string
  readonly basicForm: string
  readonly pos: string
  readonly posDetail: string
  // 文の中での位置（0 始まり）
  readonly index: number
}

export interface Bunsetsu {
  readonly tokens: readonly Token[]
  // 内容語（自立語）。文節の最初の語と、接頭詞に続く語
  readonly content: readonly Token[]
  // 機能語（助詞・助動詞と、接尾・非自立の語）
  readonly functional: readonly Token[]
  readonly text: string
}

function toToken(token: Readonly<KuromojiToken>): Token {
  return {
    surface: token.surface_form,
    basicForm: token.basic_form === '*' ? token.surface_form : token.basic_form,
    pos: token.pos,
    posDetail: token.pos_detail_1,
    index: token.word_position - 1,
  }
}

export async function tokensOf(text: string): Promise<Token[]> {
  const tokens = await tokenize(text)
  return tokens.map(token => toToken(token))
}

const FUNCTION_POS = new Set(['助詞', '助動詞'])
const ATTACHED_DETAIL = new Set(['接尾', '非自立'])

function isFunctional(token: Readonly<Token>): boolean {
  return FUNCTION_POS.has(token.pos) || ATTACHED_DETAIL.has(token.posDetail)
}

// 文節に分ける。内容語の前で切り、機能語と記号は前の文節に付ける。接頭詞の次の語では切らない。
export function bunsetsuOf(tokens: readonly Token[]): Bunsetsu[] {
  const groups: Token[][] = []
  let previous: Token | undefined
  for (const token of tokens) {
    const current = groups.at(-1)
    const isAttached = current !== undefined && (isFunctional(token) || token.pos === '記号' || previous?.pos === '接頭詞')
    if (isAttached) current.push(token)
    else groups.push([token])
    previous = token
  }
  return groups.map(group => ({
    tokens: group,
    content: group.filter(token => !isFunctional(token) && token.pos !== '記号'),
    functional: group.filter(token => isFunctional(token)),
    text: group.map(token => token.surface).join(''),
  }))
}
