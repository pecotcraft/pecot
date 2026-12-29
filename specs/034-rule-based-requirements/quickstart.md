# クイックスタート

各手順はローカルのテスト環境で、リポのルートから実行する。

## 1. テストレベル（FR-017）

```bash
python3 .githooks/pre-commit/check-test-levels.py
```

期待結果: 失敗の出力が無い。`.claude/rules/test-conventions.md` の「テストレベル」の節に「広さの順」が無く、各テストレベルの定義が [research.md](research.md) の R1 の表と一致する。

## 2. 要件の識別子の検査（FR-004）

```bash
node .githooks/pre-commit/check-features.mjs $(git ls-files '*.feature')
```

期待結果: 失敗の出力が無い。2 つの Rule に同じ `@req-<番号>` を付与すると、[contracts/requirement-tag.md](contracts/requirement-tag.md) の出力で止まる。

## 3. 要件の一覧（FR-001）

```bash
pnpm exec tsx libs/interface-spec/src/cli.ts requirements
```

期待結果: 要件の識別子を付与した Rule の数と、出力の配列の長さが一致する（SC-001）。`libs/` の `.feature` の要件も出力にある。

## 4. サイト（FR-002・FR-005・FR-007・FR-015〜FR-018）

```bash
pnpm exec nx run interface-spec:docs
```

期待結果:

- `libs/interface-spec/docs/_build` の要件のページに、手順 3 の要件がすべてあり、各要件に `test-report/index.html?tags=%40req-<番号>` のリンクがある
- ツールと Action のページに、振る舞いの項目が無い（SC-002）
- ツール・Action・ワークフロー・スキルのページの題の直後に、その `.feature` の説明文がある（SC-007）
- 利用者に配布するスキル（`plugins/*/skills/*/SKILL.md`）のすべてに紹介のページがある。`@eval` のシナリオのある要件の ID だけに、テストレポートへのリンクがある（SC-004）

## 5. テストレポートとの結び付き（FR-002・FR-003）

テストレポートを手元で作成する手順は `.claude/rules/pages-site.md` の「手元でレポートを作成する」にある。

期待結果: `test-report/requirements.json` があり、要件のリンクを開くと、その Rule のシナリオの結果だけが表示される（SC-003）。結果の無い要件のページに、結果が無いことが表示される。

## 6. 利用者に配布する手順（FR-009・FR-012）

期待結果: `plugins/pecot-workflow/skills/w-help/references/plan-clarify.md` に [contracts/test-level-rules.md](contracts/test-level-rules.md) の表があり、`.claude/rules/test-conventions.md` からその表へ案内がある。
w-active と w-quick の実装の Step に、Rules に無いシステムテストとシステム統合テストを合意してから作成する手順がある。
