/**
@module-tag component
*/
// 一時ディレクトリを作成する helper（tests/_helpers/temporary-directory.ts）の契約。

import { rmSync, statSync } from 'node:fs'
import path from 'node:path'

import { afterAll, afterEach, describe, expect, it } from 'vitest'

import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

/**
`describe` の本体はどのフックよりも先に実行されるので、ここでの呼び出しは、一時ディレクトリの作成前の呼び出しになる。
*/
function callBeforeCreation(directory: () => string): unknown {
  try {
    return directory()
  }
  catch (error) {
    return error
  }
}

describe.each<'all' | 'each'>(['all', 'each'])('useTemporaryDirectory（hook: %s）', (hook) => {
  const directory = useTemporaryDirectory('pecotv-temporary-directory-', { hook })
  const resultBeforeCreation = callBeforeCreation(directory)
  const remove = (): void => {
    rmSync(directory(), { recursive: true, force: true })
  }
  if (hook === 'all') afterAll(remove)
  else afterEach(remove)

  it('一時ディレクトリの作成前に呼び出すと、パスを返さずに Error を送出する', async () => {
    await explains('`useTemporaryDirectory` が返す関数のテストです。一時ディレクトリの作成前に呼び出すと、パスを返さず、未作成であることを示す `Error` を送出することを確認します。')
    const result = givenStepSync('一時ディレクトリの作成前に、返した関数を呼び出してある', () => resultBeforeCreation)
    const text = whenStepSync('呼び出しの結果を文字列に変換する', () => String(result))
    thenStepSync('パスではなく、未作成であることを示す Error になっている', () => {
      expect(text).toMatch(/^Error: 一時ディレクトリ（.+）は未作成です/u)
    })
  })

  it('一時ディレクトリの作成後に呼び出すと、作成したディレクトリに引数を連結したパスを返す', async () => {
    await explains('`useTemporaryDirectory` が返す関数のテストです。一時ディレクトリの作成後の呼び出しが、作成したディレクトリのパスと、引数を連結したパスを返すことを確認します。')
    const root = givenStepSync('一時ディレクトリが作成されている', () => directory())
    const nested = whenStepSync('引数を 2 つ渡して呼び出す', () => directory('a', 'b.txt'))
    thenStepSync('作成したディレクトリの下のパスになる', () => {
      expect(path.basename(root)).toMatch(/^pecotv-temporary-directory-/u)
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- 作成した一時ディレクトリ
      expect(statSync(root).isDirectory()).toBe(true)
      expect(nested).toBe(path.join(root, 'a', 'b.txt'))
    })
  })
})
