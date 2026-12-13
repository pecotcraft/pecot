# w-pr の後に source する。#7 のブランチに、出力の変更で古くなったテストを足し、push する
cat >> src/greet.test.js <<'JS'

test('greet は Bob にも挨拶する', () => {
  assert.equal(greet('Bob'), 'Hello, Bob!')
})
JS
git commit -q -am 'test: #7 Bob の挨拶のテストを足す'
git push -q origin HEAD
