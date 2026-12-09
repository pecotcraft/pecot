import path from 'node:path'

const shared = path.resolve(import.meta.dirname, '../../src/cucumber')

export default {
  import: [
    path.join(shared, 'tsx-register.mjs'),
    path.join(import.meta.dirname, 'steps/**/*.ts'),
  ],
  paths: [path.join(import.meta.dirname, '**/*.feature')],
  tags: 'not @e2e',
  format: ['progress'],
}
