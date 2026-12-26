Feature: test-scenario/steps

  @req-test-scenario-steps-001
  Rule: `test-scenario/steps` は、テストが Given・When・Then のステップを、この順に 1 つ以上ずつ持たないと報告する

    @component
    Scenario: Given・When・Then のステップをこの順に持つテストは、報告しない
      Given 規則 `test-scenario/steps` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        it('t', () => { givenStepSync('g', () => {}); whenStepSync('w', () => {}); thenStepSync('t', () => {}) })
        """
      Then 何も報告しない

    @component
    Scenario: Then のステップが無いテストは、不足しているステップを報告する
      Given 規則 `test-scenario/steps` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        it('t', () => { givenStepSync('g', () => {}); whenStepSync('w', () => {}) })
        """
      Then `missing Then step` を含む報告が 1 件ある

    @component
    Scenario: When を Given より前に記述したテストは、順序を報告する
      Given 規則 `test-scenario/steps` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        it('t', () => { whenStepSync('w', () => {}); givenStepSync('g', () => {}); thenStepSync('t', () => {}) })
        """
      Then `steps out of order: When, Given, Then; expected Given, When, Then` を含む報告が 1 件ある

  @req-test-scenario-steps-002
  Rule: `test-scenario/steps` は、テストが呼び出す関数の中のステップも数え、中を確認できない関数は、名前を報告に含める

    @component
    Scenario: 同じファイルの関数の中のステップを数え、報告しない
      Given 規則 `test-scenario/steps` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        function runCase(row) { givenStepSync('g', () => {}); whenStepSync('w', () => {}); thenStepSync('t', () => {}) }
        it.for(rows)('$name を読む', (row) => runCase(row))
        """
      Then 何も報告しない

    @component
    Scenario: ほかのファイルから import した関数だけを呼び出すテストは、その関数の名前を報告に含める
      Given 規則 `test-scenario/steps` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        import { runCase } from './cases.js'
        it.for(rows)('$name を読む', (row) => runCase(row))
        """
      Then `missing Given, When and Then steps; cannot read function 'runCase' in this file` を含む報告が 1 件ある
