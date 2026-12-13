/**
 * 役の種類。数値が大きいほど強い。
 *
 * 重複カード (同じカードが複数枚) や範囲カードがあると通常のデッキでは
 * 出ない役 (ファイブカード、フラッシュハウス、フラッシュファイブ) が成立しうる。
 */
export const Cat = {
  HighCard: 0,
  OnePair: 1,
  TwoPair: 2,
  ThreeOfAKind: 3,
  Straight: 4,
  Flush: 5,
  FullHouse: 6,
  FourOfAKind: 7,
  StraightFlush: 8,
  RoyalFlush: 9,
  FiveOfAKind: 10,
  FlushHouse: 11,
  FlushFive: 12,
} as const;
export type Cat = (typeof Cat)[keyof typeof Cat];

export const NUM_CATS = 13;

export interface CategoryInfo {
  id: Cat;
  name: string;
  en: string;
  /** この役に必要な最小枚数 */
  minCards: number;
  description: string;
}

export const CATEGORIES: readonly CategoryInfo[] = [
  { id: Cat.HighCard, name: 'ハイカード', en: 'High Card', minCards: 1, description: '役なし' },
  { id: Cat.OnePair, name: 'ワンペア', en: 'One Pair', minCards: 2, description: '同じランク 2 枚' },
  { id: Cat.TwoPair, name: 'ツーペア', en: 'Two Pair', minCards: 4, description: '異なるランクのペアが 2 組' },
  { id: Cat.ThreeOfAKind, name: 'スリーカード', en: 'Three of a Kind', minCards: 3, description: '同じランク 3 枚' },
  { id: Cat.Straight, name: 'ストレート', en: 'Straight', minCards: 5, description: '連続する 5 ランク (A-2-3-4-5 〜 10-J-Q-K-A、K-A-2 のような回り込みは無し)' },
  { id: Cat.Flush, name: 'フラッシュ', en: 'Flush', minCards: 5, description: '同じスート 5 枚' },
  { id: Cat.FullHouse, name: 'フルハウス', en: 'Full House', minCards: 5, description: 'スリーカード + 別ランクのペア' },
  { id: Cat.FourOfAKind, name: 'フォーカード', en: 'Four of a Kind', minCards: 4, description: '同じランク 4 枚' },
  { id: Cat.StraightFlush, name: 'ストレートフラッシュ', en: 'Straight Flush', minCards: 5, description: '同じスートのストレート (ロイヤルを除く)' },
  { id: Cat.RoyalFlush, name: 'ロイヤルストレートフラッシュ', en: 'Royal Flush', minCards: 5, description: '同じスートの 10-J-Q-K-A' },
  { id: Cat.FiveOfAKind, name: 'ファイブカード', en: 'Five of a Kind', minCards: 5, description: '同じランク 5 枚 (重複カードや範囲カードが必要)' },
  { id: Cat.FlushHouse, name: 'フラッシュハウス', en: 'Flush House', minCards: 5, description: '全て同じスートのフルハウス (重複カードが必要)' },
  { id: Cat.FlushFive, name: 'フラッシュファイブ', en: 'Flush Five', minCards: 5, description: '全く同じカード 5 枚 (重複カードが必要)' },
];
