// 共通の小さな関数
(function () {
  const TV = (globalThis.TV = globalThis.TV || {});

  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // 日付はすべて端末の現地時間の "YYYY-MM-DD" で扱う
  TV.today = () => fmt(new Date());
  TV.addDays = (ymd, n) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return fmt(new Date(y, m - 1, d + n));
  };
  // 表計算ソフトが書き換えた "2026/1/5" も読めるようにする
  TV.parseDate = (s) => {
    const m = /^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s || '');
    return m ? `${m[1]}-${pad(+m[2])}-${pad(+m[3])}` : null;
  };

  TV.esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  TV.shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  // 単語番号は0001のように4桁で表示する
  TV.no = (n) => (n == null ? '' : String(n).padStart(4, '0'));

  TV.newId = () => 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

  const POS = [
    ['動', /^(動|v(erb|t|i)?\.?$|自動|他動)/i],
    ['名', /^(名|n(oun)?\.?$)/i],
    ['形', /^(形|a(dj(ective)?)?\.?$)/i],
    ['副', /^(副|adv(erb)?\.?$)/i],
    ['前', /^(前|prep(osition)?\.?$)/i],
    ['接', /^(接|conj(unction)?\.?$)/i],
  ];
  // "名・動" や "動詞" などの表記ゆれを ["名","動"] の形にそろえる
  TV.posKeys = (pos) => {
    const keys = [];
    for (const part of String(pos || '').normalize('NFKC').split(/[・,、/\s]+/)) {
      if (!part) continue;
      const hit = POS.find(([, re]) => re.test(part));
      const key = hit ? hit[0] : part;
      if (!keys.includes(key)) keys.push(key);
    }
    return keys;
  };
  TV.samePos = (a, b) => {
    const kb = TV.posKeys(b);
    return TV.posKeys(a).some((k) => kb.includes(k));
  };

  // "decision(名)決定|decisive(形)決定的な" → [{word,pos,meaning}, ...]
  TV.parseForms = (text) =>
    String(text || '')
      .split(/[|｜\n]/)
      .map((raw) => {
        const s = raw.trim();
        if (!s) return null;
        const m = /^[A-Za-z0-9À-ɏ\s'’.\-/&]+/.exec(s);
        if (!m || !m[0].trim()) return null;
        const rest = s.slice(m[0].length).trim();
        const p = /^[(（]([^)）]*)[)）]\s*([\s\S]*)$/.exec(rest);
        return { word: m[0].trim(), pos: p ? p[1].trim() : '', meaning: (p ? p[2] : rest).trim() };
      })
      .filter(Boolean);

  TV.lc = (s) => String(s || '').trim().toLowerCase();
})();
