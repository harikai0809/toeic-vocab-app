// CSVの読み書きと取り込み
(function () {
  const TV = (globalThis.TV = globalThis.TV || {});
  const WORD_COLS = ['no', 'word', 'pos', 'meaning', 'phrase', 'phrase_ja', 'derivatives', 'synonyms', 'note'];
  const ALL_WORD_COLS = [...WORD_COLS, 'ipa'];
  const REC_COLS = ['box', 'due', 'correct', 'wrong', 'streak', 'last_reviewed', 'history'];
  const ALIAS = {
    番号: 'no', 'no.': 'no', 単語: 'word', 英単語: 'word', 品詞: 'pos', 意味: 'meaning', フレーズ: 'phrase',
    フレーズ訳: 'phrase_ja', 派生語: 'derivatives', 類義語: 'synonyms', メモ: 'note', 発音記号: 'ipa',
  };
  const DAYS_MARK = '#days'; // 日別ログを入れる特別な行（連続学習日数の復元用）

  function parse(text) {
    const s = text.replace(/^﻿/, '');
    const head = s.slice(0, s.search(/[\r\n]|$/));
    const sep = head.includes('\t') && !head.includes(',') ? '\t' : ',';
    const rows = [];
    let row = [], cell = '', quoted = false, line = 1, start = 1;
    const endRow = () => {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push({ line: start, cells: row });
      row = [];
      cell = '';
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\n') line++;
      if (quoted) {
        if (c !== '"') cell += c;
        else if (s[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (c === '"' && cell === '') quoted = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') { endRow(); start = line; }
      else if (c !== '\r') cell += c;
    }
    endRow();
    return rows;
  }

  const quote = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const stringify = (rows) => '﻿' + rows.map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';

  // ExcelのCSV（Shift_JIS）も読めるようにする
  function decode(buffer) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      return new TextDecoder('shift_jis').decode(buffer);
    }
  }

  const toInt = (v) => {
    const n = parseInt(String(v || '').normalize('NFKC').replace(/,/g, ''), 10);
    return Number.isFinite(n) ? n : null;
  };

  function readRecord(get) {
    const box = toInt(get('box'));
    if (!box || box < 1 || box > 5) return null;
    const last = TV.parseDate(get('last_reviewed'));
    return {
      box,
      due: TV.parseDate(get('due')) || TV.today(),
      ok: Math.max(0, toInt(get('correct')) || 0),
      ng: Math.max(0, toInt(get('wrong')) || 0),
      streak: Math.max(0, toInt(get('streak')) || 0),
      last,
      hist: get('history').split(/\s+/).filter((h) => /^\d{8}[cq][o?x]$/.test(h)),
    };
  }

  // → { items:[{line, fields, rec}], days, skipped:[行番号], error }
  function readWords(text) {
    const rows = parse(text);
    const out = { items: [], days: {}, skipped: [], error: null };
    if (!rows.length) return { ...out, error: 'ファイルが空です。' };

    let cols = rows[0].cells.map((c) => {
      const k = c.trim().toLowerCase();
      return ALIAS[k] || k;
    });
    if (cols.includes('word')) rows.shift();
    else if (/^\s*\d+\s*$/.test(rows[0].cells[0].normalize('NFKC'))) cols = WORD_COLS; // 見出し行なし
    else return { ...out, error: '1行目に見出し（no,word,pos,meaning,…）が見つかりません。' };

    for (const { line, cells } of rows) {
      const get = (name) => (cells[cols.indexOf(name)] ?? '').trim();
      if (cells.some((c) => c.trim() === DAYS_MARK)) {
        for (const m of get('note').matchAll(/(\d{4}-\d{2}-\d{2})=(\d+)\/(\d+)/g)) out.days[m[1]] = { count: +m[2], fresh: +m[3] };
        continue;
      }
      if (!get('word')) { out.skipped.push(line); continue; }
      const fields = {};
      for (const c of ALL_WORD_COLS) if (get(c) !== '') fields[c] = c === 'no' ? toInt(get(c)) : get(c);
      out.items.push({ line, fields, rec: readRecord(get) });
    }
    return out;
  }

  const emptyWord = () => ({ no: null, word: '', ipa: '', pos: '', meaning: '', phrase: '', phrase_ja: '', derivatives: '', synonyms: '', note: '' });

  // 取り込むとどうなるかを計算する（この時点では保存しない）
  function plan(state, data, { dropSamples }) {
    const base = dropSamples ? state.words.filter((w) => !w.sample) : state.words;
    const words = base.map((w) => ({ ...w }));
    const kept = new Set(words.map((w) => w.id));
    const records = Object.fromEntries(Object.entries(state.records).filter(([id]) => kept.has(id)));
    const byWord = new Map();
    for (const w of words) {
      const k = TV.lc(w.word);
      byWord.set(k, [...(byWord.get(k) || []), w]);
    }
    const claimed = new Set();
    let added = 0, updated = 0;

    for (const { fields, rec } of data.items) {
      const cand = (byWord.get(TV.lc(fields.word)) || []).filter((w) => !claimed.has(w.id));
      const target =
        cand.find((w) => fields.no != null && w.no === fields.no) ||
        cand.find((w) => fields.pos && w.pos && TV.samePos(w.pos, fields.pos)) ||
        cand.find((w) => !fields.pos || !w.pos);
      let w;
      if (target) {
        w = Object.assign(target, fields); // 空欄の列は fields に無いので、既存の値が残る
        updated++;
      } else {
        w = { id: TV.newId(), ...emptyWord(), ...fields };
        words.push(w);
        added++;
      }
      claimed.add(w.id);
      // 学習記録は、最後に学習した日が新しいほうを残す
      if (rec && (!records[w.id] || (rec.last || '') > (records[w.id].last || ''))) records[w.id] = rec;
    }

    const days = { ...state.days };
    for (const [d, v] of Object.entries(data.days)) {
      const cur = days[d] || { count: 0, fresh: 0 };
      days[d] = { ...cur, count: Math.max(cur.count, v.count), fresh: Math.max(cur.fresh, v.fresh) };
    }

    const seen = new Map();
    for (const w of words) if (w.no != null) seen.set(w.no, (seen.get(w.no) || 0) + 1);
    const dupNos = [...seen].filter(([, n]) => n > 1).map(([no]) => no).sort((a, b) => a - b);
    return { words, records, days, added, updated, dupNos, skipped: data.skipped };
  }

  // 内蔵の単語集を加える。同じ単語がすでにあれば、内容も学習記録もそのまま残す
  function mergeBuiltin(words, records, builtinCSV) {
    const items = readWords(builtinCSV).items.map((i) => i.fields);
    const have = new Map(words.map((w) => [TV.lc(w.word), w]));
    const out = [], used = new Set();
    let added = 0;
    for (const f of items) {
      const w = have.get(TV.lc(f.word));
      if (!w) {
        out.push({ id: TV.newId(), ...emptyWord(), ...f });
        added++;
      } else if (w.sample) {
        const { sample, ...rest } = w; // サンプルは単語集の内容に置き換える（記録は id でつながったまま）
        out.push({ ...rest, ...f });
        used.add(w.id);
      }
    }
    // 単語集にないサンプルは、学習済みのものだけを番号なしで残す
    const kept = words.filter((w) => !used.has(w.id) && (!w.sample || records[w.id])).map((w) => {
      if (!w.sample) return w;
      const { sample, ...rest } = w;
      return { ...rest, no: null };
    });
    return { words: [...kept, ...out], added };
  }
  // 自動で加えてよい状態か：サンプルだけ、または内蔵の単語集をすでに使っている（自分の単語だけの人には勝手に足さない）
  function wantsBuiltin(words, builtinCSV) {
    if (!words.length) return false;
    if (words.every((w) => w.sample)) return true;
    const phrases = new Set(readWords(builtinCSV).items.map((i) => i.fields.phrase));
    return words.some((w) => !w.sample && w.phrase && phrases.has(w.phrase));
  }

  function exportCSV(state, withRecords) {
    const cols = withRecords ? [...ALL_WORD_COLS, ...REC_COLS] : ALL_WORD_COLS;
    const rows = [cols];
    const sorted = state.words.slice().sort((a, b) => (a.no ?? Infinity) - (b.no ?? Infinity) || 0);
    for (const w of sorted) {
      const row = ALL_WORD_COLS.map((c) => w[c]);
      if (withRecords) {
        const r = state.records[w.id];
        row.push(...(r ? [r.box, r.due, r.ok, r.ng, r.streak, r.last, (r.hist || []).join(' ')] : REC_COLS.map(() => '')));
      }
      rows.push(row);
    }
    if (withRecords && Object.keys(state.days).length) {
      const row = cols.map(() => '');
      row[0] = DAYS_MARK;
      row[cols.indexOf('note')] = Object.keys(state.days).sort().map((d) => `${d}=${state.days[d].count}/${state.days[d].fresh || 0}`).join(' ');
      rows.push(row);
    }
    return stringify(rows);
  }

  TV.csv = { WORD_COLS, ALL_WORD_COLS, parse, stringify, decode, readWords, plan, mergeBuiltin, wantsBuiltin, exportCSV, emptyWord };
})();
