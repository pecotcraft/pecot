/**
step の文の「#1・#2」か「#1 と #2」の番号を、文の順に返す
*/
export function issueNumbersIn(text = ''): readonly number[] {
  return Array.from(text.matchAll(/#(\d+)/gu), ([, number]) => Number(number))
}
