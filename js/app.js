// 画面と操作
(function () {
  const TV = globalThis.TV;
  const { esc, srs, csv, store, speech, quiz } = TV;
  const { state } = store;
  const $ = (s, root = document) => root.querySelector(s);
  const view = $('#view'), nav = $('#nav');
  const GOAL = 0.95;

  let tab = 'home';
  let card = null; // カード学習の進行状況
  let qz = null; // クイズの進行状況
  let pending = null; // 取り込み前のCSV
  let search = '', shown = 100;

  const set = (patch) => {
    Object.assign(state.settings, patch);
    store.save('settings');
  };
  const wordById = (id) => state.words.find((w) => w.id === id);
  const pct = (x) => Math.floor(x * 100 + 1e-9);

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 3500);
  }
  TV.onSaveError = () => toast('保存できませんでした。端末の空き容量と、ブラウザの保存設定（プライベートブラウズなど）を確認してください。');

  const ICON = {
    home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
    cards: '<rect x="4" y="7" width="12" height="14" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v12"/>',
    quiz: '<path d="M4 6h2M4 12h2M4 18h2M10 6h10M10 12h10M10 18h10"/>',
    words: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11"/>',
    settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    sound: '<path d="M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  };
  const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  const soundBtn = (text, label = '発音を聞く') =>
    speech.supported && text ? `<button class="sound" data-act="speak" data-text="${esc(text)}" aria-label="${esc(label)}">${icon('sound')}</button>` : '';

  function render(html, { full = false, keepScroll = false } = {}) {
    view.innerHTML = html;
    document.body.classList.toggle('full', full);
    nav.hidden = full;
    nav.innerHTML = [['home', 'ホーム'], ['quiz', 'クイズ'], ['cards', 'カード'], ['words', '単語'], ['settings', '設定']]
      .map(([k, l]) => `<button data-act="tab" data-tab="${k}" ${tab === k ? 'aria-current="page"' : ''}>${icon(k)}<span>${l}</span></button>`).join('');
    if (!keepScroll) window.scrollTo(0, 0);
  }

  function go(name) {
    tab = name;
    card = qz = null;
    speech.stop();
    ({ home, cards: cardSetup, quiz: quizSetup, words: wordList, settings }[name])();
  }

  // ───── ホーム ─────
  function home() {
    const today = TV.today();
    const s = srs.summarize(state.words, state.records);
    const g = srs.goal(state, today);
    const weak = state.words.filter((w) => srs.isWeak(state.records[w.id])).length;
    const need = Math.max(0, Math.ceil(GOAL * s.total - 1e-9) - s.mastered);
    const streak = srs.streakDays(state.days, today);
    const tq = todayQuiz();

    render(`
      <header class="top"><h1>英単語マスター</h1><p class="streak ${streak ? 'on' : ''}"><b>${streak}</b>日連続</p></header>
      ${goalCard(g, today)}
      ${dailyWord(today)}
      ${questCard(today)}
      ${historyCard(today)}
      <section>
        <div class="row"><h2>定着率</h2><p class="rate"><b>${pct(s.rate)}</b>%</p></div>
        <div class="goalbar" role="img" aria-label="定着率${pct(s.rate)}%、目標95%"><i style="width:${s.rate * 100}%"></i><em><span>目標95%</span></em></div>
        <p class="legend"><span class="k m">覚えた ${s.mastered}</span><span class="k l">学習中 ${s.learning}</span><span class="k f">未学習 ${s.fresh}</span></p>
        <p class="sub">${s.total ? (need ? `目標まであと${need}語。` : '目標を達成しています。') : ''}カードで「わかった」を押すと「覚えた」に進みます。</p>
      </section>
      <section>
        <h2>番号ごとの定着率</h2>
        <div class="ranges">${srs.byRange(state.words, state.records).map((r) => `
          <button data-act="range" data-from="${r.from ?? ''}" data-to="${r.to ?? ''}" ${r.from ? '' : 'disabled'}
            aria-label="${r.from ? `${TV.no(r.from)}〜${TV.no(r.to)}番` : '番号なし'} 定着率${pct(r.rate)}%">
            <span class="rname">${r.from ? `${TV.no(r.from)}–${TV.no(r.to)}` : '番号なし'}</span>
            <span class="stack"><i class="m" style="flex-grow:${r.mastered}"></i><i class="l" style="flex-grow:${r.learning}"></i><i class="f" style="flex-grow:${r.fresh}"></i></span>
            <span class="rpct">${pct(r.rate)}%</span><span class="rnum">${r.mastered}/${r.total}</span><span class="chev" aria-hidden="true">›</span>
          </button>`).join('') || '<p class="sub">単語がまだありません。</p>'}</div>
        <p class="sub">範囲を押すと、その範囲だけをカードで学習できます。</p>
      </section>
      <div class="dock">
        ${weak ? `<button class="btn two" data-act="start-weak"><span>苦手</span><small>${weak}語</small></button>` : ''}
        ${g.left ? `<button class="btn two" data-act="start-today"><span>カード</span><small>${g.left}語</small></button>` : ''}
        <button class="btn primary two" data-act="quiz-today" ${tq.words.length ? '' : 'disabled'}><span>${tq.today ? '今日のクイズ' : 'クイズ'}</span><small>${tq.words.length}問</small></button>
      </div>`);
  }

  // 進み具合の輪。p は 0〜1
  const ring = (p, inner, label) => {
    const c = 2 * Math.PI * 34;
    return `<div class="ring" role="img" aria-label="${label}"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34"/><circle class="v" cx="40" cy="40" r="34" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(1, p))}"/></svg><p>${inner}</p></div>`;
  };
  function goalCard(g, today) {
    const day = state.days[today] || {};
    const canAdd = !g.fresh && state.settings.newPerDay < 9999 && state.words.some((w) => srs.isNew(state.records[w.id]));
    const title = g.complete ? '今日の目標を達成しました' : g.total ? '今日の目標' : '今日の分はありません';
    return `<section class="box goal ${g.complete ? 'done' : ''}">
        <div class="goalrow">
          ${ring(g.total ? g.done / g.total : 0, g.complete ? '<b>✓</b>' : `<b>${g.left}</b><span>語</span>`, `今日の目標 ${g.total}語中${g.done}語完了`)}
          <div><h2>${title}</h2>
            <p class="sub">${g.complete ? `${g.done}語をすませました。` : `残り：復習 ${g.due}語 ／ 新規 ${g.fresh}語`}</p>
            <p class="sub">今日の回答 ${day.count || 0}回${day.up ? `・覚えた単語 +${day.up}語` : ''}</p></div>
        </div>
        ${canAdd ? '<button class="btn wide" data-act="bonus">新しい単語をあと10語すすめる</button>' : ''}
      </section>`;
  }
  // 今日の一語：日付で決まる1語を、開くたびに目に入るようにする
  function dailyWord(today) {
    const list = state.words.filter((w) => w.meaning);
    if (!list.length) return '';
    const n = [...today].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    const w = list[n % list.length];
    return `<section class="box wotd"><h2>今日の一語</h2>
        <div class="headrow"><div>${enHead(w)}</div>${soundBtn(w.word)}</div>${jaHead(w)}
        ${w.phrase ? `<div class="phrase">${soundBtn(w.phrase, 'フレーズの発音')}<p><span lang="en">${esc(w.phrase)}</span><small>${esc(w.phrase_ja)}</small></p></div>` : ''}
      </section>`;
  }
  // 直近14日の回答数。棒を押すと、その日の内訳を下に表示する
  const dayText = (d, today) => `${d.date === today ? '今日' : `${+d.date.slice(5, 7)}月${+d.date.slice(8)}日`}：回答 ${d.count}回・新しい単語 ${d.fresh}語`;
  function historyCard(today) {
    const h = srs.recent(state.days, today, 14);
    const max = Math.max(10, ...h.map((d) => d.count));
    const sum = (a) => a.reduce((t, d) => t + d.fresh, 0);
    const now = sum(h.slice(7)), prev = sum(h.slice(0, 7));
    return `<section class="box hist"><h2>学習の記録（14日間）</h2>
        <div class="bars">${h.map((d, i) => `<button data-act="day" data-i="${i}" aria-pressed="${i === 13}" aria-label="${dayText(d, today)}"><i style="height:${(d.count / max) * 100}%"></i><span>${i === 13 ? '今日' : +d.date.slice(8)}</span></button>`).join('')}</div>
        <p class="sub" id="dayinfo">${dayText(h[13], today)}</p>
        <p class="sub">この7日間に新しく学んだ単語は<b>${now}語</b>です（その前の7日間は${prev}語）。</p>
      </section>`;
  }

  // ホームからすぐ始めるクイズ：今日の分（復習＋新しい単語）から出す。今日の分が終わっていれば全体から出す
  function todayQuiz() {
    const today = TV.today();
    const type = quiz.isRelated(state.settings.quizType) || (state.settings.quizType === 'listen' && !speech.supported) ? 'en2ja' : state.settings.quizType;
    const q = srs.todayQueue(state, today);
    const mine = [...q.due, ...q.fresh].filter((w) => quiz.usable(w, type));
    const pool = mine.length ? mine : state.words.filter((w) => quiz.usable(w, type));
    return { type, today: mine.length > 0, words: srs.quizOrder(pool, state.records, state.seen, today, state.settings.quizCount) };
  }
  function questCard(today) {
    const q = srs.quest(state.days, today);
    const left = q.goal - q.filled;
    const msg = q.won ? '7日連続を達成しました。明日から次の♦️に挑戦できます。'
      : !q.filled ? `1日1問でも答えると1日分になります。${q.goal}日続けると♦️を1個もらえます。`
      : `あと${left}日で♦️を1個もらえます。${q.studied ? '今日の分は完了です。' : '今日はまだ学習していません。'}`;
    return `<section class="quest">
        <div class="row"><h2>${q.goal}日連続クエスト</h2><p class="gems" aria-label="獲得した♦️ ${q.diamonds}個"><span aria-hidden="true">♦️</span><b>${q.diamonds}</b>個</p></div>
        <ol class="steps" role="img" aria-label="${q.goal}日中${q.filled}日達成">${Array.from({ length: q.goal }, (_, i) => `<li class="${i < q.filled ? 'on' : ''}">${i === q.goal - 1 ? '♦️' : i < q.filled ? '✓' : i + 1}</li>`).join('')}</ol>
        <p class="sub">${msg}</p>
      </section>`;
  }
  // 学習を終えた画面で、今日クエストを達成したことを知らせる
  const questWon = () => {
    const q = srs.quest(state.days, TV.today());
    return q.won ? `<section class="won"><span aria-hidden="true">♦️</span><p><b>${q.goal}日連続を達成しました</b>今日、♦️を1個獲得しました（合計${q.diamonds}個）。</p></section>` : '';
  };

  // ───── 出題範囲 ─────
  function filtered() {
    const f = state.settings.filter;
    const from = f.from === '' ? -Infinity : +f.from, to = f.to === '' ? Infinity : +f.to;
    const limited = f.from !== '' || f.to !== '';
    return state.words.filter((w) =>
      (!limited || (w.no != null && w.no >= from && w.no <= to)) &&
      (!f.pos || TV.posKeys(w.pos).includes(f.pos)) &&
      (!f.weak || srs.isWeak(state.records[w.id])));
  }
  function filterForm() {
    const f = state.settings.filter;
    const poses = [...new Set(state.words.flatMap((w) => TV.posKeys(w.pos)))];
    if (f.pos && !poses.includes(f.pos)) poses.push(f.pos);
    return `
      <fieldset class="filter"><legend>出題範囲</legend>
        <div class="nums"><label>開始番号<input type="number" inputmode="numeric" min="1" data-filter="from" value="${esc(f.from)}" placeholder="最初"></label><span>〜</span>
        <label>終了番号<input type="number" inputmode="numeric" min="1" data-filter="to" value="${esc(f.to)}" placeholder="最後"></label></div>
        <label>品詞<select data-filter="pos"><option value="">すべて</option>${poses.map((p) => `<option ${p === f.pos ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" data-filter="weak" ${f.weak ? 'checked' : ''}><span>苦手な単語だけ<small>最近「わからない」「あやしい」だった単語</small></span></label>
      </fieldset>`;
  }
  const seg = (name, value, options) =>
    `<div class="seg" role="group">${options.map(([v, l]) => `<button data-act="seg" data-name="${name}" data-value="${v}" aria-pressed="${String(v) === String(value)}">${l}</button>`).join('')}</div>`;
  const DIRS = [['en', '英語 → 意味'], ['ja', '意味 → 英語']];

  // ───── カード ─────
  function cardSetup() {
    render(`
      <header class="top"><h1>カード</h1></header>
      <section><h2>めくる方向</h2>${seg('direction', state.settings.direction, DIRS)}</section>
      <section>${filterForm()}</section>
      <div class="dock"><button class="btn primary" id="go" data-act="start-cards"></button></div>`);
    updateCount();
  }
  function quizPool() {
    return filtered().filter((w) => quiz.usable(w, state.settings.quizType));
  }
  function updateCount() {
    const b = $('#go');
    if (!b) return;
    const n = tab === 'quiz' ? quizPool().length : filtered().length;
    b.disabled = !n;
    b.textContent = !n ? '該当する単語がありません' : tab === 'quiz' ? `${Math.min(n, state.settings.quizCount)}問はじめる` : `${n}語ではじめる`;
  }

  function startCards(words) {
    if (!words.length) return;
    card = { queue: words.map((w) => w.id), total: words.length, flipped: false, first: {}, undo: null };
    cardView();
  }

  const formList = (title, text) => {
    const forms = TV.parseForms(text);
    if (!forms.length) return '';
    return `<div class="forms"><h3>${title}</h3><ul>${forms.map((f) => `<li>${soundBtn(f.word, `${f.word}の発音`)}<span><b lang="en">${esc(f.word)}</b>${f.pos ? `<i class="pos">${esc(f.pos)}</i>` : ''} ${esc(f.meaning)}</span></li>`).join('')}</ul></div>`;
  };
  const details = (w) => `
    ${w.phrase ? `<div class="phrase">${soundBtn(w.phrase, 'フレーズの発音')}<p><span lang="en">${esc(w.phrase)}</span><small>${esc(w.phrase_ja)}</small></p></div>` : ''}
    ${formList('派生語', w.derivatives)}${formList('類義語', w.synonyms)}
    ${w.note ? `<p class="memo">${esc(w.note)}</p>` : ''}`;
  const enHead = (w) => `<p class="word" lang="en">${esc(w.word)}</p><p class="ipa">${w.ipa ? `/${esc(w.ipa)}/` : ''}</p>`;
  const jaHead = (w) => `<p class="meaning">${w.pos ? `<i class="pos">${esc(w.pos)}</i>` : ''}${esc(w.meaning || '（意味が未入力）')}</p>`;

  function cardView() {
    const w = wordById(card.queue[0]);
    if (!w) return cardResult();
    const en = state.settings.direction === 'en';
    const done = card.total - new Set(card.queue).size;
    card.flipped = false;
    render(`
      <header class="bar"><button class="ghost" data-act="quit">やめる</button>
        <div class="prog" role="img" aria-label="${card.total}語中${done}語完了"><i style="width:${(done / card.total) * 100}%"></i></div><span>${done}/${card.total}</span>
        <button class="ghost" data-act="undo" ${card.undo ? '' : 'disabled'}>戻す</button></header>
      <div class="stage"><div class="card" id="card">
        <div class="face front"><span class="no">${TV.no(w.no)}</span>${en ? enHead(w) + soundBtn(w.word) : jaHead(w)}</div>
        <div class="face back" inert><span class="no">${TV.no(w.no)}</span>
          <div class="headrow"><div>${enHead(w)}</div>${soundBtn(w.word)}</div>${jaHead(w)}${details(w)}</div>
        <span class="stamp" id="stamp"></span>
      </div></div>
      <div class="dock" id="grades"><button class="btn primary" data-act="flip">裏返す</button></div>`, { full: true });
    bindSwipe($('#card'));
    if (en && state.settings.autoplay) speech.speak(w.word);
  }

  function flip() {
    if (!card) return;
    card.flipped = !card.flipped;
    const el = $('#card'), back = $('.back', el), front = $('.front', el);
    el.classList.toggle('flipped', card.flipped);
    back.inert = !card.flipped;
    front.inert = card.flipped;
    // 裏面が長いときは縦スクロールを優先し、上スワイプは使わない
    el.classList.toggle('scrolls', card.flipped && back.scrollHeight > back.clientHeight + 1);
    // 一度答えを見たら、表に戻しても評価ボタンは残す
    if (card.flipped) {
      $('#grades').innerHTML = `
        <button class="btn bad" data-act="grade" data-g="bad"><span>わからない</span><small>すぐ再出題</small></button>
        <button class="btn fuzzy" data-act="grade" data-g="fuzzy"><span>あやしい</span><small>明日</small></button>
        <button class="btn good" data-act="grade" data-g="good"><span>わかった</span><small>${goodLabel()}</small></button>`;
      if (state.settings.direction === 'ja' && state.settings.autoplay) speech.speak(wordById(card.queue[0])?.word);
    }
  }
  function goodLabel() {
    const today = TV.today();
    const due = srs.grade(state.records[card.queue[0]], 'good', 'card', today).due;
    const days = Math.round((new Date(due) - new Date(today)) / 864e5);
    return days <= 0 ? '今日' : days === 1 ? '明日' : `${days}日後`;
  }

  function gradeCard(g) {
    if (!card?.queue.length || !$('[data-act="grade"]')) return;
    const id = card.queue[0], today = TV.today();
    card.undo = {
      id, rec: state.records[id], day: state.days[today], today,
      queue: card.queue.slice(), first: { ...card.first },
    };
    store.recordAnswer(id, g, 'card');
    card.first[id] ??= g;
    card.queue.shift();
    if (g === 'bad') card.queue.splice(Math.min(4, card.queue.length), 0, id); // 数枚あとに再出題
    cardView();
  }
  function undo() {
    const u = card?.undo;
    if (!u) return;
    if (u.rec) state.records[u.id] = u.rec;
    else delete state.records[u.id];
    if (u.day) state.days[u.today] = u.day;
    else delete state.days[u.today];
    store.save('records', 'days');
    Object.assign(card, { queue: u.queue, first: u.first, undo: null });
    cardView();
  }

  function bindSwipe(el) {
    let start = null, g = null, dragged = false;
    const stamp = $('#stamp');
    const LABEL = { good: 'わかった', fuzzy: 'あやしい', bad: 'わからない' };
    const reset = () => {
      start = g = null;
      el.style.transform = '';
      el.classList.remove('drag');
      stamp.className = 'stamp';
    };
    el.addEventListener('pointerdown', (e) => {
      dragged = false;
      if (e.button === 0 && e.isPrimary) start = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener('pointermove', (e) => {
      if (!start || !card?.flipped) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!dragged) {
        if (Math.hypot(dx, dy) < 10) return;
        dragged = true;
        el.setPointerCapture(e.pointerId);
        el.classList.add('drag');
      }
      const up = -dy > Math.abs(dx) && !el.classList.contains('scrolls');
      el.style.transform = `translate(${dx}px, ${Math.min(0, up ? dy : 0)}px) rotate(${dx / 30}deg)`;
      g = up ? (dy < -80 ? 'fuzzy' : null) : dx > 80 ? 'good' : dx < -80 ? 'bad' : null;
      stamp.className = 'stamp' + (g ? ` on ${g}` : '');
      stamp.textContent = g ? LABEL[g] : '';
    });
    el.addEventListener('pointerup', () => {
      const result = g;
      reset();
      if (result) gradeCard(result);
    });
    el.addEventListener('pointercancel', reset);
    el.addEventListener('click', (e) => {
      if (dragged) {
        dragged = false;
        e.stopPropagation();
      } else if (!e.target.closest('button')) flip();
    });
  }

  function cardResult() {
    const vals = Object.values(card.first);
    const count = (g) => vals.filter((v) => v === g).length;
    const missed = Object.keys(card.first).filter((id) => card.first[id] !== 'good').map(wordById).filter(Boolean);
    card.missed = missed;
    render(`
      <header class="top"><h1>おつかれさまでした</h1></header>
      ${questWon()}${goalNote()}
      <section class="tally"><p class="good"><b>${count('good')}</b>わかった</p><p class="fuzzy"><b>${count('fuzzy')}</b>あやしい</p><p class="bad"><b>${count('bad')}</b>わからない</p></section>
      ${missedList('あやしい・わからなかった単語', missed)}
      <div class="dock">${missed.length ? `<button class="btn two" data-act="redo-cards"><span>やり直す</span><small>${missed.length}語</small></button>` : ''}<button class="btn primary" data-act="tab" data-tab="home">ホームへ</button></div>`, { full: true });
  }
  const goalNote = () => {
    const g = srs.goal(state, TV.today());
    return g.complete ? '<section class="box"><p><b>今日の目標を達成しました。</b></p></section>' : g.left ? `<p class="sub">今日の目標まで残り${g.left}語</p>` : '';
  };
  const missedList = (title, words) => words.length
    ? `<section><h2>${title}</h2><ul class="missed">${words.map((w) => `<li>${soundBtn(w.word, `${w.word}の発音`)}<b lang="en">${esc(w.word)}</b><span>${esc(w.meaning)}</span></li>`).join('')}</ul></section>` : '';

  // ───── クイズ ─────
  function quizSetup() {
    const s = state.settings;
    if (!speech.supported && s.quizType === 'listen') s.quizType = 'en2ja';
    render(`
      <header class="top"><h1>クイズ</h1></header>
      <section><h2>形式</h2><div class="types">${Object.entries(quiz.TYPES).map(([k, t]) => `
        <button data-act="seg" data-name="quizType" data-value="${k}" aria-pressed="${k === s.quizType}" ${k === 'listen' && !speech.supported ? 'disabled' : ''}><b>${t.name}</b><small>${t.hint}</small></button>`).join('')}</div></section>
      <section><h2>出題数</h2>${seg('quizCount', s.quizCount, [[10, '10問'], [20, '20問'], [50, '50問']])}</section>
      <section>${filterForm()}</section>
      <div class="dock"><button class="btn primary" id="go" data-act="start-quiz"></button></div>`);
    updateCount();
  }

  // more は「次の問題」用に、続きの単語を選び直す関数（なければ続きは出さない）
  function startQuiz(words, type, more = null) {
    const items = words.map((w) => ({ id: w.id, retry: false }));
    qz = { type, items, total: items.length, asked: 0, right: 0, wrong: [], q: null, picked: null, more };
    nextQuestion();
  }
  function nextQuestion() {
    for (;;) {
      qz.item = qz.items.shift();
      if (!qz.item) return quizResult();
      const w = wordById(qz.item.id);
      qz.q = w && quiz.make(w, qz.type, state.words);
      if (qz.q) break;
      if (!qz.item.retry) qz.total--; // 選択肢を作れない単語は飛ばす
    }
    if (!qz.item.retry) qz.asked++;
    qz.picked = null;
    quizView();
    if (qz.type === 'listen' || (qz.type === 'en2ja' && state.settings.autoplay)) speech.speak(qz.q.speak);
  }
  function quizView() {
    const { q, picked, item } = qz;
    const w = wordById(q.id);
    const answered = picked !== null;
    const ok = answered && q.options[picked].correct;
    render(`
      <header class="bar"><button class="ghost" data-act="quit">やめる</button>
        <div class="prog" role="img" aria-label="${qz.total}問中${qz.asked}問目"><i style="width:${((qz.asked - (answered ? 0 : 1)) / qz.total) * 100}%"></i></div>
        <span>${item.retry ? '再出題' : `${qz.asked}/${qz.total}`}</span></header>
      <section class="question ${answered ? 'small' : ''}">
        ${qz.type === 'listen' && !answered
          ? `<button class="listen" data-act="speak" data-text="${esc(q.speak)}" aria-label="もう一度聞く">${icon('sound')}</button>`
          : `<p class="${qz.type === 'ja2en' ? 'meaning' : 'word'}" ${qz.type === 'ja2en' ? '' : 'lang="en"'}>${esc(q.prompt || w.word)}</p>${qz.type === 'ja2en' && !answered ? '' : soundBtn(w.word)}`}
        <p class="ask">${q.ask}</p>
      </section>
      <div class="options">${q.options.map((o, i) => {
        const cls = !answered ? '' : o.correct ? 'right' : i === picked ? 'wrong' : 'dim';
        return `<button class="${cls}" data-act="pick" data-i="${i}" ${answered ? 'disabled' : ''}><i>${cls === 'right' ? '○' : cls === 'wrong' ? '×' : i + 1}</i><span>${esc(o.label)}</span></button>`;
      }).join('')}</div>
      ${answered ? `<section class="explain"><h2 class="${ok ? 'good' : 'bad'}" role="status">${ok ? '正解' : '不正解'}</h2>
        <div class="headrow"><div>${enHead(w)}</div>${soundBtn(w.word)}</div>${jaHead(w)}${details(w)}</section>
        <div class="dock"><button class="btn primary" data-act="next">${qz.items.length ? '次の問題' : '結果を見る'}</button></div>` : ''}`, { full: true });
    if (answered) $('[data-act="next"]').focus({ preventScroll: true });
  }
  function pick(i) {
    if (!qz?.q || qz.picked !== null || !qz.q.options[i]) return;
    qz.picked = i;
    const { q, item } = qz;
    const ok = !!q.options[i].correct;
    store.recordAnswer(q.id, ok ? 'good' : 'bad', 'quiz', !quiz.isRelated(qz.type));
    state.seen[q.id] = Date.now();
    store.save('seen');
    if (!item.retry) {
      if (ok) qz.right++;
      else qz.wrong.push(q.id);
    }
    if (!ok) qz.items.splice(Math.min(3, qz.items.length), 0, { id: q.id, retry: true });
    navigator.vibrate?.(ok ? 12 : [24, 50, 24]); // 対応している端末では、手応えで正誤を伝える
    quizView();
    if (state.settings.autoplay && qz.type !== 'en2ja' && qz.type !== 'listen') speech.speak(q.speak);
  }
  function quizResult() {
    if (!qz.total) {
      toast('4択を作るには、意味の違う単語がもう少し必要です。');
      return go('quiz');
    }
    qz.q = null;
    const missed = qz.wrong.map(wordById).filter(Boolean);
    const rate = qz.right / qz.total;
    qz.next = qz.more?.() || [];
    const g = srs.goal(state, TV.today());
    render(`
      <header class="top"><h1>クイズの結果</h1><button class="ghost" data-act="tab" data-tab="home">ホームへ</button></header>
      ${questWon()}
      <section class="box score">
        ${ring(rate, `<b>${pct(rate)}</b><span>%</span>`, `正答率${pct(rate)}%`)}
        <div><h2>${rate === 1 ? '全問正解です' : rate >= 0.8 ? 'よくできました' : '間違いを確認しましょう'}</h2>
          <p class="sub">${qz.total}問中${qz.right}問正解</p>
          <p class="sub">${g.complete ? '今日の目標を達成しました。' : g.left ? `今日の目標まで残り${g.left}語` : ''}</p></div>
      </section>
      ${missedList('間違えた単語', missed)}
      <div class="dock">${missed.length ? `<button class="btn two" data-act="redo-quiz"><span>やり直す</span><small>間違えた${missed.length}語</small></button>` : ''}
        ${qz.next.length ? `<button class="btn primary" data-act="quiz-more">次の${qz.next.length}問へ</button>` : '<button class="btn primary" data-act="tab" data-tab="home">ホームへ</button>'}</div>`, { full: true });
  }

  // ───── 単語一覧 ─────
  const boxLabel = (r) => (srs.isNew(r) ? '未学習' : srs.isMastered(r) ? '覚えた' : srs.isWeak(r) ? '苦手' : '学習中');
  const boxClass = (r) => (srs.isNew(r) ? 'f' : srs.isMastered(r) ? 'm' : srs.isWeak(r) ? 'w' : 'l');
  function rows() {
    const k = TV.lc(search);
    const hit = state.words
      .filter((w) => !k || TV.lc(w.word).includes(k) || w.meaning.includes(search.trim()) || (/^\d+$/.test(k) && w.no === +k))
      .sort((a, b) => (a.no ?? Infinity) - (b.no ?? Infinity) || 0);
    return `<p class="sub">${hit.length}語</p><ul class="wlist">${hit.slice(0, shown).map((w) => `
      <li><button data-act="edit" data-id="${w.id}"><span class="no">${TV.no(w.no) || '–'}</span><span class="wm"><b lang="en">${esc(w.word)}</b><small>${esc(w.meaning)}</small></span><span class="chip ${boxClass(state.records[w.id])}">${boxLabel(state.records[w.id])}</span></button></li>`).join('')}</ul>
      ${hit.length > shown ? '<button class="btn wide" data-act="more">さらに100語を表示</button>' : ''}`;
  }
  function wordList() {
    render(`
      <header class="top"><h1>単語</h1></header>
      <section class="tools"><button class="btn" data-act="import">CSVを取り込む</button><button class="btn" data-act="export-menu">書き出す</button></section>
      ${TV.BUILTIN_CSV && state.settings.builtin < TV.BUILTIN_VERSION ? '<button class="btn wide" data-act="add-builtin">内蔵の単語集を追加</button>' : ''}
      <input type="search" id="search" placeholder="単語・意味・番号で検索" aria-label="単語を検索" value="${esc(search)}">
      <div id="rows">${rows()}</div>
      <div class="dock"><button class="btn primary" data-act="edit" data-id="">単語を追加</button></div>`);
  }
  function exportMenu() {
    render(`
      <header class="top"><h1>書き出す</h1></header>
      <section><h2>バックアップ</h2><p class="sub">単語と学習記録をまとめて保存します。「CSVを取り込む」で読み込むと、別の端末でも復元できます。</p><button class="btn wide" data-act="export" data-kind="full">単語＋学習記録のCSV</button></section>
      <section><h2>単語だけ</h2><p class="sub">表計算ソフトで編集するときに使います。</p><button class="btn wide" data-act="export" data-kind="words">単語だけのCSV</button></section>
      <section><h2>入力用のひな形</h2><p class="sub">列の見出しと記入例が1行入っています。</p><button class="btn wide" data-act="export" data-kind="template">ひな形のCSV</button></section>
      <div class="dock"><button class="btn" data-act="tab" data-tab="words">戻る</button></div>`);
  }
  function doExport(kind) {
    const text = kind === 'template'
      ? csv.stringify([csv.ALL_WORD_COLS, csv.parse(TV.SAMPLE_CSV)[1].cells])
      : csv.exportCSV(state, kind === 'full');
    const name = { full: 'toeic-backup', words: 'toeic-words', template: 'toeic-template' }[kind];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = `${name}-${TV.today()}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  async function readFile(file) {
    let data;
    try {
      data = csv.readWords(csv.decode(await file.arrayBuffer()));
    } catch (e) {
      console.error(e);
      return toast('ファイルを読み込めませんでした。');
    }
    if (data.error) return toast(data.error);
    if (!data.items.length && !Object.keys(data.days).length) return toast('単語が1件も見つかりませんでした。');
    pending = { data, name: file.name, dropSamples: state.words.some((w) => w.sample) };
    importPreview();
  }
  function importPreview() {
    const p = csv.plan(state, pending.data, pending);
    pending.plan = p;
    const list = (a) => a.slice(0, 15).join('、') + (a.length > 15 ? ` ほか${a.length - 15}件` : '');
    render(`
      <header class="top"><h1>取り込みの確認</h1></header>
      <section><p class="sub">${esc(pending.name)}</p><dl class="plan"><dt>新しく追加</dt><dd>${p.added}語</dd><dt>既存を更新</dt><dd>${p.updated}語</dd><dt>取り込み後の合計</dt><dd>${p.words.length}語</dd></dl>
        <p class="sub">更新する単語の学習記録は残ります。CSVで空欄の項目は、いまの内容をそのまま使います。</p></section>
      ${p.skipped.length ? `<section class="note"><p>wordが空欄のため読み飛ばす行：${list(p.skipped)}行目</p></section>` : ''}
      ${p.dupNos.length ? `<section class="note"><p>同じ番号に複数の単語があります：${list(p.dupNos)}番。このまま取り込めますが、番号の入力ミスがないか確認してください。</p></section>` : ''}
      ${state.words.some((w) => w.sample) ? `<label class="check"><input type="checkbox" id="drop" ${pending.dropSamples ? 'checked' : ''}><span>サンプルの単語を削除する</span></label>` : ''}
      <div class="dock"><button class="btn" data-act="tab" data-tab="words">やめる</button><button class="btn primary" data-act="do-import">取り込む</button></div>`, { full: true });
  }
  function doImport() {
    const { words, records, days, added, updated } = pending.plan;
    const before = { words: state.words, records: state.records, days: state.days };
    Object.assign(state, { words, records, days });
    if (!store.save('words', 'records', 'days')) {
      Object.assign(state, before);
      store.save('words', 'records', 'days');
      return;
    }
    pending = null;
    navigator.storage?.persist?.();
    go('words');
    toast(`${added}語を追加、${updated}語を更新しました。`);
  }

  function editView(id) {
    const w = id ? wordById(id) : csv.emptyWord();
    if (!w) return go('words');
    const r = state.records[id];
    const field = (k, label, attr = '') => `<label>${label}<input name="${k}" value="${esc(w[k])}" autocomplete="off" ${attr}></label>`;
    const en = 'lang="en" autocapitalize="off" spellcheck="false"';
    const area = (k, label, hint, attr = '') => `<label>${label}<small>${hint}</small><textarea name="${k}" rows="3" ${attr}>${esc(String(w[k]).replace(/\s*[|｜]\s*/g, '\n'))}</textarea></label>`;
    render(`
      <header class="top"><h1>${id ? '単語を編集' : '単語を追加'}</h1></header>
      <form id="edit" data-id="${esc(id)}">
        ${field('word', '英単語（必須）', `${en} required`)}${field('meaning', '意味')}
        <div class="two">${field('no', '番号', 'type="number" inputmode="numeric" min="1"')}${field('pos', '品詞', 'list="poslist" placeholder="動"')}</div>
        <datalist id="poslist"><option>動<option>名<option>形<option>副<option>前<option>接</datalist>
        ${field('ipa', '発音記号', en)}${field('phrase', 'フレーズ', en)}${field('phrase_ja', 'フレーズの訳')}
        ${area('derivatives', '派生語', '1行に1語。例：decision(名)決定', en)}${area('synonyms', '類義語', '1行に1語。例：buy(動)買う', en)}${field('note', 'メモ')}
        ${r ? `<p class="sub">箱${r.box} ／ 次の復習 ${r.due} ／ 正解${r.ok}回・不正解${r.ng}回</p>` : ''}
        ${id ? `<button type="button" class="btn danger" data-act="delete" data-id="${esc(id)}">この単語を削除</button>` : ''}
        <div class="dock"><button type="button" class="btn" data-act="tab" data-tab="words">やめる</button><button class="btn primary">保存</button></div>
      </form>`, { full: true });
  }
  function saveEdit(form) {
    const id = form.dataset.id;
    const f = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));
    if (!f.word) return toast('英単語を入力してください。');
    f.no = f.no === '' ? null : parseInt(f.no, 10);
    for (const k of ['derivatives', 'synonyms']) f[k] = f[k].split('\n').map((s) => s.trim()).filter(Boolean).join('|');
    if (id) {
      const w = wordById(id);
      Object.assign(w, f);
      delete w.sample; // 自分で編集した単語はサンプル扱いをやめ、取り込み時に消えないようにする
    } else state.words.push({ id: TV.newId(), ...csv.emptyWord(), ...f });
    if (store.save('words')) toast('保存しました。');
    go('words');
  }
  // 1回目で確認表示に変わり、2回目で実行する
  function confirmTwice(btn, label) {
    if (btn.dataset.armed) return true;
    const old = btn.textContent;
    btn.dataset.armed = '1';
    btn.textContent = label;
    setTimeout(() => {
      delete btn.dataset.armed;
      btn.textContent = old;
    }, 4000);
    return false;
  }

  // ───── 設定 ─────
  function voiceSettings(accent) {
    const voice = speech.voiceFor(accent);
    const name = speech.builtinName(accent);
    const own = speech.usesBuiltin(accent);
    const country = speech.ACCENTS[accent];
    const options = [
      name && `<option value="builtin" ${own ? 'selected' : ''}>${name}（内蔵・自然）</option>`,
      ...speech.voicesFor(accent).map((v) => `<option value="${esc(v.voiceURI)}" ${!own && v.voiceURI === voice.voiceURI ? 'selected' : ''}>${esc(v.name)}（端末・${speech.isSmooth(v) ? '自然' : '簡易'}）</option>`),
    ].filter(Boolean);
    const select = options.length ? `<label>声<select id="voice">${options.join('')}</select></label>` : '';
    if (own) {
      const n = audioUrls(accent).length;
      return `${select}<p class="sub">内蔵の音声がない単語は、端末の声で読みます。</p>
        ${n && 'caches' in window ? `<button class="btn wide" data-act="save-audio">音声を保存（約${Math.max(1, Math.round(n * 0.011))}MB）</button><p class="sub">保存しておくと、電波のない場所でも同じ声で聞けます。</p>` : ''}`;
    }
    return `${!voice ? '<p class="sub">英語の音声を準備中です。再生されない場合は、端末の設定で英語の音声を追加してください。</p>' : speech.hasAccent(accent) ? '' : `<p class="sub">この端末には${country}英語の音声がないため、ほかの英語の声で代用します。</p>`}${select}
      ${!voice || speech.isSmooth(voice) ? '' : `<p class="note">この声は簡易版のため、機械的に聞こえます。${name ? '「内蔵」の声を選ぶと滑らかになります。' : '滑らかな内蔵の声は、アメリカとイギリスで使えます。'}</p>`}`;
  }
  // 登録中の単語・例文・派生語・類義語のうち、内蔵の音声があるもの
  const audioUrls = (accent) => [...new Set(state.words.flatMap((w) => [w.word, w.phrase, ...TV.parseForms(w.derivatives).map((f) => f.word), ...TV.parseForms(w.synonyms).map((f) => f.word)]).map((t) => speech.audioUrl(t, accent)).filter(Boolean))];
  async function saveAudio(b) {
    const label = b.textContent;
    const urls = audioUrls(state.settings.accent);
    let done = 0;
    let failed = 0;
    b.disabled = true;
    try {
      const cache = await caches.open('toeic-audio-v1'); // sw.js の AUDIO と同じ名前
      const rest = urls.slice();
      const worker = async () => {
        for (let url; (url = rest.pop()); ) {
          // 一時的な通信の失敗に備え、3回まで試す
          for (let i = 1; i <= 3; i++) {
            try {
              if (!(await cache.match(url))) await cache.add(url);
              break;
            } catch {
              if (i === 3) failed++;
              else await new Promise((r) => setTimeout(r, 400 * i));
            }
          }
          b.textContent = `保存しています… ${++done} / ${urls.length}`;
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      toast(failed ? `${failed}件を保存できませんでした。通信と空き容量を確かめて、もう一度押してください。` : '音声を保存しました。');
    } catch {
      toast('このブラウザには音声を保存できませんでした。');
    }
    b.disabled = false;
    b.textContent = label;
  }
  function settings() {
    const s = state.settings;
    render(`
      <header class="top"><h1>設定</h1></header>
      <section><h2>発音のアクセント</h2>${speech.supported ? seg('accent', s.accent, Object.entries(speech.ACCENTS)) : '<p class="sub">このブラウザは読み上げに対応していません。</p>'}
        ${speech.supported ? voiceSettings(s.accent) : ''}</section>
      <section><label><span class="row"><b>再生速度</b><output id="rateout">${s.rate.toFixed(1)}倍</output></span><input type="range" id="rate" min="0.7" max="1.2" step="0.1" value="${s.rate}"></label>
        <button class="btn wide" data-act="speak" data-text="The meeting will start at ten o'clock.">試しに聞く</button></section>
      <section><label class="check"><input type="checkbox" id="autoplay" ${s.autoplay ? 'checked' : ''}><span>自動で読み上げる<small>カードや問題に英単語が出たときに再生します</small></span></label></section>
      <section><h2>1日に新しく学ぶ単語</h2>${seg('newPerDay', s.newPerDay, [[20, '20語'], [50, '50語'], [100, '100語'], [9999, '制限なし']])}<p class="sub">復習日が来た単語は、この数に関係なくすべて出ます。</p></section>
      <section><h2>データ</h2><p class="sub">データはこの端末のブラウザにだけ保存されます。ブラウザのデータを消すと失われるため、ときどきバックアップしてください。</p><button class="btn wide" data-act="export-menu">バックアップ・書き出し</button>
        <button class="btn danger wide" data-act="reset">学習記録と♦️をすべて消す</button></section>`);
  }

  // ───── 操作の受け付け ─────
  const ACTIONS = {
    tab: (b) => go(b.dataset.tab),
    speak: (b) => speech.speak(b.dataset.text),
    'save-audio': saveAudio,
    'add-builtin': () => {
      const n = store.addBuiltin();
      wordList();
      toast(`${n}語を追加しました。`);
    },
    'start-today': () => {
      const q = srs.todayQueue(state, TV.today());
      startCards([...q.due, ...q.fresh]);
    },
    'quiz-today': () => {
      const t = todayQuiz();
      startQuiz(t.words, t.type, () => todayQuiz().words);
    },
    bonus: () => {
      const today = TV.today();
      const day = { count: 0, fresh: 0, ...state.days[today] };
      day.bonus = (day.bonus || 0) + 10;
      state.days[today] = day;
      store.save('days');
      home();
    },
    day: (b) => {
      const today = TV.today();
      for (const x of b.parentElement.children) x.setAttribute('aria-pressed', x === b);
      $('#dayinfo').textContent = dayText(srs.recent(state.days, today, 14)[+b.dataset.i], today);
    },
    'start-weak': () => startCards(srs.prioritize(state.words.filter((w) => srs.isWeak(state.records[w.id])), state.records, TV.today())),
    range: (b) => {
      set({ filter: { from: b.dataset.from, to: b.dataset.to, pos: '', weak: false } });
      go('cards');
    },
    'start-cards': () => startCards(srs.prioritize(filtered(), state.records, TV.today())),
    'redo-cards': () => startCards(TV.shuffle(card.missed)),
    flip,
    grade: (b) => gradeCard(b.dataset.g),
    undo,
    quit: () => go(tab),
    'start-quiz': () => {
      const more = () => srs.quizOrder(quizPool(), state.records, state.seen, TV.today(), state.settings.quizCount);
      startQuiz(more(), state.settings.quizType, more);
    },
    'quiz-more': () => startQuiz(qz.next, qz.type, qz.more),
    'redo-quiz': () => startQuiz(TV.shuffle(qz.wrong.map(wordById).filter(Boolean)), qz.type),
    pick: (b) => pick(+b.dataset.i),
    next: nextQuestion,
    seg: (b) => {
      const { name, value } = b.dataset;
      set({ [name]: typeof state.settings[name] === 'number' ? +value : value });
      if (name === 'accent') {
        settings();
        speech.speak('Good morning. Nice to meet you.');
        return;
      }
      for (const x of b.parentElement.children) x.setAttribute('aria-pressed', x === b);
      updateCount();
    },
    import: () => $('#file').click(),
    'do-import': doImport,
    'export-menu': exportMenu,
    export: (b) => doExport(b.dataset.kind),
    edit: (b) => editView(b.dataset.id),
    more: () => {
      shown += 100;
      $('#rows').innerHTML = rows();
    },
    delete: (b) => {
      if (!confirmTwice(b, 'もう一度押すと削除します')) return;
      state.words = state.words.filter((w) => w.id !== b.dataset.id);
      delete state.records[b.dataset.id];
      store.save('words', 'records');
      go('words');
      toast('削除しました。');
    },
    reset: (b) => {
      if (!confirmTwice(b, 'もう一度押すと消えます（元に戻せません）')) return;
      state.records = {};
      state.days = {};
      state.seen = {};
      store.save('records', 'days', 'seen');
      settings();
      toast('学習記録と♦️を消しました。単語は残っています。');
    },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && !b.disabled) ACTIONS[b.dataset.act]?.(b);
  });
  document.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'edit') saveEdit(e.target);
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.filter) {
      state.settings.filter[t.dataset.filter] = t.type === 'checkbox' ? t.checked : t.value;
      store.save('settings');
      updateCount();
    } else if (t.id === 'search') {
      search = t.value;
      shown = 100;
      $('#rows').innerHTML = rows();
    } else if (t.id === 'rate') {
      set({ rate: +t.value });
      $('#rateout').textContent = `${(+t.value).toFixed(1)}倍`;
    } else if (t.id === 'autoplay') set({ autoplay: t.checked });
    else if (t.id === 'voice') {
      set({ voices: { ...state.settings.voices, [state.settings.accent]: t.value } });
      settings();
      speech.speak('Good morning. Nice to meet you.');
    } else if (t.id === 'drop') {
      pending.dropSamples = t.checked;
      importPreview();
    }
  });
  $('#file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) readFile(f);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (card?.queue.length) {
      const g = { 1: 'bad', 2: 'fuzzy', 3: 'good', ArrowLeft: 'bad', ArrowUp: 'fuzzy', ArrowRight: 'good' }[e.key];
      if (e.key === ' ' && !e.target.closest('button')) flip();
      else if (g) gradeCard(g);
      else if (e.key === 'p') speech.speak(wordById(card.queue[0])?.word);
      else return;
      e.preventDefault();
    } else if (qz?.q) {
      if (/^[1-4]$/.test(e.key)) pick(+e.key - 1);
      else if (e.key === 'Enter' && qz.picked !== null && !e.target.closest('button')) nextQuestion();
    }
  });
  // 別のタブで学習した内容を上書きしないよう読み直す
  window.addEventListener('storage', (e) => {
    if (!e.key?.startsWith(store.PREFIX)) return;
    store.load();
    if (!card && !qz && !pending && !$('#edit')) go(tab);
  });
  // 日付をまたいで戻ってきたら、今日の語数を更新する
  let openedOn = TV.today();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return speech.stop();
    navigator.serviceWorker?.getRegistration?.().then((r) => r?.update()).catch(() => {}); // 開き直したときに新しい版を確かめる
    if (openedOn !== TV.today()) {
      openedOn = TV.today();
      if (tab === 'home' && !card && !qz) home();
    }
  });
  if (speech.supported) speechSynthesis.addEventListener?.('voiceschanged', () => tab === 'settings' && !card && !qz && $('#rate') && settings());

  store.load();
  home();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    // 新しい版の準備ができたら読み込み直す（学習や編集の途中では行わない）
    let had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (had && !card && !qz && !pending && !$('#edit')) location.reload();
      had = true;
    });
    navigator.serviceWorker.register('sw.js').catch(console.error);
  }
})();
