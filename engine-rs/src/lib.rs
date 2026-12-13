//! 計算エンジン (wasm 版)。
//!
//! src/core/evaluate.ts・exact.ts・montecarlo.ts と同じアルゴリズムを Rust で実装したもの。
//! 結果 (役ごとの重みの合計・乱数列) は TS 版とビット単位で一致させている。
//!
//! JS とのやり取り:
//! - `io_ptr()` が指す i32 バッファに入力 (カード種別、タスクの prefix) を書き込んでから呼ぶ
//! - 結果は `counts_ptr()` が指す f64 × 13 に加算される
//! - 進捗はインポート関数 `env.progress(leaves)` で通知する
//!
//! wasm のインスタンスは Worker ごとに 1 つなので、状態はグローバルに持つ。

#![allow(clippy::missing_safety_doc)]

const NUM_CARDS: usize = 52;
const NUM_CATS: usize = 13;
const MAX_HAND: usize = 7;
const IO_LEN: usize = 1 << 16;

const HIGH_CARD: u8 = 0;
const ONE_PAIR: u8 = 1;
const TWO_PAIR: u8 = 2;
const THREE_OF_A_KIND: u8 = 3;
const STRAIGHT: u8 = 4;
const FLUSH: u8 = 5;
const FULL_HOUSE: u8 = 6;
const FOUR_OF_A_KIND: u8 = 7;
const STRAIGHT_FLUSH: u8 = 8;
const ROYAL_FLUSH: u8 = 9;
const FIVE_OF_A_KIND: u8 = 10;
const FLUSH_HOUSE: u8 = 11;
const FLUSH_FIVE: u8 = 12;

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn progress(leaves: f64);
}

// ---------------------------------------------------------------------------
// 表

/// ランクマスク → 最も強いストレートのトップランク (無ければ -1)。A-5 は 3。
static STRAIGHT_TOP: [i8; 1 << 13] = {
    let mut t = [-1i8; 1 << 13];
    let mut m = 0usize;
    while m < (1 << 13) {
        let mut top: i32 = 12;
        while top >= 4 {
            let w = 0x1fusize << (top - 4);
            if m & w == w {
                t[m] = top as i8;
                break;
            }
            top -= 1;
        }
        if t[m] < 0 && (m & 0x100f) == 0x100f {
            t[m] = 3;
        }
        m += 1;
    }
    t
};

/// 各ストレートの構成ランク。index = トップランク (3..12)。
const WINDOWS: [[usize; 5]; 13] = {
    let mut w = [[0usize; 5]; 13];
    w[3] = [12, 0, 1, 2, 3];
    let mut top = 4;
    while top < 13 {
        w[top] = [top - 4, top - 3, top - 2, top - 1, top];
        top += 1;
    }
    w
};

#[inline(always)]
fn pop(x: u32) -> u32 {
    x.count_ones()
}

// ---------------------------------------------------------------------------
// 具体カードだけの手札 (差分更新)

#[derive(Clone)]
struct ConcreteHand {
    card_cnt: [i32; NUM_CARDS],
    rank_cnt: [i32; 13],
    suit_cnt: [i32; 4],
    suit_rank_mask: [u32; 4],
    rank_mask: u32,
    r2: i32,
    r3: i32,
    r4: i32,
    r5: i32,
    c5: i32,
}

impl ConcreteHand {
    const fn new() -> Self {
        ConcreteHand {
            card_cnt: [0; NUM_CARDS],
            rank_cnt: [0; 13],
            suit_cnt: [0; 4],
            suit_rank_mask: [0; 4],
            rank_mask: 0,
            r2: 0,
            r3: 0,
            r4: 0,
            r5: 0,
            c5: 0,
        }
    }

    #[inline(always)]
    fn add(&mut self, id: usize) {
        let s = id / 13;
        let r = id - s * 13;
        let oc = self.card_cnt[id];
        self.card_cnt[id] = oc + 1;
        if oc == 0 {
            self.suit_rank_mask[s] |= 1 << r;
        } else if oc == 4 {
            self.c5 += 1;
        }
        let orc = self.rank_cnt[r];
        self.rank_cnt[r] = orc + 1;
        match orc {
            0 => self.rank_mask |= 1 << r,
            1 => self.r2 += 1,
            2 => self.r3 += 1,
            3 => self.r4 += 1,
            4 => self.r5 += 1,
            _ => {}
        }
        self.suit_cnt[s] += 1;
    }

    #[inline(always)]
    fn remove(&mut self, id: usize) {
        let s = id / 13;
        let r = id - s * 13;
        let nc = self.card_cnt[id] - 1;
        self.card_cnt[id] = nc;
        if nc == 0 {
            self.suit_rank_mask[s] &= !(1 << r);
        } else if nc == 4 {
            self.c5 -= 1;
        }
        let nrc = self.rank_cnt[r] - 1;
        self.rank_cnt[r] = nrc;
        match nrc {
            0 => self.rank_mask &= !(1 << r),
            1 => self.r2 -= 1,
            2 => self.r3 -= 1,
            3 => self.r4 -= 1,
            4 => self.r5 -= 1,
            _ => {}
        }
        self.suit_cnt[s] -= 1;
    }

    fn flush_house(&self, s: usize) -> bool {
        let base = s * 13;
        let mut n2 = 0;
        let mut n3 = 0;
        for r in 0..13 {
            let c = self.card_cnt[base + r];
            if c >= 2 {
                n2 += 1;
                if c >= 3 {
                    n3 += 1;
                }
            }
        }
        n3 >= 1 && n2 >= 2
    }

    #[inline(always)]
    fn evaluate(&self) -> u8 {
        if self.c5 > 0 {
            return FLUSH_FIVE;
        }
        let sc = &self.suit_cnt;
        let flush_suits = (sc[0] >= 5) as u32
            | ((sc[1] >= 5) as u32) << 1
            | ((sc[2] >= 5) as u32) << 2
            | ((sc[3] >= 5) as u32) << 3;
        if flush_suits != 0 {
            for s in 0..4 {
                if flush_suits & (1 << s) != 0 && self.flush_house(s) {
                    return FLUSH_HOUSE;
                }
            }
        }
        if self.r5 > 0 {
            return FIVE_OF_A_KIND;
        }
        if flush_suits != 0 {
            let mut best = -1i8;
            for s in 0..4 {
                if flush_suits & (1 << s) != 0 {
                    let t = STRAIGHT_TOP[self.suit_rank_mask[s] as usize];
                    if t > best {
                        best = t;
                    }
                }
            }
            if best == 12 {
                return ROYAL_FLUSH;
            }
            if best >= 0 {
                return STRAIGHT_FLUSH;
            }
        }
        if self.r4 > 0 {
            return FOUR_OF_A_KIND;
        }
        if self.r3 > 0 && self.r2 >= 2 {
            return FULL_HOUSE;
        }
        if flush_suits != 0 {
            return FLUSH;
        }
        if STRAIGHT_TOP[self.rank_mask as usize] >= 0 {
            return STRAIGHT;
        }
        if self.r3 > 0 {
            return THREE_OF_A_KIND;
        }
        if self.r2 >= 2 {
            return TWO_PAIR;
        }
        if self.r2 > 0 {
            return ONE_PAIR;
        }
        HIGH_CARD
    }
}

// ---------------------------------------------------------------------------
// 範囲カードを含む手札の判定 (二部マッチングの Hall 条件)

struct GeneralEvaluator {
    card_n: [u32; NUM_CARDS],
    rank_n: [u32; 13],
    suit_n: [u32; 4],
}

impl GeneralEvaluator {
    const fn new() -> Self {
        GeneralEvaluator { card_n: [0; NUM_CARDS], rank_n: [0; 13], suit_n: [0; 4] }
    }

    /// hand[p] = 手札 p 枚目の種別 index。types[j].ids がその種別のなれるカード。
    fn evaluate(&mut self, types: &[CardType], hand: &[usize]) -> u8 {
        let card_n = &mut self.card_n;
        *card_n = [0; NUM_CARDS];
        for (p, &j) in hand.iter().enumerate() {
            let bit = 1u32 << p;
            for &id in types[j].ids.iter() {
                card_n[id as usize] |= bit;
            }
        }
        let rank_n = &mut self.rank_n;
        *rank_n = [0; 13];
        for s in 0..4 {
            let mut acc = 0;
            let base = s * 13;
            for r in 0..13 {
                let v = card_n[base + r];
                acc |= v;
                rank_n[r] |= v;
            }
            self.suit_n[s] = acc;
        }
        let card_n = &self.card_n;
        let rank_n = &self.rank_n;

        if card_n.iter().any(|&v| pop(v) >= 5) {
            return FLUSH_FIVE;
        }
        let mut flush_suits = 0u32;
        for s in 0..4 {
            if pop(self.suit_n[s]) >= 5 {
                flush_suits |= 1 << s;
            }
        }
        if flush_suits != 0 {
            for s in 0..4 {
                if flush_suits & (1 << s) != 0 && pair_of_groups(&card_n[s * 13..s * 13 + 13], 3, 2) {
                    return FLUSH_HOUSE;
                }
            }
        }
        if rank_n.iter().any(|&v| pop(v) >= 5) {
            return FIVE_OF_A_KIND;
        }
        if flush_suits != 0 {
            for top in (3..=12).rev() {
                for s in 0..4 {
                    if flush_suits & (1 << s) != 0 && window_feasible(&card_n[s * 13..s * 13 + 13], top) {
                        return if top == 12 { ROYAL_FLUSH } else { STRAIGHT_FLUSH };
                    }
                }
            }
        }
        if rank_n.iter().any(|&v| pop(v) >= 4) {
            return FOUR_OF_A_KIND;
        }
        if pair_of_groups(rank_n, 3, 2) {
            return FULL_HOUSE;
        }
        if flush_suits != 0 {
            return FLUSH;
        }
        for top in (3..=12).rev() {
            if window_feasible(rank_n, top) {
                return STRAIGHT;
            }
        }
        if rank_n.iter().any(|&v| pop(v) >= 3) {
            return THREE_OF_A_KIND;
        }
        if pair_of_groups(rank_n, 2, 2) {
            return TWO_PAIR;
        }
        if rank_n.iter().any(|&v| pop(v) >= 2) {
            return ONE_PAIR;
        }
        HIGH_CARD
    }
}

/// arr[a] から da 枚、arr[b] から db 枚 (a ≠ b) を手札の異なる位置で同時に満たせるか。
#[inline(always)]
fn pair_of_groups(arr: &[u32], da: u32, db: u32) -> bool {
    for a in 0..13 {
        let av = arr[a];
        if pop(av) < da {
            continue;
        }
        for b in 0..13 {
            if b == a {
                continue;
            }
            let bv = arr[b];
            if pop(bv) >= db && pop(av | bv) >= da + db {
                return true;
            }
        }
    }
    false
}

/// トップランク top のストレートを arr[rank] の各グループから 1 枚ずつ異なる位置で取れるか。
#[inline(always)]
fn window_feasible(arr: &[u32], top: usize) -> bool {
    let w = &WINDOWS[top];
    let mut g = [0u32; 5];
    let mut all = 0;
    for i in 0..5 {
        let v = arr[w[i]];
        if v == 0 {
            return false;
        }
        g[i] = v;
        all |= v;
    }
    if pop(all) < 5 {
        return false;
    }
    // Hall の条件: 任意のグループ部分集合 S について |N(S)| >= |S|
    let mut ors = [0u32; 32];
    for m in 1usize..32 {
        let low = m & m.wrapping_neg();
        let v = ors[m ^ low] | g[low.trailing_zeros() as usize];
        ors[m] = v;
        if pop(v) < (m as u32).count_ones() {
            return false;
        }
    }
    true
}

// ---------------------------------------------------------------------------
// カード種別

struct CardType {
    count: u32,
    is_range: bool,
    ids: Vec<u8>,
}

fn binom(n: u32, k: u32) -> f64 {
    if k > n {
        return 0.0;
    }
    let k = k.min(n - k);
    let mut r = 1.0f64;
    for i in 1..=k {
        r = (r * (n - k + i) as f64) / i as f64;
    }
    r.round()
}

// ---------------------------------------------------------------------------
// 厳密計算

const PROGRESS_EVERY: u64 = 1 << 20;

struct Exact {
    n: usize,
    avail: Vec<u32>,
    /// weights[j * (n + 1) + k] = C(types[j].count, k)
    weights: Vec<f64>,
    hand: ConcreteHand,
    general: GeneralEvaluator,
    stack: [usize; MAX_HAND],
    len: usize,
    range_in_hand: u32,
    leaves: u64,
}

impl Exact {
    fn new(types: &[CardType], n: usize) -> Self {
        let t = types.len();
        let mut avail = vec![0u32; t + 1];
        for j in (0..t).rev() {
            avail[j] = avail[j + 1] + types[j].count.min(n as u32);
        }
        let mut weights = vec![0.0; t * (n + 1)];
        for (j, ty) in types.iter().enumerate() {
            for k in 0..=n {
                weights[j * (n + 1) + k] = binom(ty.count, k as u32);
            }
        }
        Exact {
            n,
            avail,
            weights,
            hand: ConcreteHand::new(),
            general: GeneralEvaluator::new(),
            stack: [0; MAX_HAND],
            len: 0,
            range_in_hand: 0,
            leaves: 0,
        }
    }

    #[inline(always)]
    fn push(&mut self, types: &[CardType], j: usize) {
        self.stack[self.len] = j;
        self.len += 1;
        let ty = &types[j];
        if ty.is_range {
            self.range_in_hand += 1;
        } else {
            self.hand.add(ty.ids[0] as usize);
        }
    }

    #[inline(always)]
    fn pop(&mut self, types: &[CardType], j: usize) {
        self.len -= 1;
        let ty = &types[j];
        if ty.is_range {
            self.range_in_hand -= 1;
        } else {
            self.hand.remove(ty.ids[0] as usize);
        }
    }

    #[inline(always)]
    fn leaf(&mut self, types: &[CardType], counts: &mut [f64; NUM_CATS], weight: f64) {
        let cat = if self.range_in_hand > 0 {
            self.general.evaluate(types, &self.stack[..self.len])
        } else {
            self.hand.evaluate()
        };
        counts[cat as usize] += weight;
        self.leaves += 1;
        if self.leaves % PROGRESS_EVERY == 0 {
            unsafe { progress(PROGRESS_EVERY as f64) };
        }
    }

    fn rec(&mut self, types: &[CardType], counts: &mut [f64; NUM_CATS], start: usize, remaining: usize, weight: f64) {
        let n1 = self.n + 1;
        for j in start..types.len() {
            if (self.avail[j] as usize) < remaining {
                return;
            }
            let max_k = (types[j].count as usize).min(remaining);
            for k in 1..=max_k {
                self.push(types, j);
                let w = weight * self.weights[j * n1 + k];
                if k == remaining {
                    self.leaf(types, counts, w);
                } else {
                    self.rec(types, counts, j + 1, remaining - k, w);
                }
            }
            for _ in 0..max_k {
                self.pop(types, j);
            }
        }
    }

    fn run_task(&mut self, types: &[CardType], counts: &mut [f64; NUM_CATS], prefix: &[i32], start: usize) -> f64 {
        self.leaves = 0;
        let n1 = self.n + 1;
        let mut weight = 1.0;
        let mut remaining = self.n;
        for pair in prefix.chunks_exact(2) {
            let (j, k) = (pair[0] as usize, pair[1] as usize);
            for _ in 0..k {
                self.push(types, j);
            }
            weight *= self.weights[j * n1 + k];
            remaining -= k;
        }
        if remaining == 0 {
            self.leaf(types, counts, weight);
        } else {
            self.rec(types, counts, start, remaining, weight);
        }
        for pair in prefix.chunks_exact(2).rev() {
            for _ in 0..pair[1] {
                self.pop(types, pair[0] as usize);
            }
        }
        let unreported = self.leaves % PROGRESS_EVERY;
        if unreported > 0 {
            unsafe { progress(unreported as f64) };
        }
        self.leaves as f64
    }
}

// ---------------------------------------------------------------------------
// モンテカルロ

/// sfc32 (TS 版と同じ乱数列)
struct Rng {
    a: u32,
    b: u32,
    c: u32,
    d: u32,
}

impl Rng {
    fn new(seed: i32) -> Self {
        let mut r = Rng { a: 0x9e3779b9, b: 0x243f6a88, c: 0xb7e15162, d: seed as u32 };
        for _ in 0..16 {
            r.next();
        }
        r
    }

    #[inline(always)]
    fn next(&mut self) -> u32 {
        let t = self.a.wrapping_add(self.b).wrapping_add(self.d);
        self.d = self.d.wrapping_add(1);
        self.a = self.b ^ (self.b >> 9);
        self.b = self.c.wrapping_add(self.c << 3);
        self.c = (self.c << 21) | (self.c >> 11);
        self.c = self.c.wrapping_add(t);
        t
    }

    /// 0..n-1 の一様乱数 (TS 版と同じ浮動小数点の計算)
    #[inline(always)]
    fn int(&mut self, n: usize) -> usize {
        ((self.next() as f64 / 4294967296.0) * n as f64).floor() as usize
    }
}

struct MonteCarlo {
    n: usize,
    phys: Vec<u16>,
    rng: Rng,
    hand: ConcreteHand,
    general: GeneralEvaluator,
    picked: [usize; MAX_HAND],
}

impl MonteCarlo {
    fn new(types: &[CardType], n: usize, seed: i32) -> Self {
        let mut phys = Vec::new();
        for (j, ty) in types.iter().enumerate() {
            for _ in 0..ty.count {
                phys.push(j as u16);
            }
        }
        MonteCarlo {
            n,
            phys,
            rng: Rng::new(seed),
            hand: ConcreteHand::new(),
            general: GeneralEvaluator::new(),
            picked: [0; MAX_HAND],
        }
    }

    fn run(&mut self, types: &[CardType], counts: &mut [f64; NUM_CATS], samples: u64) {
        let n = self.n;
        let total = self.phys.len();
        for _ in 0..samples {
            let mut has_range = false;
            for i in 0..n {
                let j = i + self.rng.int(total - i);
                self.phys.swap(i, j);
                let t = self.phys[i] as usize;
                self.picked[i] = t;
                has_range |= types[t].is_range;
            }
            let cat = if has_range {
                self.general.evaluate(types, &self.picked[..n])
            } else {
                for i in 0..n {
                    self.hand.add(types[self.picked[i]].ids[0] as usize);
                }
                let c = self.hand.evaluate();
                for i in 0..n {
                    self.hand.remove(types[self.picked[i]].ids[0] as usize);
                }
                c
            };
            counts[cat as usize] += 1.0;
        }
    }
}

// ---------------------------------------------------------------------------
// 公開関数

struct State {
    types: Vec<CardType>,
    exact: Option<Exact>,
    mc: Option<MonteCarlo>,
}

static mut IO: [i32; IO_LEN] = [0; IO_LEN];
static mut COUNTS: [f64; NUM_CATS] = [0.0; NUM_CATS];
static mut STATE: State = State { types: Vec::new(), exact: None, mc: None };

#[inline(always)]
fn state() -> &'static mut State {
    unsafe { &mut *(&raw mut STATE) }
}
#[inline(always)]
fn counts() -> &'static mut [f64; NUM_CATS] {
    unsafe { &mut *(&raw mut COUNTS) }
}
#[inline(always)]
fn io() -> &'static [i32; IO_LEN] {
    unsafe { &*(&raw const IO) }
}

#[unsafe(no_mangle)]
pub extern "C" fn io_ptr() -> *mut i32 {
    (&raw mut IO).cast()
}

#[unsafe(no_mangle)]
pub extern "C" fn io_len() -> u32 {
    IO_LEN as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn counts_ptr() -> *mut f64 {
    (&raw mut COUNTS).cast()
}

#[unsafe(no_mangle)]
pub extern "C" fn reset_counts() {
    *counts() = [0.0; NUM_CATS];
}

/// IO = [種別数 T, (枚数, 範囲か, id 数, id...) × T] からカード種別を読み込む。
#[unsafe(no_mangle)]
pub extern "C" fn set_types() {
    let io = io();
    let t = io[0] as usize;
    let mut pos = 1;
    let mut types = Vec::with_capacity(t);
    for _ in 0..t {
        let count = io[pos] as u32;
        let is_range = io[pos + 1] != 0;
        let len = io[pos + 2] as usize;
        let ids = io[pos + 3..pos + 3 + len].iter().map(|&x| x as u8).collect();
        pos += 3 + len;
        types.push(CardType { count, is_range, ids });
    }
    let st = state();
    st.types = types;
    st.exact = None;
    st.mc = None;
}

#[unsafe(no_mangle)]
pub extern "C" fn exact_init(n: u32) {
    let st = state();
    st.exact = Some(Exact::new(&st.types, n as usize));
}

/// IO[0..prefix_len] = タスクの prefix。評価した多重集合の数を返す。
#[unsafe(no_mangle)]
pub extern "C" fn exact_task(prefix_len: u32, start: u32) -> f64 {
    let st = state();
    let prefix = &io()[..prefix_len as usize];
    let ex = st.exact.as_mut().expect("exact_init has not been called");
    ex.run_task(&st.types, counts(), prefix, start as usize)
}

#[unsafe(no_mangle)]
pub extern "C" fn mc_init(n: u32, seed: i32) {
    let st = state();
    st.mc = Some(MonteCarlo::new(&st.types, n as usize, seed));
}

#[unsafe(no_mangle)]
pub extern "C" fn mc_run(samples: f64) {
    let st = state();
    let mc = st.mc.as_mut().expect("mc_init has not been called");
    mc.run(&st.types, counts(), samples as u64);
}
