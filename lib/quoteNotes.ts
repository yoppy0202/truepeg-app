// 画面の文言（クライアントからも読める。サーバー専用の import を持たない）
/** プール価格と見積もりが逆向きに範囲の外にあるときの理由（判定は Not comparable） */
export const WHY_DISAGREE = "pool price and quote disagree";
/** 見積もりが取れず、プール価格を確かめられなかったときの理由（判定は Not comparable。% は出さない） */
export const WHY_UNAVAILABLE = "quote unavailable: could not confirm the pool price";
export const QUOTE_NOTE_IN_LINE = "Pool price differs, but a $1,000 quote is in line with the reference.";
