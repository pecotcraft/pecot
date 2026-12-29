---
version: alpha
name: Azure Architecture
description: draw.io の現在の Azure の図形で Azure インフラ構成図を描くスタイル。サービスのアイコンと境界を使い、構成の正確性を優先する。
omitted:
  - section: rounded
    reason: 角丸は draw.io の rounded フラグ（0 / 1）と短辺比の arcSize で、px の尺度を持たない
$extensions:
  pecotv:
    rounded:
      group: 1
      groupArcSize: 5
      edge: 1
    components:
      service-box:
        description: 図形が draw.io に無いサービスを表す四角形。`value` にサービスの名前を記述する。
        styleTemplate: "rounded=0;whiteSpace=wrap;html=1;fillColor={colors.surface};strokeColor={colors.labelText};fontColor={colors.labelText};fontSize=14;fontFamily={typography.iconLabel.fontFamily};"
      group-boundary:
        description: 角丸破線の矩形でグループ境界を表す。`fillColor` / `strokeColor` を Groups 表から指定する。
        styleTemplate: "rounded=1;arcSize=5;whiteSpace=wrap;dashed=1;strokeWidth=2;fontSize=14;fontFamily={typography.groupLabel.fontFamily};fontStyle=1;verticalAlign=top;align=left;spacingLeft=10;spacingTop=5;fontColor={colors.labelText};fillColor=<fillColor>;strokeColor=<strokeColor>;"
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
  azureBrand: "#0078D4"
  azureBrandBg: "#E7F1FA"
  resourceGroupStroke: "#767676"
  resourceGroupFill: "#F2F2F2"
  subnetStroke: "#56A64B"
  subnetFill: "#F0F7ED"
  edge: "#333333"
  labelText: "#333333"
  surface: "#FFFFFF"
  primary: "{colors.azureBrand}"
typography:
  iconLabel:
    fontFamily: "sans-serif"
    fontSize: 14px
  groupLabel:
    fontFamily: "sans-serif"
    fontSize: 14px
    fontWeight: 700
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
    textColor: "{colors.labelText}"
  text-edge-label:
    typography: "{typography.edgeLabel}"
  resource-icon:
    size: 64px
  service-box:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.labelText}"
    typography: "{typography.iconLabel}"
    width: 120px
    height: 64px
  group-azure:
    backgroundColor: "{colors.azureBrand}"
  group-resource-group:
    backgroundColor: "{colors.resourceGroupFill}"
  group-resource-group-stroke:
    backgroundColor: "{colors.resourceGroupStroke}"
  group-vnet:
    backgroundColor: "{colors.azureBrandBg}"
  group-vnet-stroke:
    backgroundColor: "{colors.azureBrand}"
  group-subnet:
    backgroundColor: "{colors.subnetFill}"
  group-subnet-stroke:
    backgroundColor: "{colors.subnetStroke}"
  edge-standard:
    backgroundColor: "{colors.edge}"
  edge-async:
    backgroundColor: "{colors.edge}"
  edge-labeled:
    backgroundColor: "{colors.edge}"
---

<!-- markdownlint-disable MD013 -->

# Azure Architecture

## Overview

- Azure リソースの実構成を、draw.io の現在の Azure の図形で正確に描くためのスタイル。
- 構成図の正確性（境界と接続関係）を優先し、装飾要素を持たない。
- 境界は、最も外側の Azure と、依頼に出てきたものだけを描く。依頼に無い Resource Group や VNet を描くと、読み手が実際の配置と受け取る。
- 想定読者は Azure 上のインフラ・アプリ設計をレビューする技術メンバー。

### この定義の扱い

- 書式は [Google DESIGN.md 仕様](https://github.com/google-labs-code/design.md)（alpha）に従う。本文と front matter の値が食い違ったら、front matter の値を使う
- サービスの色と形は、`drawio_search` が返す `style` で決まる。この定義には、境界・線・四角形・間隔の値だけを記載する
- 境界・線・四角形の `style` は、`$extensions` の `pecotv` の `components.<コンポーネント>.styleTemplate` にある。`{colors.x}` と `{typography.<段>.fontFamily}` は front matter の値に置き換える。`<fillColor>` と `<strokeColor>` は「Groups」の表の値に置き換える

## Colors

- `azureBrand` は VNet と Azure 全体境界の描線（VNet は `azureBrandBg` の塗りと組む）に使う Microsoft Azure ブランドカラー。
- `resourceGroupFill` / `resourceGroupStroke` は Resource Group 境界の薄グレー。`subnetFill` / `subnetStroke` は Subnet 境界の薄緑。
- `edge` は全エッジ共通。色を変えると、読み手が意味を補うため、区別には破線（`edge-async`）を使う。
- `labelText` は、グループ見出しと `service-box` の枠・文字の色。

## Typography

- アイコンと境界のラベルは 14px、線のラベルは 12px にする。
- グループラベルのみ太字（`fontStyle=1`）。

## Layout

- アイコンの水平間隔 `{spacing.iconHorizontal}`、垂直間隔 `{spacing.iconVertical}`。どちらも、アイコンの端から次のアイコンの端までの長さ。
- 境界の内側の余白は、左右を `{spacing.groupPaddingHorizontal}` にする。上は、境界のラベルの分を含めて `{spacing.groupPaddingTop}` にする。下は、アイコンのラベルの分を含めて `{spacing.groupPaddingBottom}` にする。
- 境界の中に別の境界を配置するときは、左右と下の余白を `{spacing.groupNested}` にする。
- 境界は、中の要素と余白が収まる最小の大きさにする。

## Elevation & Depth

- 視覚階層は「Azure 全体 > Resource Group > VNet > Subnet > リソース」の入れ子で表す。
- 境界は角丸破線で統一し、影や強い fill は使わない。fill は淡色のみ。角丸破線の指定は `dashed=1;rounded=1;arcSize=5`。対応する値は、`$extensions.pecotv.rounded` の `group: 1` / `groupArcSize: 5`。

## Shapes

- サービスの図形は、`drawio_search` が返す `width` と `height` の比を保ち、長い辺を 64 にする。
- グループは角丸破線の矩形（標準 `mxCell` style）。
- 角丸はエッジ・グループに適用（`rounded=1`）、アイコンは適用しない。

## Components

### サービスの図形

1. サービスを、英語の名前で 1 つずつ検索する。`library` は `azure` を指定する
2. 結果から、名前が一致する先頭の図形を選ぶ
3. `style` を `mxCell` の `style` に写し、「Shapes」の大きさを設定する。`value` には、図に表示する名前を記述する

結果が 0 件か、別のサービスの図形だけのときは、正式名称・略称・以前の名称で検索し直す。それでも無ければ `service-box` で描画し、`value` にサービスの名前を記述する。ほかのサービスの図形で代用すると、読み手が構成を取り違える。

### Edge usage example

```xml
<mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;strokeColor=#333333;strokeWidth=2;rounded=1;" edge="1" source="sourceId" target="targetId" parent="1">
  <mxGeometry relative="1" as="geometry"/>
</mxCell>
```

## Groups

Azure 全体・Resource Group・VNet・Subnet の境界は、検索せずに `group-boundary` の `styleTemplate` で描画する。`<fillColor>` と `<strokeColor>` は、次の表の値に置き換える。

| 種類 | コンポーネント | fillColor | strokeColor |
|------|------|-----------|-------------|
| Azure 全体 | `group-azure` | none | `{colors.azureBrand}` (#0078D4) |
| Resource Group | `group-resource-group` / `-stroke` | `{colors.resourceGroupFill}` (#F2F2F2) | `{colors.resourceGroupStroke}` (#767676) |
| VNet | `group-vnet` / `-stroke` | `{colors.azureBrandBg}` (#E7F1FA) | `{colors.azureBrand}` (#0078D4) |
| Subnet | `group-subnet` / `-stroke` | `{colors.subnetFill}` (#F0F7ED) | `{colors.subnetStroke}` (#56A64B) |

## Edges

- 標準: `edge-standard`。同期呼び出し・参照関係。
- 非同期 / オプショナル: `edge-async`（破線）。Service Bus / Event Grid など疎結合な接続。
- ラベル付き: `edge-labeled`。依頼に出てきた通信の方式や条件を、1〜2 単語で `value` に記述する。

## Do's and Don'ts

- Subnet を VNet の中に、VNet を Resource Group の中に入れ子で配置する。並列に配置すると境界の意味が崩れる。
- サービスの図形の `style` は、`fontFamily` と `labelBackgroundColor=none` の追加、`fontSize` の置き換えだけを行う。`labelBackgroundColor=none` を省くと、ラベルの背景に白い四角形が表示される。
