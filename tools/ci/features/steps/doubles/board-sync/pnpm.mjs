/* eslint-disable security/detect-non-literal-fs-filename -- tools/ci の下だけを読み書きする */
// pnpm のテストダブル。インストールの操作では、package.json のバージョンの AWS SDK のテストダブルを配置する。
// コマンドの実行の操作では、このリポに導入したコマンドを実行する
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const SDK = {
  '@aws-sdk/client-sqs': `
    exports.SendMessageCommand = class { constructor(input) { this.input = input } }
    exports.ChangeMessageVisibilityCommand = class { constructor(input) { this.input = input } }
    exports.SQSClient = class { async send() { process.emit('sdk-used', version); return {} } }`,
  '@aws-sdk/client-ssm': `
    exports.GetParametersCommand = class { constructor(input) { this.input = input } }
    const { privateKey } = require('node:crypto').generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
    const valueOf = name => name.endsWith('/app-private-key') ? privateKey : 'secret'
    exports.SSMClient = class { async send({ input }) { return { Parameters: input.Names.map(Name => ({ Name, Value: valueOf(Name) })) } } }`,
}

const [command, ...rest] = process.argv.slice(2)
if (command === 'install') {
  const project = path.resolve('tools/ci')
  const { dependencies } = JSON.parse(readFileSync(path.join(project, 'package.json'), 'utf8'))
  for (const [name, source] of Object.entries(SDK)) {
    const version = new Map(Object.entries(dependencies)).get(name)
    const directory = path.join(project, 'node_modules', name)
    mkdirSync(directory, { recursive: true })
    writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name, version, main: 'index.js' }))
    writeFileSync(path.join(directory, 'index.js'), `const version = '${version}'${source}\n`)
  }
}
else if (command === 'exec') {
  const [program, ...arguments_] = rest
  process.exitCode = spawnSync(path.resolve(import.meta.dirname, '../../../../../../node_modules/.bin', program), arguments_, { stdio: 'inherit' }).status ?? 1
}
else {
  throw new Error(`テストダブルの無い操作です: ${command}`)
}
