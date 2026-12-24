// 間隔反復（Leitnerの5段階の箱）
(function () {
  const TV = (globalThis.TV = globalThis.TV || {});
  const INTERVAL = { 1: 0, 2: 1, 3: 3, 4: 7, 5: 21 }; // 箱 → 次の復習までの日数
  const MASTERED_BOX = 4; // この箱以上を「覚えた」とする
  const FIRST_GOOD_BOX = 4; // 初めての単語にカードで「わかった」
  const QUIZ_MAX_BOX = 3; // 4択の正解だけで上がれる上限
  const HISTORY_MAX = 20;

  const blank = () => ({ box: 0, due: null, ok: 0, ng: 0, streak: 0, last: null, hist: [] });

  // result: 'good' | 'fuzzy' | 'bad'   source: 'card' | 'quiz'
  function grade(prev, result, source, today) {
    const r = { ...blank(), ...prev };
    r.hist = [...(r.hist || []), today.replace(/-/g, '') + (source === 'quiz' ? 'q' : 'c') + { good: 'o', fuzzy: '?', bad: 'x' }[result]].slice(-HISTORY_MAX);
    r.last = today;

    const moveTo = (box) => {
      r.box = box;
      r.due = TV.addDays(today, INTERVAL[box]);
    };

    if (result === 'bad') {
      r.ng++;
      r.streak = 0;
      moveTo(1);
      return r;
    }
    if (result === 'fuzzy') {
      r.streak = 0;
      moveTo(2);
      return r;
    }

    r.ok++;
    r.streak++;
    if (r.box === 0) {
      moveTo(source === 'quiz' ? QUIZ_MAX_BOX : FIRST_GOOD_BOX);
    } else if (r.due <= today) {
      // 復習日より前の正解では箱を上げない（同じ日に連打しても「覚えた」にしない）
      if (source === 'card') moveTo(Math.min(5, r.box + 1));
      else moveTo(Math.max(r.box, Math.min(QUIZ_MAX_BOX, r.box + 1)));
      // 箱3以上の4択正解は、箱を上げずに次の復習日だけを先へ送る（上げるのはカードの「わかった」だけ）
    }
    return r;
  }

  const isNew = (r) => !r || !r.box;
  const isDue = (r, today) => !isNew(r) && r.due <= today;
  const isMastered = (r) => !isNew(r) && r.box >= MASTERED_BOX;
  const isWeak = (r) => !isNew(r) && r.box <= 2;

  // 小さいほど先に出す：復習日が来た語 → 苦手 → 未学習 → その他 → 今日すでに解いた語
  function rank(r, today) {
    if (isDue(r, today)) return 0;
    if (isNew(r)) return 2;
    if (r.last === today) return 4;
    return isWeak(r) ? 1 : 3;
  }
  function prioritize(words, records, today) {
    return TV.shuffle(words).sort((a, b) => {
      const ra = records[a.id], rb = records[b.id];
      return rank(ra, today) - rank(rb, today) || (ra?.box || 0) - (rb?.box || 0);
    });
  }

  // クイズの出題：最近出していない単語から選ぶ。seen は 単語id → 最後に出題した時刻
  // 約3割は復習（復習日が来た語・苦手な語）を先に回すが、直近5回分に出した語は復習でも選ばない
  const REVIEW_SHARE = 0.3, REVIEW_GAP = 5;
  function quizOrder(words, records, seen, today, count) {
    const sorted = TV.shuffle(words).sort((a, b) => (seen[a.id] || 0) - (seen[b.id] || 0));
    const needs = (w) => isDue(records[w.id], today) || isWeak(records[w.id]);
    const old = sorted.slice(0, Math.max(count, sorted.length - REVIEW_GAP * count));
    const review = old.filter(needs).slice(0, Math.round(count * REVIEW_SHARE));
    const picked = new Set(review);
    const rest = sorted.filter((w) => !picked.has(w)).slice(0, count - review.length);
    return TV.shuffle([...review, ...rest]);
  }

  // 「今日の学習」：復習日が来た語をすべて（弱い箱から）＋未学習を1日の上限まで番号順に
  function todayQueue(state, today) {
    const due = [], fresh = [];
    for (const w of state.words) {
      const r = state.records[w.id];
      if (isNew(r)) fresh.push(w);
      else if (isDue(r, today)) due.push(w);
    }
    due.sort((a, b) => state.records[a.id].box - state.records[b.id].box || (state.records[a.id].due < state.records[b.id].due ? -1 : 1));
    fresh.sort((a, b) => (a.no ?? Infinity) - (b.no ?? Infinity) || 0);
    const day = state.days[today] || {};
    const quota = Math.max(0, state.settings.newPerDay + (day.bonus || 0) - (day.fresh || 0)); // bonus は「あと10語」で増やした分
    return { due, fresh: fresh.slice(0, quota) };
  }

  function streakDays(days, today) {
    let d = days[today]?.count ? today : TV.addDays(today, -1);
    let n = 0;
    while (days[d]?.count) {
      n++;
      d = TV.addDays(d, -1);
    }
    return n;
  }

  // 連続学習クエスト：7日続くごとに♦️を1個。日別の記録から毎回計算するので、途切れても獲得済みの分は減らない
  const QUEST_DAYS = 7;
  function quest(days, today) {
    let diamonds = 0, run = 0, prev = null;
    for (const d of Object.keys(days).filter((k) => days[k]?.count).sort()) {
      run = prev && TV.addDays(prev, 1) === d ? run + 1 : 1;
      if (run % QUEST_DAYS === 0) diamonds++;
      prev = d;
    }
    const streak = streakDays(days, today);
    const studied = !!days[today]?.count;
    const won = studied && streak > 0 && streak % QUEST_DAYS === 0; // 今日で7日分に届いた
    return { diamonds, won, studied, filled: won ? QUEST_DAYS : streak % QUEST_DAYS, goal: QUEST_DAYS };
  }

  // 直近 n 日の日別記録（古い順）。学習しなかった日は0で埋める
  function recent(days, today, n) {
    return Array.from({ length: n }, (_, i) => {
      const date = TV.addDays(today, i - n + 1);
      return { date, count: days[date]?.count || 0, fresh: days[date]?.fresh || 0 };
    });
  }
  // 今日の目標：残り（復習日が来た語＋今日の新しい語）と、今日すませた語数
  function goal(state, today) {
    const q = todayQueue(state, today);
    const day = state.days[today] || {};
    const done = (day.fresh || 0) + (day.review || 0);
    const left = q.due.length + q.fresh.length;
    return { due: q.due.length, fresh: q.fresh.length, done, left, total: done + left, complete: !left && done > 0 };
  }

  function summarize(words, records) {
    const s = { total: words.length, mastered: 0, learning: 0, fresh: 0 };
    for (const w of words) {
      const r = records[w.id];
      if (isNew(r)) s.fresh++;
      else if (isMastered(r)) s.mastered++;
      else s.learning++;
    }
    s.rate = s.total ? s.mastered / s.total : 0;
    return s;
  }

  function byRange(words, records) {
    const groups = new Map();
    for (const w of words) {
      const key = w.no > 0 ? Math.floor((w.no - 1) / 100) : Infinity;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(w);
    }
    return [...groups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([k, list]) => ({
        from: k === Infinity ? null : k * 100 + 1,
        to: k === Infinity ? null : k * 100 + 100,
        ...summarize(list, records),
      }));
  }

  TV.srs = { INTERVAL, blank, grade, isNew, isDue, isMastered, isWeak, prioritize, quizOrder, todayQueue, streakDays, quest, recent, goal, summarize, byRange };
})();
