---
version: alpha
name: AWS Architecture
description: draw.io の現在の AWS の図形で AWS インフラ構成図を描くスタイル。サービスのアイコンと境界を使い、構成の正確性を優先する。
omitted:
  - section: rounded
    reason: 角丸は draw.io の rounded フラグ（0 / 1）で、px の尺度を持たない
$extensions:
  pecotv:
    rounded:
      edge: 1
    components:
      service-box:
        description: 図形が draw.io に無いサービスを表す四角形。`value` にサービスの名前を記述する。
        styleTemplate: "rounded=0;whiteSpace=wrap;html=1;fillColor={colors.surface};strokeColor={colors.edge};fontColor={colors.edge};fontSize=14;fontFamily={typography.iconLabel.fontFamily};"
      edge-standard:
        description: 同期呼び出しなど通常の関係線。
        styleTemplate: "edgeStyle=orthogonalEdgeStyle;strokeColor={colors.edge};strokeWidth=2;rounded=1;"
      edge-async:
        description: 非同期・オプショナル呼び出し。破線で区別する。
        styleTemplate: "edgeStyle=orthogonalEdgeStyle;strokeColor={colors.edge};strokeWidth=2;rounded=1;dashed=1;"
      edge-labeled:
        description: ラベル付きエッジ。`value` にラベルを記述する。ラベルは水平な線の上側に表示される。
        styleTemplate: "edgeStyle=orthogonalEdgeStyle;strokeColor={colors.edge};strokeWidth=2;rounded=1;verticalAlign=bottom;labelBackgroundColor=none;fontSize=12;fontFamily={typography.edgeLabel.fontFamily};"
colors:
  edge: "#232F3E"
  surface: "#FFFFFF"
  primary: "{colors.edge}"
typography:
  iconLabel:
    fontFamily: "sans-serif"
    fontSize: 14px
  groupLabel:
    fontFamily: "sans-serif"
    fontSize: 14px
  edgeLabel:
    fontFamily: "sans-serif"
    fontSize: 12px
spacing:
  iconHorizontal: 120px
  iconVertical: 80px
  groupPaddingTop: 48px
  groupPaddingHorizontal: 40px
  groupPaddingBottom: 56px
  groupNested: 24px
components:
  text-icon-label:
    typography: "{typography.iconLabel}"
  text-group-label:
    typography: "{typography.groupLabel}"
  text-edge-label:
    typography: "{typography.edgeLabel}"
  resource-icon:
    size: 64px
  service-box:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.edge}"
    typography: "{typography.iconLabel}"
    width: 120px
    height: 64px
  edge-standard:
    backgroundColor: "{colors.edge}"
  edge-async:
    backgroundColor: "{colors.edge}"
  edge-labeled:
    backgroundColor: "{colors.edge}"
---

<!-- markdownlint-disable MD013 -->

# AWS Architecture

## Overview

- AWS リソースの実構成を、draw.io の現在の AWS の図形で正確に描くためのスタイル。
- 構成図の正確性（境界と接続関係）を優先し、装飾要素を持たない。
- 境界は、最も外側の AWS Cloud と、依頼に出てきたものだけを描く。依頼に無い VPC や Subnet を描くと、読み手が実際の配置と受け取る。
- 想定読者は AWS 上のインフラ・アプリ設計をレビューする技術メンバー。

### この定義の扱い

- 書式は [Google DESIGN.md 仕様](https://github.com/google-labs-code/design.md)（alpha）に従う。本文と front matter の値が食い違ったら、front matter の値を使う
- サービスと境界の色・形は、`drawio_search` が返す `style` で決まる。この定義には、線・四角形・間隔の値だけを記載する
- 線と四角形の `style` は、`$extensions` の `pecotv` の `components.<コンポーネント>.styleTemplate` にある。`{colors.x}` と `{typography.<段>.fontFamily}` は front matter の値に置き換える

## Colors

- サービスと境界の色は、`drawio_search` が返す `style` の値を変えずに使う。色は AWS のカテゴリーを表す。
- `edge` はすべての接続線と `service-box` の枠・文字で共通。線の色を変えると、読み手が「正常／異常」のような意味を補うため、区別には破線（`edge-async`）を使う。

## Typography

- アイコンと境界のラベルは 14px、線のラベルは 12px にする。

## Layout

- アイコンの水平間隔 `{spacing.iconHorizontal}`、垂直間隔 `{spacing.iconVertical}`。どちらも、アイコンの端から次のアイコンの端までの長さ。
- 境界の内側の余白は、左右を `{spacing.groupPaddingHorizontal}` にする。上は、境界のラベルの分を含めて `{spacing.groupPaddingTop}` にする。下は、アイコンのラベルの分を含めて `{spacing.groupPaddingBottom}` にする。
- 境界の中に別の境界を配置するときは、左右と下の余白を `{spacing.groupNested}` にする。
- 境界は、中の要素と余白が収まる最小の大きさにする。

## Elevation & Depth

- 視覚階層は「AWS Cloud > VPC > Subnet > リソース」の入れ子で表す。影は使わない。

## Shapes

- サービスの図形は、`drawio_search` が返す `width` と `height` の比を保ち、長い辺を 64 にする。
- 境界の大きさは、内包要素と「Layout」の余白に合わせる。
- 角丸はエッジだけに使う（`rounded=1`）。

## Components

### サービスと境界の図形

1. サービスと境界（AWS Cloud・Region・VPC・Subnet など）を、英語の名前で 1 つずつ検索する。`library` は `aws` を指定する
2. 結果から、次の表の図形を選ぶ
3. `style` を `mxCell` の `style` に写し、「Shapes」の大きさを設定する。`value` には、図に表示する名前を記述する

| 対象 | 使用する図形 |
|---|---|
| サービス | `style` に `shape=mxgraph.aws4.resourceIcon` がある図形。無ければ、名前が一致する先頭の図形 |
| 境界 | `style` に `container=1` がある図形。無ければ、`width` と `height` が 130 の図形 |

結果が 0 件か、別のサービスの図形だけのときは、正式名称・略称・以前の名称で検索し直す。それでも無ければ `service-box` で描画し、`value` にサービスの名前を記述する。ほかのサービスの図形で代用すると、読み手が構成を取り違える。

### Edge usage example

```xml
<mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;strokeColor=#232F3E;strokeWidth=2;rounded=1;" edge="1" source="sourceId" target="targetId" parent="1">
  <mxGeometry relative="1" as="geometry"/>
</mxCell>
```

## Edges

- 標準: `edge-standard`。同期呼び出し・参照関係に使う。
- 非同期 / オプショナル: `edge-async`（破線）。SQS / SNS など疎結合な接続に使う。
- ラベル付き: `edge-labeled`。依頼に出てきた通信の方式や条件を、1〜2 単語で `value` に記述する。

## Do's and Don'ts

- Subnet を VPC の中に、VPC を AWS Cloud の中に入れ子で配置する。並列に配置すると境界の意味が崩れる。
- サービスの図形の `style` は、`fontFamily` の追加と `fontSize` の置き換えだけを行う。
- 境界の図形は、`fontColor` も `{colors.edge}` に置き換える。draw.io の VPC のラベルは薄い灰色で、白い背景では読みにくい。
