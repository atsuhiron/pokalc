import { useState } from 'react';
import {
  type CardSet,
  FULL_RANKS,
  RANK_LABELS,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  cardId,
  emptySet,
  formatCardSet,
  fullSet,
  parseCardSet,
  setHas,
  setSize,
  setToggle,
} from '../core/cards';
import { MAX_COPIES, type RangeCardDef } from '../core/deck';

interface Props {
  ranges: RangeCardDef[];
  onChange: (ranges: RangeCardDef[]) => void;
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const PRESETS: { label: string; text: string }[] = [
  { label: 'ジョーカー (全カード)', text: '*' },
  { label: '任意の♠', text: 'S' },
  { label: '任意の♥', text: 'H' },
  { label: '任意の♦', text: 'D' },
  { label: '任意の♣', text: 'C' },
  { label: '赤 (♥♦)', text: '[HD]' },
  { label: '黒 (♠♣)', text: '[SC]' },
  { label: '絵札', text: '*J-K' },
];

/** 4×13 の小さなプレビュー */
export function MiniSet({ set }: { set: CardSet }) {
  return (
    <div className="miniset" aria-hidden="true">
      {SUIT_SYMBOLS.map((_, s) =>
        RANK_LABELS.map((_, r) => (
          <span key={`${s}-${r}`} className={setHas(set, cardId(s, r)) ? `on suit-${s}` : ''} />
        )),
      )}
    </div>
  );
}

/** クリックで集合を編集するグリッド */
function SetPicker({ set, onChange }: { set: number[]; onChange: (set: number[]) => void }) {
  const toggleSuit = (s: number) => {
    const next = [...set];
    next[s] = next[s] === FULL_RANKS ? 0 : FULL_RANKS;
    onChange(next);
  };
  const toggleRank = (r: number) => {
    const bit = 1 << r;
    const allOn = set.every((m) => m & bit);
    onChange(set.map((m) => (allOn ? m & ~bit : m | bit)));
  };
  return (
    <table className="picker">
      <thead>
        <tr>
          <th />
          {RANK_LABELS.map((label, r) => (
            <th key={r}>
              <button type="button" onClick={() => toggleRank(r)} title={`全スートの${label}を切り替え`}>{label}</button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {SUIT_SYMBOLS.map((sym, s) => (
          <tr key={s}>
            <th>
              <button type="button" className={`suit-${s}`} onClick={() => toggleSuit(s)} title={`${SUIT_NAMES[s]}を全て切り替え`}>{sym}</button>
            </th>
            {RANK_LABELS.map((label, r) => {
              const id = cardId(s, r);
              const on = setHas(set, id);
              return (
                <td key={r}>
                  <button
                    type="button"
                    className={`pick suit-${s}${on ? ' on' : ''}`}
                    aria-pressed={on}
                    aria-label={`${SUIT_NAMES[s]}の${label}`}
                    onClick={() => onChange(setToggle(set, id))}
                  >
                    {label}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RangeCards({ ranges, onChange }: Props) {
  const [text, setText] = useState('S3-10');
  const [draft, setDraft] = useState<number[]>(() => {
    const r = parseCardSet('S3-10');
    return r.ok ? r.set : emptySet();
  });
  const [parseError, setParseError] = useState<string | null>(null);
  const [count, setCount] = useState(1);

  const onText = (v: string) => {
    setText(v);
    const r = parseCardSet(v);
    if (r.ok) {
      setDraft(r.set);
      setParseError(null);
    } else {
      setParseError(r.error);
    }
  };
  const onPick = (set: number[]) => {
    setDraft(set);
    setText(setSize(set) > 0 ? formatCardSet(set) : '');
    setParseError(null);
  };

  const draftSize = setSize(draft);
  const canAdd = draftSize > 0 && parseError === null;

  const add = () => {
    if (!canAdd) return;
    onChange([...ranges, { id: newId(), set: [...draft], count }]);
  };
  const setRangeCount = (id: string, c: number) =>
    onChange(ranges.map((r) => (r.id === id ? { ...r, count: Math.max(1, Math.min(MAX_COPIES, c)) } : r)));
  const remove = (id: string) => onChange(ranges.filter((r) => r.id !== id));

  return (
    <div className="ranges">
      {ranges.length === 0 ? (
        <p className="muted">範囲カードはまだありません。下のフォームから追加できます。</p>
      ) : (
        <ul className="range-list">
          {ranges.map((r) => {
            const size = setSize(r.set);
            return (
              <li key={r.id} className="range-item">
                <MiniSet set={r.set} />
                <div className="range-desc">
                  <span className="range-label">{size === 52 ? 'ジョーカー (*)' : formatCardSet(r.set)}</span>
                  <span className="muted small">{size} 種類のどれか 1 枚になる{size === 1 ? ' (通常カード扱い)' : ''}</span>
                </div>
                <div className="stepper" role="group" aria-label="枚数">
                  <button type="button" onClick={() => setRangeCount(r.id, r.count - 1)} disabled={r.count <= 1} aria-label="1枚減らす">−</button>
                  <span className="stepper-value">{r.count} 枚</span>
                  <button type="button" onClick={() => setRangeCount(r.id, r.count + 1)} aria-label="1枚増やす">＋</button>
                </div>
                <button type="button" className="icon-btn danger" onClick={() => remove(r.id)} aria-label="この範囲カードを削除" title="削除">✕</button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="range-creator">
        <h3>範囲カードを追加</h3>
        <div className="presets">
          {PRESETS.map((p) => (
            <button key={p.text} type="button" className="chip" onClick={() => onText(p.text)}>
              {p.label}
            </button>
          ))}
        </div>
        <label className="field">
          <span>記法</span>
          <input
            type="text"
            value={text}
            onChange={(e) => onText(e.target.value)}
            placeholder="例: S3-10 / [HD]K / *"
            spellCheck={false}
            aria-invalid={parseError !== null}
          />
        </label>
        <p className={parseError ? 'error small' : 'muted small'}>
          {parseError ?? (draftSize > 0 ? `${formatCardSet(draft)} — ${draftSize} 種類のどれか 1 枚として扱う` : 'カードを選んでください')}
        </p>
        <SetPicker set={draft} onChange={onPick} />
        <div className="creator-actions">
          <div className="stepper" role="group" aria-label="追加する枚数">
            <button type="button" onClick={() => setCount(Math.max(1, count - 1))} disabled={count <= 1} aria-label="1枚減らす">−</button>
            <span className="stepper-value">{count} 枚</span>
            <button type="button" onClick={() => setCount(Math.min(MAX_COPIES, count + 1))} aria-label="1枚増やす">＋</button>
          </div>
          <button type="button" className="primary" onClick={add} disabled={!canAdd}>
            デッキに追加
          </button>
          <button type="button" className="ghost" onClick={() => onPick(emptySet())}>選択をクリア</button>
          <button type="button" className="ghost" onClick={() => onPick(fullSet())}>全て選択</button>
        </div>
        <details className="help">
          <summary>記法のヘルプ</summary>
          <ul>
            <li><code>S3-10</code> / <code>S3-S10</code>: ♠の 3〜10</li>
            <li><code>HK|DK</code> / <code>[HD]K</code>: ♥K か ♦K</li>
            <li><code>S</code> / <code>S*</code>: 任意の♠、<code>*K</code>: 任意のスートの K、<code>*</code>: 任意のカード</li>
            <li><code>*J-K</code>: 任意のスートの J・Q・K、<code>SA-5</code>: ♠A,2,3,4,5</li>
            <li>スートは S H D C または ♠♥♦♣、ランクは 2〜9, 10 (T), J, Q, K, A。区切りは <code>|</code> <code>,</code> 空白</li>
          </ul>
        </details>
      </div>
    </div>
  );
}

