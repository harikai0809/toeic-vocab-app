// 読み上げ。内蔵の音声ファイル（audio/）を優先し、ないものは端末の声（Web Speech API）で読む
(function () {
  const TV = (globalThis.TV = globalThis.TV || {});
  const synth = globalThis.speechSynthesis;
  const hasSynth = !!synth && typeof SpeechSynthesisUtterance !== 'undefined';
  const KEYS = TV.AUDIO_KEYS || new Set();
  const supported = hasSynth || KEYS.size > 0;
  const ACCENTS = { 'en-US': 'アメリカ', 'en-GB': 'イギリス', 'en-AU': 'オーストラリア', 'en-CA': 'カナダ' };
  // 内蔵の声があるアクセント（フォルダ名と表示名）
  const BUILTIN = { 'en-US': ['us', 'アメリカ・男性'], 'en-GB': ['gb', 'イギリス・女性'] };
  // 声の自然さの目安。名前から判断する（大きいほど自然）
  const NATURAL = /natural|neural|premium|プレミアム/i; // Edgeの音声、Appleの最高品質版
  const HIGH = /enhanced|拡張|高品質|^google|siri/i; // Appleの高品質版、ChromeのGoogle音声
  const PLAIN = /^(samantha|ava|allison|alex|daniel|kate|serena|karen|lee|catherine|matilda|microsoft)/i;
  // macOSの効果音のような声と、機械的な声は候補から外す
  const ODD = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley|ささやき|オルガン|スーパースター|トリノイド|ベル|道化|震え/i;
  let keep = null; // 読み上げ中に破棄されないよう参照を保持する

  const label = (v) => `${v.name} ${v.voiceURI || ''}`;
  const isOdd = (v) => ODD.test(v.name) && !NATURAL.test(label(v));
  const isSmooth = (v) => !!v && (NATURAL.test(label(v)) || HIGH.test(label(v)));
  const score = (v) =>
    (isOdd(v) ? -100 : 0) + (NATURAL.test(label(v)) ? 30 : HIGH.test(label(v)) ? 20 : PLAIN.test(v.name) ? 5 : 0) + (v.default ? 1 : 0);
  const norm = (lang) => lang.replace('_', '-').toLowerCase();

  // そのアクセントの声を自然な順に並べる。なければアメリカ英語、それもなければ英語全般
  function voicesFor(accent, voices = hasSynth ? synth.getVoices() : []) {
    for (const lang of [accent, 'en-US', 'en']) {
      const hit = voices.filter((v) => norm(v.lang).startsWith(lang.toLowerCase()));
      const good = hit.filter((v) => !isOdd(v));
      if (hit.length) return (good.length ? good : hit).sort((a, b) => score(b) - score(a));
    }
    return [];
  }
  function voiceFor(accent) {
    const list = voicesFor(accent);
    const chosen = TV.store.state.settings.voices[accent];
    return list.find((v) => v.voiceURI === chosen) || list[0] || null;
  }

  function ready() {
    if (synth.getVoices().length) return null;
    return new Promise((done) => {
      synth.addEventListener?.('voiceschanged', done, { once: true });
      setTimeout(done, 800);
    });
  }

  // 文字列から音声ファイル名を求める（FNV-1a 64ビットの先頭12桁。音声を作るときと同じ計算）
  function audioKey(text) {
    let h = 0xcbf29ce484222325n;
    for (const b of new TextEncoder().encode(text.trim().replace(/\s+/g, ' ').toLowerCase())) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn;
    return h.toString(16).padStart(16, '0').slice(0, 12);
  }
  const usesBuiltin = (accent) => KEYS.size > 0 && !!BUILTIN[accent] && (TV.store.state.settings.voices[accent] || 'builtin') === 'builtin';
  const builtinName = (accent) => (KEYS.size && BUILTIN[accent] ? BUILTIN[accent][1] : '');
  function audioUrl(text, accent) {
    const key = text && BUILTIN[accent] && audioKey(text);
    return key && KEYS.has(key) ? `audio/${BUILTIN[accent][0]}/${key}.mp3` : null;
  }

  // iPhoneは一度操作で再生した要素なら自動再生できるため、1つの要素を使い回す
  let player = null;
  function playFile(url, text, my) {
    player ||= new Audio();
    let failed = false;
    const fallback = () => {
      if (failed || my !== turn) return;
      failed = true;
      device(text, my);
    };
    player.onerror = fallback; // 未保存のままオフラインになったときなど
    player.src = url;
    player.defaultPlaybackRate = player.playbackRate = TV.store.state.settings.rate;
    player.preservesPitch = true;
    player.play()?.catch((e) => !/AbortError|NotAllowedError/.test(e.name) && fallback());
  }

  let turn = 0;
  function speak(text) {
    if (!supported || !text) return;
    const my = ++turn;
    const { accent } = TV.store.state.settings;
    const url = usesBuiltin(accent) && audioUrl(text, accent);
    player?.pause();
    if (!url) return device(text, my);
    if (keep) synth.cancel();
    keep = null;
    playFile(url, text, my);
  }
  function device(text, my) {
    if (!hasSynth) return;
    const busy = synth.speaking || synth.pending;
    synth.cancel();
    const wait = ready();
    // 声の一覧が届く前に読むと質の低い声になるため、空のときだけ待つ
    if (wait) wait.then(() => my === turn && utter(text, my));
    // cancel直後のspeakが無視されるブラウザがあるため、再生中だったときだけ少し待つ
    else if (busy) setTimeout(() => my === turn && utter(text, my), 60);
    else utter(text, my);
  }
  function utter(text, my, localOnly = false) {
    const { accent, rate } = TV.store.state.settings;
    const v = localOnly ? voicesFor(accent).find((x) => x.localService) : voiceFor(accent);
    const u = new SpeechSynthesisUtterance(text);
    if (v) u.voice = v;
    u.lang = v ? v.lang.replace('_', '-') : accent;
    u.rate = rate;
    // 通信が必要な声がオフラインで失敗したら、端末内の声で読み直す
    u.onerror = (e) => {
      if (my === turn && !localOnly && v && !v.localService && !/cancel|interrupt|not-allowed/.test(e.error)) utter(text, my, true);
    };
    u.onend = () => keep === u && (keep = null);
    keep = u;
    synth.speak(u);
  }
  const stop = () => {
    turn++;
    player?.pause();
    if (keep) synth.cancel(); // 別のタブの読み上げは止めない
    keep = null;
  };
  // 選んだアクセントの声が端末にあるか
  const hasAccent = (accent) => {
    const v = voiceFor(accent);
    return !!v && norm(v.lang).startsWith(accent.toLowerCase());
  };

  TV.speech = { supported, ACCENTS, speak, stop, voiceFor, voicesFor, hasAccent, isSmooth, audioKey, audioUrl, usesBuiltin, builtinName };
})();
