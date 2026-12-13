import { useEffect, useRef, useState } from 'react';
import {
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
import { MAX_COPIES } from '../core/deck';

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

interface Props {
  mode: 'add' | 'edit';
  initialSet: number[];
  initialCount: number;
  onSubmit: (set: number[], count: number) => void;
  onClose: () => void;
}

/**
 * 範囲カードの追加・編集モーダル。開くたびに key を変えてマウントし直す前提。
 */
export function RangeCardDialog({ mode, initialSet, initialCount, onSubmit, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(() => (setSize(initialSet) > 0 ? formatCardSet(initialSet) : ''));
  const [draft, setDraft] = useState<number[]>(() => [...initialSet]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [count, setCount] = useState(initialCount);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // showModal は先頭のボタンにフォーカスするので、記法の入力欄に移す
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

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
  const canSubmit = draftSize > 0 && parseError === null;
  const submit = () => {
    if (!canSubmit) return;
    onSubmit([...draft], count);
  };

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="range-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        // 背景 (dialog 要素そのもの) のクリックで閉じる
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <form
        method="dialog"
        className="modal-body"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="modal-head">
          <h2 id="range-dialog-title">{mode === 'add' ? '範囲カードを追加' : '範囲カードを編集'}</h2>
          <button type="button" className="icon-btn" onClick={() => ref.current?.close()} aria-label="閉じる">✕</button>
        </div>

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
            ref={inputRef}
            aria-invalid={parseError !== null}
          />
        </label>
        <p className={parseError ? 'error small status-line' : 'muted small status-line'}>
          {parseError ?? (draftSize > 0 ? `${formatCardSet(draft)} — ${draftSize} 種類のどれか 1 枚として扱う` : 'カードを選んでください')}
        </p>

        <div className="table-wrap">
          <SetPicker set={draft} onChange={onPick} />
        </div>
        <div className="picker-actions">
          <button type="button" className="ghost small-btn" onClick={() => onPick(emptySet())}>選択をクリア</button>
          <button type="button" className="ghost small-btn" onClick={() => onPick(fullSet())}>全て選択</button>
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

        <div className="modal-foot">
          <div className="stepper" role="group" aria-label="枚数">
            <button type="button" onClick={() => setCount(Math.max(1, count - 1))} disabled={count <= 1} aria-label="1枚減らす">−</button>
            <span className="stepper-value">{count} 枚</span>
            <button type="button" onClick={() => setCount(Math.min(MAX_COPIES, count + 1))} aria-label="1枚増やす">＋</button>
          </div>
          <span className="spacer" />
          <button type="button" className="ghost" onClick={() => ref.current?.close()}>キャンセル</button>
          <button type="submit" className="primary" disabled={!canSubmit}>
            {mode === 'add' ? 'デッキに追加' : '保存'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
