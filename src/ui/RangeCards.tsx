import { useState } from 'react';
import { type CardSet, RANK_LABELS, SUIT_SYMBOLS, cardId, formatCardSet, parseCardSet, setHas, setSize } from '../core/cards';
import { MAX_COPIES, type RangeCardDef } from '../core/deck';
import { RangeCardDialog } from './RangeCardDialog';

interface Props {
  ranges: RangeCardDef[];
  onChange: (ranges: RangeCardDef[]) => void;
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const DEFAULT_SET = (() => {
  const r = parseCardSet('S3-10');
  return r.ok ? r.set : [0, 0, 0, 0];
})();

export function rangeLabel(set: CardSet): string {
  return setSize(set) === 52 ? 'ジョーカー (*)' : formatCardSet(set);
}

/** 4×13 の小さなプレビュー */
export function MiniSet({ set }: { set: CardSet }) {
  return (
    <span className="miniset" aria-hidden="true">
      {SUIT_SYMBOLS.map((_, s) =>
        RANK_LABELS.map((_, r) => (
          <span key={`${s}-${r}`} className={setHas(set, cardId(s, r)) ? `on suit-${s}` : ''} />
        )),
      )}
    </span>
  );
}

type DialogState = { key: number; mode: 'add' } | { key: number; mode: 'edit'; target: RangeCardDef };

export function RangeCards({ ranges, onChange }: Props) {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [lastSet, setLastSet] = useState<number[]>(DEFAULT_SET);

  const openAdd = () => setDialog({ key: Date.now(), mode: 'add' });
  const openEdit = (target: RangeCardDef) => setDialog({ key: Date.now(), mode: 'edit', target });

  const onSubmit = (set: number[], count: number) => {
    if (!dialog) return;
    if (dialog.mode === 'add') {
      onChange([...ranges, { id: newId(), set, count }]);
      setLastSet(set);
    } else {
      onChange(ranges.map((r) => (r.id === dialog.target.id ? { ...r, set, count } : r)));
    }
    setDialog(null);
  };

  const setRangeCount = (id: string, c: number) =>
    onChange(ranges.map((r) => (r.id === id ? { ...r, count: Math.max(1, Math.min(MAX_COPIES, c)) } : r)));
  const remove = (id: string) => onChange(ranges.filter((r) => r.id !== id));

  return (
    <div className="ranges">
      {ranges.length === 0 ? (
        <p className="muted">範囲カードはまだありません。</p>
      ) : (
        <ul className="range-list">
          {ranges.map((r) => {
            const size = setSize(r.set);
            return (
              <li key={r.id} className="range-item">
                <button type="button" className="range-main" onClick={() => openEdit(r)} title="クリックで編集">
                  <MiniSet set={r.set} />
                  <span className="range-desc">
                    <span className="range-label">{rangeLabel(r.set)}</span>
                    <span className="muted small">{size} 種類のどれか 1 枚になる{size === 1 ? ' (通常カード扱い)' : ''}</span>
                  </span>
                </button>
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

      <button type="button" className="ghost add-range" onClick={openAdd}>
        ＋ 範囲カードを追加
      </button>

      {dialog && (
        <RangeCardDialog
          key={dialog.key}
          mode={dialog.mode}
          initialSet={dialog.mode === 'edit' ? dialog.target.set : lastSet}
          initialCount={dialog.mode === 'edit' ? dialog.target.count : 1}
          onSubmit={onSubmit}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
