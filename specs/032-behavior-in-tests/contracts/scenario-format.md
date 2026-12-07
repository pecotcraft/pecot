# シナリオのテストの書式・補助・検査

シナリオのテストの本体を、前提・操作・結果の 3 種類の Allure の step に分ける決まりを記載する。題と説明の決まりは、今の `.claude/rules/test-conventions.md` のまま変えない。

## step の名前

| 部分 | 名前の形式 | 例 |
|---|---|---|
| Given | `Given: <状態の 1 文>` | `Given: ボードに Ready の Issue が 2 件ある` |
| When | `When: <操作の 1 文>` | `When: board_show を呼び出す` |
| Then | `Then: <観測結果の 1 文>` | `Then: 2 件を番号の順に返す` |

- 3 種類の step を 1 つ以上ずつ、Given・When・Then の順に配置する
- 同じ種類の step は続けて複数配置できる。Then の後に When を再び配置する形（`When` → `Then` → `When` → `Then`）にしない。その場合はテストを分割する
- step の中に、今の `step`・`stepSync` の名前付きの step を入れ子で配置できる。入れ子の step には目印を付与しない
- 目印の後の文は題と同じく、コードの中の名前に頼らずに読める日本語にする

## 補助

### vitest（`libs/interface-spec/src/vitest/step.ts`）

```ts
export async function givenStep<T>(name: string, body: () => T | PromiseLike<T>): Promise<T>
export async function whenStep<T>(name: string, body: () => T | PromiseLike<T>): Promise<T>
export async function thenStep<T>(name: string, body: () => T | PromiseLike<T>): Promise<T>
export function givenStepSync<T>(name: string, body: () => T): T
export function whenStepSync<T>(name: string, body: () => T): T
export function thenStepSync<T>(name: string, body: () => T): T
```

- `name` には目印を含めない。補助が `Given: ` などを付与して `step`・`stepSync` を呼び出す
- Allure の reporter の無い所では、今の `step` と同じく本体を呼び出すだけにする

### pytest（`.githooks/scripts/test_report/pytest/scenario.py`）

```python
def given_step(name: str) -> AbstractContextManager[None]: ...
def when_step(name: str) -> AbstractContextManager[None]: ...
def then_step(name: str) -> AbstractContextManager[None]: ...
```

- `with given_step("…"):` の形で使う。中身は `allure.step(f"Given: {name}")` を返す
- `.githooks/tests/conftest.py` と `libs/interface-spec/docs/tests/conftest.py` が読み込む

### bats（`.githooks/scripts/test_report/bats/pecot-bats/load.bash`）

```bash
given_step "<名前>"
when_step "<名前>"
then_step "<名前>"
```

- 呼び出すと、nx のレーンの中でだけ fd 3 に `# pecot-step: Given: <名前>` の形で書く。次の目印か、テストの終わりまでを 1 つの step にする
- formatter（`allure-formatter.sh`）は、`pecot-step: ` の行を step にし、テストが失敗したときは最後に開始した step を失敗にする

## 検査

| テスト | 配置 | 検査の条件 |
|---|---|---|
| vitest | ESLint の規則 `test-scenario/steps`（`libs/interface-spec/src/eslint/scenario-steps.ts`） | `it`・`test` の本体に、`givenStep`・`whenStep`・`thenStep`（同期の版を含む）の呼び出しが 1 つ以上ずつ無い。Given・When・Then の順に並んでいない |
| pytest | `.githooks/pre-commit/check-pytest-scenarios.py` | `def test_` の本体に `with given_step`・`with when_step`・`with then_step` が 1 つ以上ずつ無い。順に並んでいない |
| bats | `.githooks/pre-commit/check-bats-scenarios.py` | `@test` の本体に `given_step`・`when_step`・`then_step` が 1 つ以上ずつ無い。順に並んでいない |

- 検査は本体を直接読む。本体が補助の関数を呼び出すだけのテスト（表を回すテストの共通の関数など）は、その関数の中の補助の呼び出しを数える。検査が関数を同じファイルの中で読めないときは、commit を中止させる
- 規則は書き直しの済んだ project から有効にする。全 project の書き直しが済んだ後は、すべての project で有効にする
- commit を中止させたときのメッセージは、欠けた部分と `.claude/rules/test-conventions.md` の節を表示する

## 例

```ts
it('Ready の Issue が 2 件あると、番号の順に並べて返す', async () => {
  explains('board_show の一覧の並びのテストです。Ready の Issue が複数ある場合に、番号の小さい順に返すことを確認します。')
  const board = await givenStep('ボードに Ready の Issue が 2 件ある', () => makeBoard([12, 7]))
  const result = await whenStep('board_show を呼び出す', () => boardShow(board))
  await thenStep('2 件を番号の順に返す', () => {
    expect(result.items.map((item) => item.number)).toEqual([7, 12])
  })
})
```
