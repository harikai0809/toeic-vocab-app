// 端末内（localStorage）への保存
(function () {
  const TV = (globalThis.TV = globalThis.TV || {});
  const PREFIX = 'toeicVocab.';
  const DEFAULT_SETTINGS = {
    accent: 'en-US', voices: {}, rate: 1, autoplay: true, direction: 'en', newPerDay: 50,
    filter: { from: '', to: '', pos: '', weak: false }, quizType: 'en2ja', quizCount: 10,
  };
  const state = { words: [], records: {}, days: {}, settings: { ...DEFAULT_SETTINGS } };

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
    const s = read('settings', {});
    state.settings = { ...DEFAULT_SETTINGS, ...s, filter: { ...DEFAULT_SETTINGS.filter, ...s.filter }, voices: { ...s.voices } };
    if (words) state.words = words;
    else {
      state.words = TV.sampleWords();
      save('words');
    }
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
      if (TV.srs.isNew(state.records[id])) day.fresh++;
      state.records[id] = TV.srs.grade(state.records[id], result, source, today);
    }
    state.days[today] = day;
    save('records', 'days');
  }

  TV.store = { state, load, save, recordAnswer, PREFIX };
})();
