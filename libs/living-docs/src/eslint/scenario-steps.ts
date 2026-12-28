// it・test の本体が、Given・When・Then の step をこの順に 1 つ以上ずつ持つかを確かめる eslint の規則。
// eslint.config.js が Node の型の除去で直に読むので、相対の値の import を持たない。
import { readFileSync } from 'node:fs'
import type { Rule, Scope } from 'eslint'

type Node = Parameters<Rule.RuleContext['sourceCode']['getScope']>[0]
type Expression = Extract<Rule.Node, { type: 'MemberExpression' }>['object']
type FunctionNode = Extract<Node, { type: 'ArrowFunctionExpression' | 'FunctionDeclaration' | 'FunctionExpression' }>
type Kind = 'Given' | 'When' | 'Then'

interface Found {
  readonly kinds: Kind[]
  readonly unreadable: string[]
}

type Resolved = { readonly type: 'function', readonly node: FunctionNode } | { readonly type: 'unreadable' } | { readonly type: 'unknown' }

const CONVENTION = 'see "Given・When・Then" in .claude/rules/test-steps.md'
const ROOT_NAMES: ReadonlySet<string> = new Set(['it', 'test'])
// テストを作らない呼び出し。todo は本体を持たず、ほかはフックと test の拡張。
const SKIPPED_METHODS: ReadonlySet<string> = new Set(['todo', 'extend', 'scoped', 'override', 'beforeEach', 'afterEach', 'beforeAll', 'afterAll'])
const KINDS: readonly Kind[] = ['Given', 'When', 'Then']
const HELPERS: ReadonlyMap<string, Kind> = new Map([
  ['givenStep', 'Given'],
  ['givenStepSync', 'Given'],
  ['whenStep', 'When'],
  ['whenStepSync', 'When'],
  ['thenStep', 'Then'],
  ['thenStepSync', 'Then'],
])
// ほぼすべてのテストが import して呼ぶ補助。中に Given・When・Then の step を持たないので、読めない関数として挙げない。
const KNOWN_CALLS: ReadonlySet<string> = new Set(['explains', 'verifies', 'expect', 'step', 'stepSync', 'stepInTest', 'stepSyncInTest'])

function readVersion(): string {
  const url = new URL('../../package.json', import.meta.url)
  const data: unknown = JSON.parse(readFileSync(url, 'utf8'))
  const version = typeof data === 'object' && data !== null && 'version' in data ? data.version : undefined
  if (typeof version !== 'string') throw new TypeError(`package.json に文字列の version が無い: ${url.pathname}`)
  return version
}

// callee をたどる 1 歩。たどれない node は undefined。
function inner(node: Expression): Expression | undefined {
  if (node.type === 'MemberExpression') return node.object
  if (node.type === 'CallExpression') return node.callee
  if (node.type === 'TaggedTemplateExpression') return node.tag
  return undefined
}

// callee の根の名前と、途中に出てくるプロパティの名前。
function chainOf(start: Expression): { root: string | undefined, methods: string[] } {
  const methods: string[] = []
  let current = start
  for (;;) {
    if (current.type === 'Identifier') return { root: current.name, methods }
    if (current.type === 'MemberExpression' && current.property.type === 'Identifier' && !current.computed) methods.push(current.property.name)
    const next = inner(current)
    if (next === undefined) return { root: undefined, methods }
    current = next
  }
}

function isFunction(node: Node): node is FunctionNode {
  return node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression' || node.type === 'FunctionDeclaration'
}

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
}

function fromDefinition(definition: Scope.Definition | undefined): Resolved {
  // 設定の globals で足した変数は、定義を持たない。
  if (definition === undefined) return { type: 'unknown' }
  if (definition.type === 'FunctionName') return { type: 'function', node: definition.node }
  if (definition.type === 'Variable' && definition.node.init && isFunction(definition.node.init)) return { type: 'function', node: definition.node.init }
  return { type: 'unreadable' }
}

// 'A'、'A and B'、'A, B and C' の形に並べる。
function joinWords(words: readonly string[]): string {
  const last = words.at(-1) ?? ''
  return words.length < 2 ? last : `${words.slice(0, -1).join(', ')} and ${last}`
}

function missingData(missing: readonly Kind[], unreadable: readonly string[]): Record<string, string> {
  const names = joinWords([...new Set(unreadable)].map(name => `'${name}'`))
  return {
    kinds: joinWords(missing),
    noun: missing.length === 1 ? 'step' : 'steps',
    unreadable: unreadable.length === 0 ? '' : `; cannot read ${new Set(unreadable).size === 1 ? 'function' : 'functions'} ${names} in this file`,
  }
}

export const scenarioStepsRule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      missing: `missing {{kinds}} {{noun}}{{unreadable}} (${CONVENTION})`,
      order: `steps out of order: {{actual}}; expected Given, When, Then (${CONVENTION})`,
    },
  },
  create(context) {
    const visitorKeys = context.sourceCode.visitorKeys
    const read = new Map<FunctionNode, Found>()
    const reading = new Set<FunctionNode>()

    function resolve(identifier: Extract<Node, { type: 'Identifier' }>): Resolved {
      let scope: Scope.Scope | null = context.sourceCode.getScope(identifier)
      while (scope !== null) {
        const variable = scope.set.get(identifier.name)
        if (variable !== undefined) return fromDefinition(variable.defs[0])
        scope = scope.upper
      }
      return { type: 'unknown' }
    }

    function childrenOf(node: Node): Node[] {
      const children: Node[] = []
      const keys = visitorKeys[node.type] ?? []
      for (const key of keys) {
        const value: unknown = Reflect.get(node, key)
        const items: unknown[] = Array.isArray(value) ? value : [value]
        children.push(...items.filter(item => isNode(item)))
      }
      return children
    }

    // 呼び出した関数の step は、呼び出しの位置にあるものとして数える。再帰で読みかけの関数は数えない。
    function readFunction(node: FunctionNode): Found {
      const done = read.get(node)
      if (done !== undefined) return done
      const found: Found = { kinds: [], unreadable: [] }
      if (reading.has(node)) return found
      reading.add(node)
      walk(node.body, found)
      reading.delete(node)
      read.set(node, found)
      return found
    }

    function addCalled(identifier: Extract<Node, { type: 'Identifier' }>, found: Found): void {
      if (KNOWN_CALLS.has(identifier.name)) return
      const resolved = resolve(identifier)
      if (resolved.type === 'function') {
        const called = readFunction(resolved.node)
        found.kinds.push(...called.kinds)
        found.unreadable.push(...called.unreadable)
      }
      else if (resolved.type === 'unreadable') {
        found.unreadable.push(identifier.name)
      }
    }

    function walkCall(node: Extract<Node, { type: 'CallExpression' }>, found: Found): void {
      const kind = node.callee.type === 'Identifier' ? HELPERS.get(node.callee.name) : undefined
      // 補助に渡した本体の中の step は入れ子なので数えない。
      if (kind !== undefined) {
        found.kinds.push(kind)
        return
      }
      walk(node.callee, found)
      for (const argument of node.arguments) walk(isFunction(argument) ? argument.body : argument, found)
      if (node.callee.type === 'Identifier') addCalled(node.callee, found)
    }

    // 記述の順にたどる。呼び出しの引数でない関数は、呼び出したときに読む。
    function walk(node: Node, found: Found): void {
      if (isFunction(node)) return
      if (node.type === 'CallExpression') {
        walkCall(node, found)
        return
      }
      for (const child of childrenOf(node)) walk(child, found)
    }

    function report(node: Rule.Node, found: Found): void {
      const missing = KINDS.filter(kind => !found.kinds.includes(kind))
      if (missing.length > 0) {
        context.report({ node, messageId: 'missing', data: missingData(missing, found.unreadable) })
        return
      }
      const collapsed = found.kinds.filter((kind, index) => kind !== found.kinds[index - 1])
      if (collapsed.join(', ') !== KINDS.join(', ')) context.report({ node, messageId: 'order', data: { actual: collapsed.join(', ') } })
    }

    return {
      CallExpression(node) {
        // `it.each(rows)(題, 本体)` の内側の `it.each(rows)` は、テストを作る呼び出しでない。
        if (node.parent.type === 'CallExpression' && node.parent.callee === node) return
        const { root, methods } = chainOf(node.callee)
        if (root === undefined || !ROOT_NAMES.has(root) || methods.some(method => SKIPPED_METHODS.has(method))) return
        const found: Found = { kinds: [], unreadable: [] }
        // 本体は引数の中の最後の関数式。無ければ、題の後の最後の識別子（`it(題, run)`）を本体として読む。
        const body = node.arguments.findLast(argument => isFunction(argument))
        if (body === undefined) {
          const named = node.arguments.slice(1).findLast(argument => argument.type === 'Identifier')
          if (named === undefined) return
          addCalled(named, found)
        }
        else {
          walk(body.body, found)
        }
        report(node, found)
      },
    }
  },
}

export const scenarioStepsPlugin = {
  meta: { name: 'test-scenario', version: readVersion(), namespace: 'test-scenario' },
  rules: { steps: scenarioStepsRule },
}

export interface ScenarioStepsConfig {
  files: string[]
  plugins: { 'test-scenario': typeof scenarioStepsPlugin }
  rules: { 'test-scenario/steps': 'error' }
}

// テストのファイルに当てる flat config のブロックを返す。files は、各 project の vitest の規則と同じ範囲を渡す。
export function scenarioStepsConfig(files: readonly string[]): ScenarioStepsConfig {
  return {
    files: [...files],
    plugins: { 'test-scenario': scenarioStepsPlugin },
    rules: { 'test-scenario/steps': 'error' },
  }
}
