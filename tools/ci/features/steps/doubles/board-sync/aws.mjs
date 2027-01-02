/* eslint-disable security/detect-non-literal-fs-filename -- AWS_DOUBLE のディレクトリと、引数のファイルだけを読み書きする */
// aws のテストダブル。CloudFormation のスタックと Lambda 関数の状態を、AWS_DOUBLE のディレクトリの state.json に保存する。
// 更新を拒否したスタックは、更新前の状態のままにする
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { parse, stringify } from 'yaml'

const ACCOUNT = '111111111111'
// Lambda の API は、これを超える Timeout を拒否する（秒）
const MAX_TIMEOUT = 5400
const GLOBAL_OPTIONS = new Set(['region', 'output', 'profile'])
const root = process.env.AWS_DOUBLE ?? ''
const file = path.join(root, 'state.json')
const state = JSON.parse(readFileSync(file, 'utf8'))

function save() {
  writeFileSync(file, JSON.stringify(state))
}

function fail(message) {
  process.stderr.write(`aws: [ERROR]: ${message}\n`)
  return 255
}

function parseArguments(given) {
  const options = new Map()
  const positional = []
  let name = ''
  for (const argument of given) {
    if (argument.startsWith('--')) {
      name = argument.slice(2)
      options.set(name, [])
      continue
    }
    if (name === '') positional.push(argument)
    else options.get(name).push(argument)
    // 操作の名前の前に指定するオプションは、値を 1 つだけ取る
    if (GLOBAL_OPTIONS.has(name)) name = ''
  }
  return { positional, options }
}

function one(options, name) {
  const [value] = options.get(name) ?? []
  if (value === undefined) throw new Error(`--${name} が無い`)
  return value
}

// テンプレートからの相対パスのファイルを S3 に保存し、保存先に置き換えたテンプレートを出力する
function packageTemplate(options) {
  const source = one(options, 'template-file')
  const template = parse(readFileSync(source, 'utf8'))
  const { Properties: properties } = template.Resources.Function
  if (typeof properties.Code === 'string') {
    const artifact = path.resolve(path.dirname(source), properties.Code)
    if (!existsSync(artifact)) return fail(`Unable to upload artifact ${properties.Code}`)
    const key = createHash('md5').update(readFileSync(artifact)).digest('hex')
    mkdirSync(path.join(root, 'objects'), { recursive: true })
    copyFileSync(artifact, path.join(root, 'objects', key))
    properties.Code = { S3Bucket: one(options, 's3-bucket'), S3Key: key }
  }
  writeFileSync(one(options, 'output-template-file'), stringify(template))
  return 0
}

// 指定しないパラメータには、スタックの前の値を使用する
function parametersOf(template, options) {
  const given = new Map((options.get('parameter-overrides') ?? []).map(pair => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]))
  const previous = new Map(Object.entries(state.parameters))
  return Object.fromEntries(Object.entries(template.Parameters).map(([name, { Default: fallback }]) => {
    const value = given.get(name) ?? previous.get(name) ?? fallback
    if (value === undefined) throw new Error(`Parameters: [${name}] must have values`)
    return [name, value]
  }))
}

function deploy(options) {
  if (!one(options, 'role-arn').startsWith(`arn:aws:iam::${ACCOUNT}:role/`)) return fail('Role is invalid')
  const template = parse(readFileSync(one(options, 'template-file'), 'utf8'))
  const parameters = parametersOf(template, options)
  const { Code: code, Timeout: timeout, Environment: environment } = template.Resources.Function.Properties
  if (state.isRejecting || timeout > MAX_TIMEOUT) {
    state.status = 'UPDATE_ROLLBACK_COMPLETE'
    save()
    return fail('Failed to create/update the stack.')
  }
  const resolved = new Map(Object.entries(parameters))
  const variables = Object.fromEntries(Object.entries(environment.Variables).map(([name, value]) => [name, typeof value === 'string' ? value : resolved.get(value.Ref) ?? value.Ref]))
  Object.assign(state, { status: 'UPDATE_COMPLETE', parameters, function: { key: code.S3Key, timeout, variables } })
  save()
  return 0
}

function functionConfig() {
  const { key, timeout, variables } = state.function
  const package_ = readFileSync(path.join(root, 'objects', key))
  return { Timeout: timeout, Environment: { Variables: variables }, CodeSha256: createHash('sha256').update(package_).digest('base64') }
}

const handlers = {
  'sts get-caller-identity': () => ({ Account: ACCOUNT }),
  'cloudformation package': options => packageTemplate(options),
  'cloudformation deploy': options => deploy(options),
  'cloudformation describe-stacks': () => ({ Stacks: [{ StackStatus: state.status }] }),
  'cloudformation describe-stack-events': () => ({ StackEvents: [] }),
  'lambda get-function-configuration': () => functionConfig(),
}

const { positional, options } = parseArguments(process.argv.slice(2))
const handler = new Map(Object.entries(handlers)).get(positional.join(' '))
if (handler === undefined) throw new Error(`テストダブルの無い操作です: ${positional.join(' ')}`)
const result = handler(options)
if (typeof result === 'number') process.exitCode = result
else process.stdout.write(`${JSON.stringify(result)}\n`)
