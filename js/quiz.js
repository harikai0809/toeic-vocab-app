// クイズの問題づくり
(function () {
  const TV = (globalThis.TV = globalThis.TV || {});
  const TYPES = {
    en2ja: { name: '英語 → 意味', hint: '英単語を見て意味を選ぶ' },
    ja2en: { name: '意味 → 英語', hint: '意味を見て英単語を選ぶ' },
    listen: { name: 'リスニング', hint: '音声だけを聞いて意味を選ぶ' },
    deriv: { name: '派生語', hint: '名詞形・形容詞形などを選ぶ' },
    syn: { name: '類義語', hint: '同じ意味の語を選ぶ' },
  };
  const FORM = { 名: '名詞形', 動: '動詞形', 形: '形容詞形', 副: '副詞形' };
  const isRelated = (type) => type === 'deriv' || type === 'syn';

  const cleanSense = (s) => s.normalize('NFKC').replace(/[（(〔\[].*?[）)〕\]]/g, '').replace(/[〜～~…\s]/g, '');
  const senses = (m) => String(m || '').split(/[,、，;；/／・]/).map(cleanSense).filter(Boolean);
  const shareSense = (a, b) => {
    const sb = senses(b);
    return senses(a).some((x) => sb.includes(x));
  };
  // 正解が2つになってしまう組み合わせ（類義語どうし・同じ訳）
  function tooClose(a, b) {
    const synA = TV.parseForms(a.synonyms).map((f) => TV.lc(f.word));
    const synB = TV.parseForms(b.synonyms).map((f) => TV.lc(f.word));
    return TV.lc(a.word) === TV.lc(b.word) || synA.includes(TV.lc(b.word)) || synB.includes(TV.lc(a.word)) ||
      synA.some((s) => synB.includes(s)) || shareSense(a.meaning, b.meaning);
  }

  // groups の先頭から順に、重複しない候補を n 個集める
  function take(n, used, ...groups) {
    const out = [];
    for (const g of groups)
      for (const x of TV.shuffle(g)) {
        if (out.length >= n) return out;
        const k = TV.lc(x.label);
        if (!k || used.has(k)) continue;
        used.add(k);
        out.push(x);
      }
    return out;
  }

  function usable(word, type) {
    if (type === 'deriv') return TV.parseForms(word.derivatives).some((f) => TV.lc(f.word) !== TV.lc(word.word));
    if (type === 'syn') return TV.parseForms(word.synonyms).some((f) => TV.lc(f.word) !== TV.lc(word.word));
    return !!word.meaning;
  }

  function finish(q, answer, others) {
    if (!others.length) return null;
    q.options = TV.shuffle([{ ...answer, correct: true }, ...others]);
    return q;
  }

  function make(word, type, all) {
    const q = { id: word.id, type };

    if (type === 'deriv') {
      const forms = TV.parseForms(word.derivatives).filter((f) => TV.lc(f.word) !== TV.lc(word.word));
      const ans = TV.shuffle(forms)[0];
      if (!ans) return null;
      const key = TV.posKeys(ans.pos).find((k) => FORM[k]);
      q.prompt = word.word;
      q.ask = key ? `${FORM[key]}はどれ？` : '派生語はどれ？';
      const family = new Set([word.word, ...forms.map((f) => f.word)].map(TV.lc));
      // 同じ語の別の品詞形を優先する（つづりの似た選択肢になり、品詞の区別が問われる）
      const siblings = key ? [word, ...forms].filter((f) => f.pos && !TV.posKeys(f.pos).includes(key)).map((f) => ({ label: f.word })) : [];
      const valid = new Set(forms.filter((f) => !key || !f.pos || TV.posKeys(f.pos).includes(key)).map((f) => TV.lc(f.word)));
      const outside = all.filter((w) => w.id !== word.id).flatMap((w) => TV.parseForms(w.derivatives)).filter((f) => !family.has(TV.lc(f.word)));
      const others = take(3, new Set([...valid, TV.lc(ans.word)]), siblings,
        outside.filter((f) => key && TV.posKeys(f.pos).includes(key)).map((f) => ({ label: f.word })),
        outside.map((f) => ({ label: f.word })),
        all.filter((w) => !family.has(TV.lc(w.word))).map((w) => ({ label: w.word })));
      q.speak = ans.word;
      return finish(q, { label: ans.word }, others);
    }

    if (type === 'syn') {
      const syns = TV.parseForms(word.synonyms).filter((f) => TV.lc(f.word) !== TV.lc(word.word));
      const ans = TV.shuffle(syns)[0];
      if (!ans) return null;
      q.prompt = word.word;
      q.ask = '同じ意味の語はどれ？';
      const far = all.filter((w) => w.id !== word.id && !tooClose(word, w));
      const pool = far.flatMap((w) => [
        { label: w.word, pos: w.pos },
        ...TV.parseForms(w.synonyms).filter((f) => !shareSense(f.meaning, word.meaning)).map((f) => ({ label: f.word, pos: f.pos || w.pos })),
      ]);
      const pos = ans.pos || word.pos;
      const used = new Set([word.word, ...syns.map((f) => f.word)].map(TV.lc));
      q.speak = ans.word;
      return finish(q, { label: ans.word }, take(3, used, pool.filter((p) => TV.samePos(p.pos, pos)), pool));
    }

    if (!word.meaning) return null;
    const label = type === 'ja2en' ? (w) => w.word : (w) => w.meaning;
    const far = all.filter((w) => w.id !== word.id && w.meaning && !tooClose(word, w));
    const opt = (list) => list.map((w) => ({ label: label(w) }));
    q.prompt = type === 'ja2en' ? word.meaning : type === 'en2ja' ? word.word : '';
    q.ask = type === 'ja2en' ? '英語はどれ？' : '意味はどれ？';
    q.speak = word.word;
    return finish(q, { label: label(word) }, take(3, new Set([TV.lc(label(word))]), opt(far.filter((w) => TV.samePos(w.pos, word.pos))), opt(far)));
  }

  TV.quiz = { TYPES, isRelated, usable, make };
})();
