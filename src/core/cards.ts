/**
 * カードの基本表現。
 *
 * 具体的なカード (concrete card) は 0..51 の ID で表す: id = suit * 13 + rank
 *   suit: 0=♠ 1=♥ 2=♦ 3=♣
 *   rank: 0=2, 1=3, ..., 8=10, 9=J, 10=Q, 11=K, 12=A
 *
 * カードの集合 (CardSet) はスートごとの 13bit ランクマスク 4 個で表す。
 * 範囲カードは「この集合の中から好きな 1 枚として扱える」カード。
 */

export const NUM_SUITS = 4;
export const NUM_RANKS = 13;
export const NUM_CARDS = NUM_SUITS * NUM_RANKS;
export const FULL_RANKS = (1 << NUM_RANKS) - 1;

export const SUIT_LETTERS = ['S', 'H', 'D', 'C'] as const;
export const SUIT_SYMBOLS = ['♠', '♥', '♦', '♣'] as const;
export const SUIT_NAMES = ['スペード', 'ハート', 'ダイヤ', 'クラブ'] as const;
export const RANK_LETTERS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const;
export const RANK_LABELS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const;

export const cardId = (suit: number, rank: number): number => suit * NUM_RANKS + rank;
export const suitOf = (id: number): number => (id / NUM_RANKS) | 0;
export const rankOf = (id: number): number => id % NUM_RANKS;
export const cardLabel = (id: number): string => SUIT_SYMBOLS[suitOf(id)] + RANK_LABELS[rankOf(id)];

/** スートごとのランクマスク (長さ 4)。 */
export type CardSet = readonly number[];

export const emptySet = (): number[] => [0, 0, 0, 0];
export const fullSet = (): number[] => [FULL_RANKS, FULL_RANKS, FULL_RANKS, FULL_RANKS];

export function setHas(set: CardSet, id: number): boolean {
  return (set[suitOf(id)] & (1 << rankOf(id))) !== 0;
}

export function setToggle(set: CardSet, id: number): number[] {
  const next = [...set];
  next[suitOf(id)] ^= 1 << rankOf(id);
  return next;
}

export function setIds(set: CardSet): number[] {
  const ids: number[] = [];
  for (let s = 0; s < NUM_SUITS; s++) {
    for (let r = 0; r < NUM_RANKS; r++) {
      if (set[s] & (1 << r)) ids.push(cardId(s, r));
    }
  }
  return ids;
}

export function setSize(set: CardSet): number {
  let n = 0;
  for (let s = 0; s < NUM_SUITS; s++) n += popcount(set[s]);
  return n;
}

export function setKey(set: CardSet): string {
  return set.map((m) => m.toString(16)).join('.');
}

export function popcount(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  x = (x + (x >>> 4)) & 0x0f0f0f0f;
  return Math.imul(x, 0x01010101) >>> 24;
}

// ---------------------------------------------------------------------------
// 記法のパース / 整形
// ---------------------------------------------------------------------------

/**
 * 範囲カードの記法をパースする。
 *
 *   S3-S10 / S3-10   ♠の3〜10
 *   HK|DK / HK,DK    ♥K または ♦K
 *   [HD]K            ♥K または ♦K
 *   S* / S           任意の♠
 *   *K               任意のスートのK
 *   * / **           任意のカード (ジョーカー)
 *   *J-K             任意のスートの J,Q,K
 *   SA-5             ♠A,2,3,4,5 (A から始まる範囲は A を 1 として扱う)
 *
 * スートは S/H/D/C (大文字小文字不問) か ♠♥♦♣ (♤♡♢♧ も可)。ランクは 2-9, 10/T, J, Q, K, A。
 * 区切りは | , + または空白。
 */
export function parseCardSet(text: string): { ok: true; set: number[] } | { ok: false; error: string } {
  const src = text.trim();
  if (src === '') return { ok: false, error: '記法が空です' };
  const set = emptySet();
  const terms = src.split(/[|,+\s]+/).filter((t) => t !== '');
  for (const term of terms) {
    const r = parseTerm(term);
    if (!r.ok) return r;
    for (let s = 0; s < NUM_SUITS; s++) set[s] |= r.set[s];
  }
  if (setSize(set) === 0) return { ok: false, error: '1枚も含まれていません' };
  return { ok: true, set };
}

const SUIT_CHARS: Record<string, number> = {
  S: 0, H: 1, D: 2, C: 3,
  '♠': 0, '♥': 1, '♦': 2, '♣': 3,
  '♤': 0, '♡': 1, '♢': 2, '♧': 3,
};

function parseTerm(term: string): { ok: true; set: number[] } | { ok: false; error: string } {
  const t = term.toUpperCase();
  let pos = 0;
  let suitMask = 0;

  // --- スート部
  if (t[pos] === '*') {
    suitMask = 0b1111;
    pos++;
  } else if (t[pos] === '[') {
    const close = t.indexOf(']', pos);
    if (close < 0) return { ok: false, error: `"${term}": ] が閉じていません` };
    for (const ch of t.slice(pos + 1, close)) {
      if (!(ch in SUIT_CHARS)) return { ok: false, error: `"${term}": 不明なスート "${ch}"` };
      suitMask |= 1 << SUIT_CHARS[ch];
    }
    if (suitMask === 0) return { ok: false, error: `"${term}": スートが空です` };
    pos = close + 1;
  } else if (t[pos] !== undefined && t[pos] in SUIT_CHARS) {
    suitMask = 1 << SUIT_CHARS[t[pos]];
    pos++;
  } else {
    return { ok: false, error: `"${term}": 先頭はスート (S/H/D/C, ♠♥♦♣, *, [..]) にしてください` };
  }

  // --- ランク部
  const rest = t.slice(pos);
  let rankMask: number;
  if (rest === '' || rest === '*') {
    rankMask = FULL_RANKS;
  } else {
    const m = rest.match(/^(10|[2-9TJQKA1])(?:-[SHDC♠♥♦♣♤♡♢♧]?(10|[2-9TJQKA1]))?$/u);
    if (!m) return { ok: false, error: `"${term}": ランクの書式が不正です (例: S3-10, HK, *A)` };
    const from = parseRank(m[1]);
    if (from < 0) return { ok: false, error: `"${term}": 不明なランク "${m[1]}"` };
    if (m[2] === undefined) {
      rankMask = 1 << from;
    } else {
      const to = parseRank(m[2]);
      if (to < 0) return { ok: false, error: `"${term}": 不明なランク "${m[2]}"` };
      if (from === 12 && to < 12) {
        // A-5 のように A から始まる範囲は A を最弱として扱う
        rankMask = (1 << 12) | ((1 << (to + 1)) - 1);
      } else if (from <= to) {
        rankMask = ((1 << (to + 1)) - 1) & ~((1 << from) - 1);
      } else {
        return { ok: false, error: `"${term}": 範囲は弱い→強いの順で書いてください` };
      }
    }
  }

  const set = emptySet();
  for (let s = 0; s < NUM_SUITS; s++) if (suitMask & (1 << s)) set[s] = rankMask;
  return { ok: true, set };
}

function parseRank(tok: string): number {
  if (tok === '10' || tok === 'T') return 8;
  if (tok === '1') return 12;
  const i = (RANK_LETTERS as readonly string[]).indexOf(tok);
  return i;
}

/** ランクマスクを "3-10,K" のような文字列にする。 */
function formatRanks(mask: number): string {
  if (mask === FULL_RANKS) return '*';
  const parts: string[] = [];
  let r = 0;
  while (r < NUM_RANKS) {
    if (!(mask & (1 << r))) {
      r++;
      continue;
    }
    let e = r;
    while (e + 1 < NUM_RANKS && mask & (1 << (e + 1))) e++;
    if (e - r >= 2) parts.push(`${RANK_LABELS[r]}-${RANK_LABELS[e]}`);
    else for (let k = r; k <= e; k++) parts.push(RANK_LABELS[k]);
    r = e + 1;
  }
  return parts.join(',');
}

/**
 * CardSet を短い表示用文字列にする。parseCardSet で読み戻せる形式。
 * 例: ♠3-10 / [♥♦]K / *J-K / *
 */
export function formatCardSet(set: CardSet): string {
  if (set.every((m) => m === FULL_RANKS)) return '*';
  // 同じランクマスクを持つスートをまとめる
  const groups = new Map<number, number[]>();
  for (let s = 0; s < NUM_SUITS; s++) {
    if (set[s] === 0) continue;
    const g = groups.get(set[s]);
    if (g) g.push(s);
    else groups.set(set[s], [s]);
  }
  const out: string[] = [];
  for (const [mask, suits] of groups) {
    const suitPart =
      suits.length === 4 ? '*' : suits.length === 1 ? SUIT_SYMBOLS[suits[0]] : `[${suits.map((s) => SUIT_SYMBOLS[s]).join('')}]`;
    const ranks = formatRanks(mask);
    if (ranks.includes(',')) {
      // 複数の塊はそれぞれ個別の項に分ける (例: ♠2,5 → ♠2 | ♠5)
      for (const chunk of ranks.split(',')) out.push(suitPart + chunk);
    } else {
      out.push(suitPart + ranks);
    }
  }
  return out.join(' | ');
}
