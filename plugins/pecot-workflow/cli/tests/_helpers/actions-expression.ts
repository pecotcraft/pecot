// 雛形の ${{ }} の式を、GitHub Actions の式の決まりで評価する。雛形の権限の式が使う形（文字列・inputs・vars・fromJSON・contains・比較・否定・論理演算・括弧）だけを読む
// 決まりは https://docs.github.com/en/actions/reference/workflows-and-actions/expressions

export type ExpressionValue = string | number | boolean | undefined | readonly ExpressionValue[] | Readonly<{ [key: string]: ExpressionValue }>

export type ExpressionContext = Readonly<Record<string, Readonly<Record<string, string>>>>

type Token = Readonly<{ kind: 'string' | 'number' | 'name' | 'symbol', text: string }>

type Read = Readonly<{ token: Token, end: number }>

const SYMBOLS: readonly string[] = ['==', '!=', '&&', '||', '!', '(', ')', '.', ',']

// null は undefined として扱う
const LITERALS = new Map<string, ExpressionValue>([['true', true], ['false', false], ['null', undefined]])

// '' は、文字列の中の 1 つの ' を表す
function readString(text: string, start: number): Read {
  let value = ''
  let index = start + 1
  while (index < text.length) {
    const character = text.charAt(index)
    if (character === '\'' && text.charAt(index + 1) !== '\'') return { token: { kind: 'string', text: value }, end: index + 1 }
    value += character
    index += character === '\'' ? 2 : 1
  }
  throw new SyntaxError(`unterminated string: ${text}`)
}

function readWord(text: string, start: number): Read {
  const word = /^[\w-]+/u.exec(text.slice(start))?.[0]
  if (word === undefined) throw new SyntaxError(`cannot read the expression at ${String(start)}: ${text}`)
  return { token: { kind: /^-?\d/u.test(word) ? 'number' : 'name', text: word }, end: start + word.length }
}

function readToken(text: string, start: number): Read {
  const symbol = SYMBOLS.find(candidate => text.startsWith(candidate, start))
  if (symbol !== undefined) return { token: { kind: 'symbol', text: symbol }, end: start + symbol.length }
  return text.charAt(start) === '\'' ? readString(text, start) : readWord(text, start)
}

function tokenize(text: string): readonly Token[] {
  const tokens: Token[] = []
  let index = 0
  while (index < text.length) {
    if (text.charAt(index).trim() === '') {
      index += 1
      continue
    }
    const read = readToken(text, index)
    tokens.push(read.token)
    index = read.end
  }
  return tokens
}

function isTruthy(value: ExpressionValue): boolean {
  return value !== undefined && value !== false && value !== 0 && value !== ''
}

function isList(value: ExpressionValue): value is readonly ExpressionValue[] {
  return Array.isArray(value)
}

// == は、文字列なら大文字小文字を区別しない
function isEqual(left: ExpressionValue, right: ExpressionValue): boolean {
  return typeof left === 'string' && typeof right === 'string' ? left.toLowerCase() === right.toLowerCase() : left === right
}

function propertyOf(value: ExpressionValue, name: string): ExpressionValue {
  return value === undefined || typeof value !== 'object' || isList(value) ? undefined : new Map(Object.entries(value)).get(name)
}

function fromJson(text: ExpressionValue): ExpressionValue {
  if (typeof text !== 'string') throw new TypeError('fromJSON takes a string')
  // eslint-disable-next-line no-restricted-syntax -- 雛形の式の中の JSON。null は undefined として読む
  return JSON.parse(text, (_key, value: unknown) => value ?? undefined) as ExpressionValue
}

function doesContain(search: ExpressionValue, item: ExpressionValue): boolean {
  return isList(search) ? search.some(element => isEqual(element, item)) : typeof search === 'string' && typeof item === 'string' && search.toLowerCase().includes(item.toLowerCase())
}

function callFunction(name: string, values: readonly ExpressionValue[]): ExpressionValue {
  if (name === 'fromJSON') return fromJson(values[0])
  if (name === 'contains') return doesContain(values[0], values[1])
  throw new SyntaxError(`unknown function: ${name}`)
}

class Parser {
  private position = 0

  constructor(private readonly tokens: readonly Token[], private readonly context: ExpressionContext) {}

  private peek(text: string): boolean {
    const token = this.tokens[this.position]
    return token?.kind === 'symbol' && token.text === text
  }

  private skip(text: string): boolean {
    const isFound = this.peek(text)
    if (isFound) this.position += 1
    return isFound
  }

  private expect(text: string): void {
    if (!this.skip(text)) throw new SyntaxError(`expected ${text}`)
  }

  private finish(value: ExpressionValue): ExpressionValue {
    if (this.position < this.tokens.length) throw new SyntaxError(`unexpected token: ${this.tokens[this.position]?.text ?? ''}`)
    return value
  }

  private or(): ExpressionValue {
    let value = this.and()
    while (this.skip('||')) {
      const right = this.and()
      value = isTruthy(value) ? value : right
    }
    return value
  }

  private and(): ExpressionValue {
    let value = this.comparison()
    while (this.skip('&&')) {
      const right = this.comparison()
      value = isTruthy(value) ? right : value
    }
    return value
  }

  private comparison(): ExpressionValue {
    const left = this.unary()
    if (this.skip('==')) return isEqual(left, this.unary())
    if (this.skip('!=')) return !isEqual(left, this.unary())
    return left
  }

  private unary(): ExpressionValue {
    if (this.skip('!')) return !isTruthy(this.unary())
    let value = this.primary()
    while (this.skip('.')) value = propertyOf(value, this.name())
    return value
  }

  private name(): string {
    const token = this.tokens[this.position]
    if (token?.kind !== 'name') throw new SyntaxError('expected a property name')
    this.position += 1
    return token.text
  }

  private arguments(): readonly ExpressionValue[] {
    const values: ExpressionValue[] = []
    while (!this.skip(')')) {
      values.push(this.or())
      this.skip(',')
    }
    return values
  }

  private primary(): ExpressionValue {
    const next = this.tokens[this.position]
    if (next === undefined) throw new SyntaxError('unexpected end of the expression')
    this.position += 1
    if (next.kind === 'string') return next.text
    if (next.kind === 'number') return Number(next.text)
    if (next.kind === 'symbol') {
      if (next.text !== '(') throw new SyntaxError(`unexpected token: ${next.text}`)
      const value = this.or()
      this.expect(')')
      return value
    }
    if (LITERALS.has(next.text)) return LITERALS.get(next.text)
    return this.skip('(') ? callFunction(next.text, this.arguments()) : this.context[next.text]
  }

  parse(): ExpressionValue {
    return this.finish(this.or())
  }
}

/**
`${{ 式 }}` の値を返す。`${{ }}` で囲まれていなければ、そのまま文字列として返す
*/
export function evaluateExpression(text: string, context: ExpressionContext): ExpressionValue {
  const inner = /^\$\{\{(.*)\}\}$/su.exec(text.trim())?.[1]
  return inner === undefined ? text : new Parser(tokenize(inner), context).parse()
}
