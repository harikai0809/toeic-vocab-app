// 端末内（localStorage）への保存
(function () {
  const TV = (globalThis.TV = globalThis.TV || {});
  const PREFIX = 'toeicVocab.';
  const DEFAULT_SETTINGS = {
    builtin: 0, accent: 'en-US', voices: {}, rate: 1, autoplay: true, direction: 'en', newPerDay: 50,
    filter: { from: '', to: '', pos: '', weak: false }, quizType: 'en2ja', quizCount: 10,
  };
  const state = { words: [], records: {}, days: {}, seen: {}, settings: { ...DEFAULT_SETTINGS } };

  function read(key, fallback) {
    let raw = null;
    try {
      raw = localStorage.getItem(PREFIX + key);
    } catch (e) {
      console.error(e); // 保存が禁止された環境でも画面は表示し、save() の失敗で知らせる
    }
    if (raw == null) return fallback;
    try {
      return JSON.parse(raw) ?? fallback;
    } catch {
      localStorage.setItem(PREFIX + key + '.broken', raw); // 壊れたデータも捨てずに残す
      return fallback;
    }
  }

  function load() {
    const words = read('words', null);
    state.records = read('records', {});
    state.days = read('days', {});
    state.seen = read('seen', {}); // クイズで最後に出題した時刻
    const s = read('settings', {});
    state.settings = { ...DEFAULT_SETTINGS, ...s, filter: { ...DEFAULT_SETTINGS.filter, ...s.filter }, voices: { ...s.voices } };
    state.words = words || TV.sampleWords();
    const pending = TV.BUILTIN_CSV && state.settings.builtin < TV.BUILTIN_VERSION;
    if (pending && TV.csv.wantsBuiltin(state.words, TV.BUILTIN_CSV)) addBuiltin();
    else if (!words) save('words');
  }

  function addBuiltin() {
    const r = TV.csv.mergeBuiltin(state.words, state.records, TV.BUILTIN_CSV);
    state.words = r.words;
    state.settings.builtin = TV.BUILTIN_VERSION;
    save('words', 'settings');
    return r.added;
  }

  // 保存できなければ false（容量不足・プライベートブラウズなど）
  function save(...keys) {
    try {
      for (const k of keys) localStorage.setItem(PREFIX + k, JSON.stringify(state[k]));
      return true;
    } catch (e) {
      console.error(e);
      TV.onSaveError?.();
      return false;
    }
  }

  // 学習結果を1件記録する。updatesSrs=false なら回数だけ数える（派生語・類義語クイズ）
  function recordAnswer(id, result, source, updatesSrs = true) {
    const today = TV.today();
    const day = { count: 0, fresh: 0, ...state.days[today] };
    day.count++;
    if (updatesSrs) {
      const { isNew, isDue, isMastered, grade } = TV.srs;
      const before = state.records[id];
      const after = grade(before, result, source, today);
      if (isNew(before)) day.fresh++;
      else if (isDue(before, today) && !isDue(after, today)) day.review = (day.review || 0) + 1; // 今日の復習を1語すませた
      if (!isMastered(before) && isMastered(after)) day.up = (day.up || 0) + 1; // 新しく「覚えた」になった
      state.records[id] = after;
    }
    state.days[today] = day;
    save('records', 'days');
  }

  TV.store = { state, load, save, addBuiltin, recordAnswer, PREFIX };
})();
