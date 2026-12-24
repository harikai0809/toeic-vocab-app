// tests/index.html をブラウザで開くと実行される（保存データには触れない）
const { srs, csv, quiz } = TV;
const results = [];
const eq = (a, b, m = '') => {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${m} 期待値 ${y} 実際 ${x}`);
};
const ok = (v, m) => { if (!v) throw new Error(m || '条件を満たしていない'); };
const test = (name, fn) => {
  try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, err: e.message }); }
};
const D = '2026-12-30';
const W = (o) => ({ id: o.word, ...csv.emptyWord(), ...o });
const newState = (words = [], records = {}, days = {}) => ({ words, records, days, settings: { newPerDay: 50 } });

test('日付：年をまたいで足せる', () => eq(TV.addDays(D, 7), '2027-01-06'));
test('初めての単語：わかった→箱4（7日後）、4択正解→箱3（3日後）', () => {
  const a = srs.grade(null, 'good', 'card', D), b = srs.grade(null, 'good', 'quiz', D);
  eq([a.box, a.due], [4, '2027-01-06']); eq([b.box, b.due], [3, '2027-01-02']);
});
test('わからない→箱1（今日）、あやしい→箱2（明日）', () => {
  const r = { ...srs.blank(), box: 5, due: D };
  const a = srs.grade(r, 'bad', 'card', D), b = srs.grade(r, 'fuzzy', 'card', D);
  eq([a.box, a.due, a.ng], [1, D, 1]); eq([b.box, b.due], [2, '2026-12-31']);
});
test('間違えたあと同じ日に何度正解しても、箱2より上がらない', () => {
  let r = srs.grade(null, 'bad', 'card', D);
  for (let i = 0; i < 5; i++) r = srs.grade(r, 'good', 'card', D);
  eq([r.box, r.due], [2, '2026-12-31']);
});
test('復習日ごとに正解すると箱1→5へ進み、以後は21日間隔', () => {
  let r = srs.grade(null, 'bad', 'card', D), day = D; const boxes = [];
  for (let i = 0; i < 5; i++) { day = r.due; r = srs.grade(r, 'good', 'card', day); boxes.push(r.box); }
  eq(boxes, [2, 3, 4, 5, 5]); eq(r.due, TV.addDays(day, 21));
});
test('4択の正解だけでは「覚えた」にならないが、復習日は先へ進む', () => {
  let r = { ...srs.blank(), box: 3, due: D };
  r = srs.grade(r, 'good', 'quiz', D);
  eq([r.box, r.due, srs.isMastered(r)], [3, TV.addDays(D, 3), false]);
  r = srs.grade({ ...srs.blank(), box: 4, due: D }, 'good', 'quiz', D);
  eq([r.box, r.due], [4, TV.addDays(D, 7)]);
  r = srs.grade({ ...srs.blank(), box: 3, due: TV.addDays(D, 2) }, 'good', 'quiz', D);
  eq(r.due, TV.addDays(D, 2), '復習日より前の正解では動かない');
});
test('今日の目標：すませた語数と残りを数え、「あと10語」で新しい単語が増える', () => {
  const words = Array.from({ length: 30 }, (_, i) => W({ word: 'g' + i, no: i + 1 }));
  const st = newState(words, { g0: { box: 2, due: D }, g1: { box: 3, due: D } }, { [D]: { count: 9, fresh: 5, review: 2 } });
  st.settings.newPerDay = 5;
  eq(srs.goal(st, D), { due: 2, fresh: 0, done: 7, left: 2, total: 9, complete: false });
  st.days[D].bonus = 10;
  eq(srs.goal(st, D).fresh, 10);
  eq(srs.goal(newState(words.slice(0, 2), { g0: { box: 4, due: '2099-01-01' }, g1: { box: 4, due: '2099-01-01' } }, { [D]: { count: 2, fresh: 2 } }), D).complete, true);
  eq(srs.recent({ [D]: { count: 4, fresh: 1 } }, D, 3).map((d) => d.count), [0, 0, 4]);
});
test('今日の学習：復習を弱い箱から出し、新規は上限まで番号順', () => {
  const words = [W({ word: 'a', no: 9 }), W({ word: 'b', no: 2 }), W({ word: 'c' }), W({ word: 'd' }), W({ word: 'e' })];
  const st = newState(words, { c: { box: 4, due: D }, d: { box: 1, due: D }, e: { box: 4, due: '2027-01-01' } }, { [D]: { count: 1, fresh: 49 } });
  const q = srs.todayQueue(st, D);
  eq(q.due.map((w) => w.id), ['d', 'c']); eq(q.fresh.map((w) => w.id), ['b']);
});
test('連続学習日数：今日まだでも昨日まで続いていれば途切れない', () => {
  const c = { count: 1 };
  eq(srs.streakDays({ '2026-12-28': c, '2026-12-29': c }, D), 2);
  eq(srs.streakDays({ '2026-12-28': c }, D), 0);
});
test('7日連続クエスト：7日ごとに♦️1個、途切れても獲得分は残る', () => {
  const run = (from, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [TV.addDays(from, i), { count: 1 }]));
  const q = (days) => { const r = srs.quest(days, D); return [r.diamonds, r.filled, r.won]; };
  const back = (n) => TV.addDays(D, -n);
  eq(q({}), [0, 0, false]);
  eq(q(run(back(5), 6)), [0, 6, false]);
  eq(q(run(back(6), 7)), [1, 7, true]);
  eq(q(run(back(7), 7)), [1, 0, false]); // 昨日達成、今日はまだ
  eq(q(run(back(7), 8)), [1, 1, false]);
  eq(q(run(back(13), 14)), [2, 7, true]);
  eq(q({ ...run(back(20), 7), ...run(back(1), 2) }), [1, 2, false]); // 途切れたあと
  eq(q({ ...run(back(9), 3), ...run(back(5), 4) }), [0, 0, false]); // 3日＋4日は合算しない
});
test('内蔵の単語集：1200語を読め、番号と単語に重複がない', () => {
  const { items, skipped } = csv.readWords(TV.BUILTIN_CSV);
  eq([items.length, skipped.length, new Set(items.map((i) => TV.lc(i.fields.word))).size], [1200, 0, 1200]);
  ok(items.every((i, n) => i.fields.no === n + 1 && i.fields.meaning && i.fields.phrase), '番号・意味・例文');
});
test('内蔵の単語集：サンプルだけの端末は1200語になり、学習記録が残る', () => {
  const words = TV.sampleWords();
  const id = (t) => words.find((w) => w.word === t).id;
  const rec = { [id('negotiate')]: { box: 4 }, [id('budget')]: { box: 1 } };
  ok(csv.wantsBuiltin(words, TV.BUILTIN_CSV));
  const r = csv.mergeBuiltin(words, rec, TV.BUILTIN_CSV).words;
  const n = r.filter((w) => w.word === 'negotiate');
  eq([r.length, n.length, n[0].id, n[0].note !== 'サンプル'], [1201, 1, id('negotiate'), true]);
  eq(r.filter((w) => w.no == null).map((w) => w.word), ['budget']);
  ok(!r.some((w) => w.sample));
});
test('内蔵の単語集：足りない単語だけを加え、編集した内容は変えない。自分の単語だけなら自動で足さない', () => {
  const first = csv.readWords(TV.BUILTIN_CSV).items.slice(0, 800).map((i) => W(i.fields));
  first[0].meaning = '自分の訳';
  ok(csv.wantsBuiltin(first, TV.BUILTIN_CSV));
  const r = csv.mergeBuiltin(first, {}, TV.BUILTIN_CSV);
  eq([r.added, r.words.length, r.words[0].meaning], [400, 1200, '自分の訳']);
  ok(!csv.wantsBuiltin([W({ word: 'negotiate', phrase: 'my own phrase' })], TV.BUILTIN_CSV));
  ok(!csv.wantsBuiltin([], TV.BUILTIN_CSV));
});
test('クイズの出題：同じ単語は5回以上あけ、全単語を回り、復習は約3割', () => {
  const words = Array.from({ length: 100 }, (_, i) => W({ word: 'w' + i }));
  const rec = Object.fromEntries(words.slice(0, 20).map((w) => [w.id, { box: 3, due: D }])); // 4択の正解では復習日が動かない語
  const seen = {}, rounds = [];
  for (let round = 1; round <= 12; round++) {
    const q = srs.quizOrder(words, rec, seen, D, 10);
    eq(q.length, 10);
    for (const w of q) seen[w.id] = round;
    rounds.push(q.map((w) => w.id));
  }
  for (let i = 0; i + 5 <= rounds.length; i++) eq(new Set(rounds.slice(i, i + 5).flat()).size, 50, `${i + 1}回目からの5回に重複`);
  eq(new Set(rounds.flat()).size, 100, '12回で100語すべて');
  eq(rounds[0].filter((id) => rec[id]).length, 3, '復習は3語');
  eq(srs.quizOrder(words.slice(0, 4), rec, {}, D, 10).length, 4);
  // 単語が少ない範囲では、復習の語でも順番どおりに回す
  const few = words.slice(0, 20), s2 = {}, r2 = [];
  for (let round = 1; round <= 4; round++) {
    const q = srs.quizOrder(few, rec, s2, D, 10);
    for (const w of q) s2[w.id] = round;
    r2.push(q.map((w) => w.id));
  }
  eq([new Set([...r2[0], ...r2[1]]).size, new Set([...r2[2], ...r2[3]]).size], [20, 20]);
});
test('番号：4桁で表示する', () => {
  eq([TV.no(1), TV.no(800), TV.no(12345), TV.no(null)], ['0001', '0800', '12345', '']);
});
test('100語ごとの区切り：100番は1–100、101番は101–200', () => {
  eq(srs.byRange([W({ word: 'a', no: 100 }), W({ word: 'b', no: 101 }), W({ word: 'c' })], {}).map((r) => [r.from, r.total]), [[1, 1], [101, 1], [null, 1]]);
});
test('CSV：引用符・カンマ・改行を含む値を往復できる', () => {
  const rows = [['a,b', 'c"d', 'e\nf'], ['', ' x ', 'あ']];
  eq(csv.parse(csv.stringify(rows)).map((r) => r.cells), rows);
});
test('CSV：空欄・列不足・日本語見出し・見出しなしを読める', () => {
  eq(csv.readWords('番号,単語,意味\n1,tidy,\n2,lamp').items.map((i) => i.fields), [{ no: 1, word: 'tidy' }, { no: 2, word: 'lamp' }]);
  eq(csv.readWords('3,tidy,形,きれいな').items[0].fields, { no: 3, word: 'tidy', pos: '形', meaning: 'きれいな' });
  eq(csv.readWords('no,word\n1,\n2,x').skipped, [2]);
  ok(csv.readWords('foo,bar\n1,2').error);
});
test('CSV：Shift_JISを読める', () => eq(csv.decode(new Uint8Array([0x93, 0xae]).buffer), '動'));
test('取り込み：更新しても学習記録が残り、空欄で既存の値を消さない', () => {
  const st = newState([W({ word: 'Tidy', no: 1, meaning: '旧', note: 'メモ' })], { Tidy: { box: 4, due: D, last: D } });
  const p = csv.plan(st, csv.readWords('no,word,meaning,note\n1,tidy,新,\n2,lamp,ランプ,'), {});
  eq([p.added, p.updated, p.words[0].meaning, p.words[0].note, p.records.Tidy.box], [1, 1, '新', 'メモ', 4]);
  eq(st.words[0].meaning, '旧', '確認段階で元データを変えない');
});
test('取り込み：同じつづりで品詞が違う語は別の単語になる', () => {
  const p = csv.plan(newState(), csv.readWords('no,word,pos,meaning\n1,object,名,物\n2,object,動,反対する'), {});
  eq([p.added, p.words.length], [2, 2]);
  const again = csv.plan(newState(p.words), csv.readWords('no,word,pos,meaning\n2,object,動,反対する\n1,object,名,物体'), {});
  eq([again.added, again.words.map((w) => w.meaning)], [0, ['物体', '反対する']]);
});
test('取り込み：番号の重複を知らせる・サンプルを消せる', () => {
  const st = newState([W({ word: 's', no: 1, sample: true })]);
  const d = csv.readWords('no,word\n1,a\n1,b');
  eq(csv.plan(st, d, { dropSamples: true }).dupNos, [1]); eq(csv.plan(st, d, { dropSamples: true }).words.length, 2);
});
test('バックアップ：学習記録と日別ログを完全に復元できる', () => {
  let r = srs.grade(null, 'bad', 'card', D); r = srs.grade(r, 'good', 'quiz', D);
  const st = newState([W({ word: 'tidy', no: 1, ipa: 'ˈtaɪdi', derivatives: 'tidily(副)きちんと' })], { tidy: r }, { [D]: { count: 2, fresh: 1 } });
  const p = csv.plan(newState(), csv.readWords(csv.exportCSV(st, true)), {});
  eq(p.records[p.words[0].id], r); eq(p.days, st.days); eq(p.words[0].ipa, 'ˈtaɪdi');
});
test('バックアップ：古い記録で新しい記録を上書きしない', () => {
  const w = W({ word: 'tidy', no: 1 });
  const old = csv.exportCSV(newState([w], { tidy: { ...srs.blank(), box: 1, due: '2026-12-01', last: '2026-12-01' } }), true);
  eq(csv.plan(newState([w], { tidy: { ...srs.blank(), box: 4, due: D, last: D } }), csv.readWords(old), {}).records.tidy.box, 4);
});
test('派生語の書式：全角かっこ・品詞なし・熟語', () => {
  eq(TV.parseForms('carry out（動）実行する| buy 買う|quick(形)速い(動作が)'), [
    { word: 'carry out', pos: '動', meaning: '実行する' }, { word: 'buy', pos: '', meaning: '買う' }, { word: 'quick', pos: '形', meaning: '速い(動作が)' }]);
});
test('品詞の表記ゆれ', () => { ok(TV.samePos('動詞', 'v.')); ok(TV.samePos('名・動', '動')); ok(!TV.samePos('名', '形')); ok(!TV.samePos('', '')); });

const sample = TV.sampleWords();
test('クイズ：全形式で正解が1つ、選択肢4つ、重複なし（各200回）', () => {
  for (const type of Object.keys(quiz.TYPES)) for (let i = 0; i < 200; i++) {
    const w = sample[i % sample.length];
    if (!quiz.usable(w, type)) continue;
    const q = quiz.make(w, type, sample);
    eq(q.options.filter((o) => o.correct).length, 1, type);
    eq(new Set(q.options.map((o) => o.label.toLowerCase())).size, 4, `${type} ${w.word}`);
  }
});
test('クイズ：類義語や同じ訳の語は不正解の選択肢に入らない', () => {
  const all = [W({ word: 'buy', pos: '動', meaning: '買う', synonyms: 'purchase(動)購入する' }), W({ word: 'purchase', pos: '動', meaning: '購入する' }),
    W({ word: 'get', pos: '動', meaning: '得る、買う' }), W({ word: 'run', pos: '動', meaning: '走る' }), W({ word: 'eat', pos: '動', meaning: '食べる' })];
  for (let i = 0; i < 50; i++) eq(quiz.make(all[0], 'ja2en', all).options.map((o) => o.label).sort(), ['buy', 'eat', 'run']);
});
test('クイズ：同じ品詞が足りるなら、選択肢はすべて同じ品詞', () => {
  const all = [...'abcd'].map((c) => W({ word: 'v' + c, pos: '動', meaning: '動' + c })).concat([...'abcd'].map((c) => W({ word: 'n' + c, pos: '名', meaning: '名' + c })));
  for (let i = 0; i < 50; i++) ok(quiz.make(all[0], 'ja2en', all).options.every((o) => o.label[0] === 'v'));
});
test('派生語クイズ：同じ品詞の派生語が2つあっても正解は1つ', () => {
  const w = sample.find((x) => x.word === 'negotiate');
  for (let i = 0; i < 200; i++) {
    const q = quiz.make(w, 'deriv', sample), labels = q.options.map((o) => o.label);
    if (q.ask.startsWith('名詞形')) ok(!(labels.includes('negotiation') && labels.includes('negotiator')), labels.join());
  }
});
test('派生語・類義語が空欄の単語は出題対象から外れる', () => {
  const w = W({ word: 'lamp', meaning: 'ランプ' });
  eq([quiz.usable(w, 'deriv'), quiz.usable(w, 'syn'), quiz.usable(w, 'en2ja')], [false, false, true]);
});

test('発音：自然な声を優先し、効果音の声を避け、なければ米国英語で代用する', () => {
  const V = (name, lang) => ({ name, lang, voiceURI: name });
  const list = [V('Albert', 'en-US'), V('Samantha', 'en-US'), V('Google US English', 'en-US'), V('Microsoft Aria Online (Natural)', 'en-US'), V('Daniel', 'en-GB'), V('Daniel (拡張)', 'en_GB')];
  const names = (a) => TV.speech.voicesFor(a, list).map((v) => v.name);
  eq(names('en-US'), ['Microsoft Aria Online (Natural)', 'Google US English', 'Samantha']);
  eq(names('en-GB'), ['Daniel (拡張)', 'Daniel']);
  eq(names('en-CA')[0], 'Microsoft Aria Online (Natural)');
});

test('発音：文字列から決まった音声ファイル名を求める', () => {
  eq(TV.speech.audioKey('a'), 'af63dc4c8601');
  eq(TV.speech.audioKey('  Look  forward to '), TV.speech.audioKey('look forward to'));
  eq(TV.speech.audioUrl('zzqx', 'en-US'), null);
  eq(TV.speech.audioUrl('negotiate', 'en-AU'), null);
  eq(TV.speech.audioUrl('Negotiate', 'en-GB'), `audio/gb/${TV.speech.audioKey('negotiate')}.mp3`);
});

const ng = results.filter((r) => !r.ok);
document.title = document.getElementById('sum').textContent = ng.length ? `${ng.length}件失敗 / ${results.length}件` : `${results.length}件すべて成功`;
document.getElementById('out').innerHTML = results.map((r) => `<li style="color:${r.ok ? 'green' : 'crimson'}">${r.ok ? '○' : '×'} ${TV.esc(r.name)}${r.err ? `<br>${TV.esc(r.err)}` : ''}</li>`).join('');
