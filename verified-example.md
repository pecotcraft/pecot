## Verified

### Rule 1. greet の挨拶をピリオドで終える

#### Scenario: 名前を渡すと、Hello, Alice. と表示する（コンポーネントテスト）

- テスト — `src/greet.test.js` の「名前を渡すと、Hello, Alice. と表示する」
- 失敗の記録 — 実装の前に 1 件失敗

  ```console
  $ node --test src/greet.test.js
  ✖ 名前を渡すと、Hello, Alice. と表示する (1.250822ms)
  ✔ 名前を省くと、今までどおりエラーで止まる (0.412311ms)
  ℹ tests 2
  ℹ pass 1
  ℹ fail 1

  ✖ failing tests:

  test at src/greet.test.js:6:1
  ✖ 名前を渡すと、Hello, Alice. と表示する (1.250822ms)
    AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    + actual - expected

    + 'Hello, Alice!'
    - 'Hello, Alice.'
  ```

- パスの記録 — 実装の後に 1 件パス

  ```console
  $ node --test src/greet.test.js
  ✔ 名前を渡すと、Hello, Alice. と表示する (0.583025ms)
  ✔ 名前を省くと、今までどおりエラーで止まる (0.398102ms)
  ℹ tests 2
  ℹ pass 2
  ℹ fail 0
  ```

#### Scenario: 名前を省くと、今までどおりエラーで止まる（コンポーネントテスト）

- テスト — `src/greet.test.js` の「名前を省くと、今までどおりエラーで止まる」
- 失敗の記録 — 実装の前に 1 件パス（今の振る舞いを保つシナリオのため、失敗の代わりにパスを確かめた）

  ```console
  $ node --test src/greet.test.js
  ✔ 名前を省くと、今までどおりエラーで止まる (0.412311ms)
  ```

- パスの記録 — 実装の後に 1 件パス

  ```console
  $ node --test src/greet.test.js
  ✔ 名前を省くと、今までどおりエラーで止まる (0.398102ms)
  ```

