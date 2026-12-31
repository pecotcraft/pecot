// 違反の文をリテラルで書くと、このファイル自身が文の規則に止められるので、助詞を補間で組み立てる
const MO = 'も'
export const DOUBLED_PHRASE = `これ${MO}あれ${MO}同じ`
export const DOUBLED = `${DOUBLED_PHRASE}。`
// DOUBLED の先頭から、2 つ目の「も」までの桁
export const SECOND_MO = 6
export const LONG = `${'あ'.repeat(101)}。`
// 「です・ます」の説明の文字列と文体が混在しないように、語を分けて組み立てる
export const DEARU = ['で', 'ある'].join('')
