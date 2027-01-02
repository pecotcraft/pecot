// 違反の文をリテラルで書くと、このファイル自身が文の規則に止められるので、助詞を補間で組み立てる
const MO = 'も'
export const DOUBLED_PHRASE = `これ${MO}あれ${MO}同じ`
export const DOUBLED = `${DOUBLED_PHRASE}。`
// DOUBLED の先頭から、2 つ目の「も」までの桁
export const SECOND_MO = 6
export const LONG = `${'あ'.repeat(101)}。`
export const FORTY_CHARACTERS = '設定画面の一覧から変更する項目の名前を選択したあとに新しい値の入力欄で内容の確認'.padEnd(40, 'x').slice(0, 40)
// 「です・ます」の説明の文字列と文体が混在しないように、語を分けて組み立てる
export const DEARU = ['で', 'ある'].join('')
// 検査の対象外にする範囲の、最初と最後のコメント
export const DISABLE = '<!-- textlint-disable -->'
export const ENABLE = '<!-- textlint-enable -->'
