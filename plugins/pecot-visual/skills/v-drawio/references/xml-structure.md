# XML の基本構造

Step 3 で読む。v-diagram-creator は、`.drawio` の XML を書くときに、エージェントの文書のステップ 2 で読む。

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

`page="0"` でページ枠を無効にする。要素に合わせて、コンパクトに配置する。
