// テストのファイルが確かめる機能の識別子を指定する。書き方は .claude/rules/test-report-labels.md の「機能の指定」。
// report-labels.ts の listener が、テストのファイルからこの呼び出しを読んで、feature のラベルを付ける。実行のときに記録すると、beforeAll が失敗したテストの結果に付かない。
export function testFeature(_id: string): void {
  // 指定だけを行い、実行のときには何もしない。
}
