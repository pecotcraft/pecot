// installRetryingGh が配置した gh から起動される。最初の引数は、gh を配置したディレクトリ
import process from 'node:process'

import '../src/cucumber/tsx-register.mjs'

const { environmentWithout, runRetryingGh } = await import('../src/infra/gh-retry.ts')
const [directory = '', ...arguments_] = process.argv.slice(2)
const { status, stdout, stderr } = runRetryingGh(arguments_, { environment: () => environmentWithout(directory, process.env) })
process.stdout.write(stdout)
process.stderr.write(stderr)
process.exitCode = status
