# PR の題の scope

このリポの PR の題は `type(scope): #ISSUE タイトル` の形にし、scope は変更した nx の project から決めます。

- scope は、project の `project.json` の `tags` にある `scope:<名前>` の値にする。tag が無ければ project 名にする
- 複数あるときは、空白を入れずに `,` で区切る（例: `feat(p-w,libs): ...`）
- どの project にも属さないファイルを変えたときは、`repo` を加える
- `.nx/version-plans/` の下のファイルは数えない
