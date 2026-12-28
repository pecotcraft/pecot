# XML の基本構造

Step 2 で、`.drawio` の XML を書く前に読む。

すべてのダイアグラムは次の構造を共有する。

```xml
<mxfile>
<diagram name="{名前}">
<mxGraphModel page="0" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1">
<root>
  <mxCell id="0"/>
  <mxCell id="1" parent="0"/>
  <!-- 要素をここに配置 -->
</root>
</mxGraphModel>
</diagram>
</mxfile>
```

- `page="0"` でページ枠を無効にする。要素に合わせて、コンパクトに配置する
- XML は圧縮せずに書く
- エッジ（edge）には `<mxGeometry relative="1" as="geometry"/>` を含める。省略すると、VS Code の拡張機能で図が表示されない
- `value` 属性には、HTML の実体参照（`&lt;font&gt;` など）を含めてよい
- 日本語か改行のあるラベルの図形には、`style` に `whiteSpace=wrap` を設定する。設定しないと、ラベルが図形の幅で折り返されない
