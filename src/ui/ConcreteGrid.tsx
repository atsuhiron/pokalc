import type { MouseEvent } from 'react';
import { NUM_RANKS, NUM_SUITS, RANK_LABELS, SUIT_NAMES, SUIT_SYMBOLS, cardId } from '../core/cards';
import { MAX_COPIES } from '../core/deck';

interface Props {
  counts: number[];
  onChange: (counts: number[]) => void;
}

const clamp = (v: number) => Math.max(0, Math.min(MAX_COPIES, v));

/** 具体カード 52 種の枚数を編集するグリッド */
export function ConcreteGrid({ counts, onChange }: Props) {
  const update = (ids: number[], delta: number) => {
    const next = [...counts];
    for (const id of ids) next[id] = clamp(next[id] + delta);
    onChange(next);
  };
  const suitIds = (s: number) => Array.from({ length: NUM_RANKS }, (_, r) => cardId(s, r));
  const rankIds = (r: number) => Array.from({ length: NUM_SUITS }, (_, s) => cardId(s, r));

  const onCell = (e: MouseEvent, id: number) => {
    e.preventDefault();
    update([id], e.type === 'contextmenu' || e.shiftKey ? -1 : 1);
  };

  return (
    <table className="cgrid">
      <thead>
        <tr>
          <th />
          {RANK_LABELS.map((label, r) => (
            <th key={r} className="cgrid-colhead">
              <span className="cgrid-ranklabel">{label}</span>
              <span className="stepper-mini">
                <button type="button" onClick={() => update(rankIds(r), -1)} aria-label={`全スートの${label}を1枚ずつ減らす`}>−</button>
                <button type="button" onClick={() => update(rankIds(r), 1)} aria-label={`全スートの${label}を1枚ずつ増やす`}>＋</button>
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {SUIT_SYMBOLS.map((sym, s) => (
          <tr key={s}>
            <th className={`cgrid-rowhead suit-${s}`}>
              <span className="cgrid-suit" title={SUIT_NAMES[s]}>{sym}</span>
              <span className="stepper-mini">
                <button type="button" onClick={() => update(suitIds(s), -1)} aria-label={`${SUIT_NAMES[s]}を1枚ずつ減らす`}>−</button>
                <button type="button" onClick={() => update(suitIds(s), 1)} aria-label={`${SUIT_NAMES[s]}を1枚ずつ増やす`}>＋</button>
              </span>
            </th>
            {RANK_LABELS.map((label, r) => {
              const id = cardId(s, r);
              const c = counts[id];
              return (
                <td key={r}>
                  <button
                    type="button"
                    className={`card suit-${s}${c === 0 ? ' card-zero' : ''}${c > 1 ? ' card-multi' : ''}`}
                    onClick={(e) => onCell(e, id)}
                    onContextMenu={(e) => onCell(e, id)}
                    aria-label={`${SUIT_NAMES[s]}の${label}: ${c}枚`}
                    title={`${sym}${label} × ${c}（クリックで +1 / 右クリック・Shift+クリックで −1）`}
                  >
                    <span className="card-rank">{label}</span>
                    <span className="card-sym">{sym}</span>
                    {c !== 1 && <span className="card-count">×{c}</span>}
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
