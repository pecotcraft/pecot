// vitest の setupFiles。テストと、テストが起動する子プロセスに、テストを選ぶための PECOT_TEST_LEVEL を見せない。
// 値を読むのは vitest の設定（test-level.ts）だけで、テストの対象のコードが読むと、テストの結果がテストレベルの指定で変わる。
// interface-env: PECOT_TEST_LEVEL
delete process.env['PECOT_TEST_LEVEL']
