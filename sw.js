// オフライン対応。ファイルを変更したら VERSION の数字を上げると、次回の起動時に更新される
const PREFIX = 'toeic-vocab-';
const VERSION = PREFIX + 'v6';
// 音声は容量が大きいので別に保存し、アプリの更新では消さない。音声を作り直したら js/app.js と合わせて数字を上げる
const AUDIO = 'toeic-audio-v1';
const FILES = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/util.js', 'js/srs.js', 'js/csv.js', 'js/sample.js', 'js/words.js', 'js/store.js', 'js/audio-index.js', 'js/speech.js', 'js/quiz.js', 'js/app.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => /^toeic-(vocab|audio)-/.test(k) && k !== VERSION && k !== AUDIO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
// 一度再生した音声は保存する。iPhoneは音声を分割して要求するため、その部分だけを返す
async function audio(req) {
  const cache = await caches.open(AUDIO);
  let res = await cache.match(req.url);
  if (!res) {
    res = await fetch(req.url);
    if (res.status !== 200) return res;
    await cache.put(req.url, res.clone()).catch(() => {}); // 空き容量がなくても再生は続ける
  }
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!range) return res;
  const buf = await res.arrayBuffer();
  const start = +range[1];
  const end = Math.min(range[2] ? +range[2] : Infinity, buf.byteLength - 1);
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${buf.byteLength}` } });
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`, 'Content-Length': String(end - start + 1) },
  });
}
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (/\/audio\/\w+\/\w+\.mp3$/.test(new URL(e.request.url).pathname)) return e.respondWith(audio(e.request));
  e.respondWith(
    caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request))
  );
});
