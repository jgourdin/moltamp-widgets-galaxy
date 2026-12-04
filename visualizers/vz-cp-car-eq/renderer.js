// @moltamp-visualizer: Car EQ
// The graphic equaliser of the coupe's car stereo, in the same ribbed black faceplate and chrome trim as the City Pop autoradio: thirteen LED columns from amber to red-orange with falling peak hold, the dB scale and the band frequencies printed on the plastic, the LOUDNESS lamp lighting on every beat and the tempo on a small amber LCD.
// City Pop pack of the MOLTamp Widgets Galaxy. Author: j0j0 · License: MIT

// vis-kit — shared runtime of the music versions of the MOLTamp Widgets Galaxy (MIT, j0j0). Canvas 2D, no DOM.
// Call VK.frame(...) first in every render: it resolves the skin palette and analyses the audio.
var VK = (function () {
  var FALLBACK = { accent: '#ff71ce', dim: '#8579b5', magenta: '#b967ff', cyan: '#01cdfe', green: '#05ffa1', red: '#ff5c7a',
    yellow: '#fffb96', blue: '#7b8cff', bg: '#0c0926', text: '#e6e1ff' };
  // A colour missing from the skin borrows another skin colour before the neutral fallback.
  var BORROW = { accent: ['cyan', 'magenta'], dim: ['border', 'text'], magenta: ['red', 'accent'], cyan: ['blue', 'accent'],
    green: ['cyan', 'accent'], red: ['magenta', 'accent'], yellow: ['accent', 'red'], blue: ['cyan', 'accent'],
    bg: ['termBg'], text: ['termFg', 'accent'] };
  var NAMES = ['accent', 'dim', 'magenta', 'cyan', 'green', 'red', 'yellow', 'blue', 'bg', 'text'];
  var c = {}, rgb = {}, key = '', light = false;

  // Canvas rejects var(), color-mix() and empty strings: only hex and rgb()/rgba() are trusted.
  function parse(v) {
    if (typeof v !== 'string') return null;
    v = v.trim();
    var m = /^#([0-9a-f]{3,8})$/i.exec(v);
    if (m) {
      var h = m[1];
      if (h.length === 3 || h.length === 4) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
      if (h.length !== 6 && h.length !== 8) return null;
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v);
    return m ? [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])] : null;
  }

  function palette(colors) {
    colors = colors || {};
    var k = NAMES.map(function (n) { return colors[n]; }).join('|') + '|' + colors.border + '|' + colors.termBg + '|' + colors.termFg;
    if (k === key) return;
    key = k;
    NAMES.forEach(function (n) {
      var v = parse(colors[n]), chain = BORROW[n] || [];
      for (var i = 0; !v && i < chain.length; i++) v = parse(colors[chain[i]]);
      rgb[n] = v || parse(FALLBACK[n]);
      c[n] = 'rgb(' + rgb[n][0] + ',' + rgb[n][1] + ',' + rgb[n][2] + ')';
    });
    light = lum('bg') > 0.55;
  }

  function rgba(n, a) { var v = rgb[n] || rgb.text; return 'rgba(' + v[0] + ',' + v[1] + ',' + v[2] + ',' + Math.max(0, Math.min(1, a)) + ')'; }
  function mix(a, b, t, alpha) {
    var x = rgb[a] || rgb.text, y = rgb[b] || rgb.text;
    var r = Math.round(x[0] + (y[0] - x[0]) * t), g = Math.round(x[1] + (y[1] - x[1]) * t), bl = Math.round(x[2] + (y[2] - x[2]) * t);
    return alpha === undefined ? 'rgb(' + r + ',' + g + ',' + bl + ')' : 'rgba(' + r + ',' + g + ',' + bl + ',' + alpha + ')';
  }
  function lum(n) { var v = rgb[n] || rgb.text; return (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255; }

  // ---- audio analysis
  var A = { t: 0, dt: 1 / 60, bass: 0, mid: 0, high: 0, energy: 0, kick: 0, hit: false, beats: 0, bpm: 0, silent: true,
    raw: { bass: 0, mid: 0, high: 0 }, data: null, wave: null };
  var last = 0, cool = 0, quietFor = 0, hits = [];

  function band(data, from, to) {
    var n = Math.min(to, data.length) - from;
    if (n <= 0) return 0;
    var s = 0;
    for (var i = from; i < from + n; i++) s += data[i];
    return s / (n * 255);
  }

  function audio(data, beat) {
    var now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    A.dt = last ? Math.min(0.1, Math.max(0.001, (now - last) / 1000)) : 1 / 60;
    last = now;
    A.t += A.dt;
    data = data && data.length ? data : new Uint8Array(128);
    A.data = data;
    // Bins are ~187 Hz wide: the kick and the bass fundamentals live in bins 0-2, bins 3+ are already mids.
    var b = band(data, 0, 3), m = band(data, 3, 40), h = band(data, 40, 110);
    A.raw.bass = b; A.raw.mid = m; A.raw.high = h;
    var k = 1 - Math.exp(-A.dt / 0.12);
    A.bass += (b - A.bass) * k;
    A.mid += (m - A.mid) * k;
    A.high += (h - A.high) * (1 - Math.exp(-A.dt / 0.08));
    A.energy += (b * 0.5 + m * 0.35 + h * 0.15 - A.energy) * k;
    // Beats come from the shared audio front-end (beat tracker, appended to every renderer at install):
    // a level-based detector here would add hits off the beat.
    cool -= A.dt;
    beat = beat || {};
    A.hit = !!beat.isBeat && cool <= 0;
    if (A.hit) {
      A.kick = 1;
      cool = 0.2;
      A.beats++;
      hits.push(A.t);
      if (hits.length > 9) hits.shift();
      if (hits.length >= 5) {
        var gaps = [];
        for (var i = 1; i < hits.length; i++) gaps.push(hits[i] - hits[i - 1]);
        gaps.sort(function (x, y) { return x - y; });
        var g = gaps[gaps.length >> 1];
        if (g > 0.25 && g < 1.5) A.bpm = Math.round(60 / g);
      }
    }
    A.kick = Math.max(A.kick * Math.exp(-A.dt * 5.2), beat.decay || 0);
    quietFor = A.energy < 0.025 ? quietFor + A.dt : 0;
    A.quietFor = quietFor;
    A.silent = quietFor > 1.5;
    if (A.silent) A.bpm = 0;
    return A;
  }

  // n log-spaced levels (0..1) from the 128 bins, low to high.
  function bands(n) {
    var out = [], d = A.data || [];
    for (var i = 0; i < n; i++) {
      var a = Math.floor(1 + Math.pow(i / n, 1.8) * 120), b = Math.max(a + 1, Math.floor(1 + Math.pow((i + 1) / n, 1.8) * 120));
      out.push(band(d, a, b));
    }
    return out;
  }

  function frame(data, beat, colors, wave) {
    palette(colors);
    audio(data, beat);
    A.wave = wave || null;
    return A;
  }

  function clear(ctx, W, H, fill) {
    ctx.clearRect(0, 0, W, H);
    if (fill) { ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, H); }
  }

  function reset(ctx) {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1;
    if (ctx.setLineDash) ctx.setLineDash([]);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // After a few seconds of silence, a discreet note in the corner: a muted audio capture is then easy to spot.
  function hint(ctx, W, H) {
    var q = A.quietFor || 0;
    if (q < 6 || W < 90 || H < 40) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (q - 6) / 2) * 0.6;
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = font(Math.max(8, Math.min(10, H / 14)));
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = c.dim;
    ctx.fillText('♪ no audio signal', W - 6, H - 4);
    ctx.restore();
  }

  function hash(str) {
    var h = 2166136261;
    str = String(str);
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 100000) / 100000;
  }
  function prng(seed) {
    var a = (seed * 4294967296) >>> 0 || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function font(size, weight) { return (weight || 'normal') + ' ' + Math.max(7, size).toFixed(1) + 'px "SF Mono", Menlo, "Hiragino Sans", monospace'; }

  return {
    frame: frame, A: A, c: c, rgb: rgb, rgba: rgba, mix: mix, lum: lum, bands: bands, band: band,
    clear: clear, reset: reset, hint: hint, hash: hash, prng: prng, font: font,
    get light() { return light; }
  };
})();

// city-pop-pix — shared runtime of the City Pop pack (MIT, j0j0).
// The day's palette on the Mac clock, a pixel grid at a fixed pixel size, flat gradients, a 3x5 font, kana in the
// system Japanese font cut to 1 bit, and characters drawn from shapes so a finer grid gives them more detail.
const TAU = Math.PI * 2;
function rgb(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
function rgba(h, a) { const c = rgb(h); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
function mix(a, b, k) { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join(''); }
function hash(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
// Widgets have a DOM; visualizers run in a worker, where only OffscreenCanvas exists.
function newCanvas(w, h) {
  if (typeof document === 'undefined') return new OffscreenCanvas(w || 1, h || 1);
  const c = document.createElement('canvas');
  c.width = w || 1; c.height = h || 1;
  return c;
}
function prng(seed) {
  let a = (seed * 4294967296) >>> 0 || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ------------------------------------------------------------------ the day
const AMB = {
  pool: { name: 'Pool Side ’82', jp: 'プールサイド', sky1: '#1d4cc2', sky2: '#5d93ec', sea: '#2fb5c8', sun: '#ffd447', ink: '#0f1f4b', paper: '#f8f7f1',
    shade: '#16336f', red: '#e8443a', yellow: '#ffcf2e', turq: '#22b07d', neon: '#ff7aa8', glow: '#fff2a8', lights: 0.12 },
  night: { name: 'Night Cruising', jp: 'ナイト・クルージング', sky1: '#090d2b', sky2: '#2b1d5e', sea: '#14246a', sun: '#ffd6a0', ink: '#e9e8ff', paper: '#141a44',
    shade: '#070a22', red: '#ff4f9a', yellow: '#ffc15e', turq: '#3fe0d0', neon: '#ff4f9a', glow: '#a7ecff', lights: 1 },
  dusk: { name: 'Adventure Dusk', jp: 'アドベンチャー', sky1: '#3f2f9e', sky2: '#f28bb2', sea: '#20409a', sun: '#ffd7b0', ink: '#1c1542', paper: '#fbf0f5',
    shade: '#2a1f63', red: '#ff6f91', yellow: '#ffd36b', turq: '#7fd3e6', neon: '#ff9ccd', glow: '#fff1f7', lights: 0.55 },
  kissa: { name: 'Kissa Lo-fi', jp: '喫茶ローファイ', sky1: '#241b22', sky2: '#5b4650', sea: '#2f4a52', sun: '#f4c56f', ink: '#f2e7d2', paper: '#2a201c',
    shade: '#140f0d', red: '#d9694a', yellow: '#e7b24c', turq: '#8db39a', neon: '#f4c56f', glow: '#ffe2a6', lights: 0.8 },
  wave: { name: 'Big Wave', jp: 'ビッグ・ウェイブ', sky1: '#2a8fd6', sky2: '#a6e3f6', sea: '#0f6fae', sun: '#ffe08a', ink: '#0c2a45', paper: '#f4fbfd',
    shade: '#0b3557', red: '#ef4b3f', yellow: '#ffc93c', turq: '#2fc4c0', neon: '#ff8f6b', glow: '#ffffff', lights: 0.05 },
  skies: { name: 'Brasilian Skies', jp: 'ブラジリアン・スカイズ', sky1: '#1f4fb8', sky2: '#62b0ea', sea: '#1e4fa0', sun: '#ffd166', ink: '#1a1a3a', paper: '#fff7ec',
    shade: '#16306e', red: '#e83b3b', yellow: '#f39a2c', turq: '#2eaa5c', neon: '#7a3fb0', glow: '#ffffff', lights: 0.05 }
};
// The palettes are toned like a sun-faded record sleeve: saturation down, darks lifted, whites eased, so a widget
// can stay on screen all day without glaring.
function faded(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0, sat = 0, l = (mx + mn) / 2;
  if (d) {
    sat = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  }
  sat *= 0.72; l = 0.08 + l * 0.84;
  const c = (1 - Math.abs(2 * l - 1)) * sat, x = c * (1 - Math.abs((h % 2 + 2) % 2 - 1)), m = l - c / 2;
  const [r1, g1, b1] = h < 0 || h >= 6 ? [c, 0, x] : h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return '#' + [r1, g1, b1].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
Object.values(AMB).forEach((a) => Object.keys(a).forEach((k) => { if (/^#[0-9a-f]{6}$/i.test(a[k])) a[k] = faded(a[k]); }));
// Each ambiance takes over at its hour (minutes after midnight) and fades in from the previous one.
const DAY = [
  { at: 90, amb: 'kissa', when: 'fin de nuit' },
  { at: 360, amb: 'wave', when: 'le matin' },
  { at: 600, amb: 'pool', when: 'midi' },
  { at: 900, amb: 'skies', when: 'l\'après-midi' },
  { at: 1080, amb: 'dusk', when: 'le couchant' },
  { at: 1230, amb: 'night', when: 'la nuit' }
];
const DAY_FADE = 45;
function blendAmb(a, b, f) {
  const out = {};
  Object.keys(a).forEach((k) => {
    const x = a[k], y = b[k];
    if (typeof x === 'number') out[k] = x + (y - x) * f;
    else if (/^#[0-9a-f]{6}$/i.test(x)) out[k] = mix(x, y, f);
    else out[k] = f < 0.5 ? x : y;
  });
  return out;
}
// Before 01:30 the night that started the evening before is still on.
function dayPeriod(m) { let i = DAY.length - 1; DAY.forEach((d, j) => { if (m >= d.at) i = j; }); return i; }
function dayAmb(m) {
  const i = dayPeriod(m), cur = DAY[i], prev = DAY[(i + DAY.length - 1) % DAY.length], since = (m - cur.at + 1440) % 1440;
  return since < DAY_FADE ? blendAmb(AMB[prev.amb], AMB[cur.amb], since / DAY_FADE) : AMB[cur.amb];
}
// Harness pages pin the hour through CP_TEST_MINUTES; MOLTamp never sets it.
function dayMinutes() {
  if (typeof globalThis.CP_TEST_MINUTES === 'number') return globalThis.CP_TEST_MINUTES;
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}
let palMinute = -1, palNow = null;
function dayPalette() {
  const m = Math.floor(dayMinutes());
  if (m !== palMinute) { palMinute = m; palNow = dayAmb(m); }
  return palNow;
}
const RAINBOW = ['#e83b3b', '#f39a2c', '#f5d33a', '#2eaa5c', '#2d8fd6', '#2d5fc1', '#7a3fb0'];
const LED = '"SF Mono", Menlo, "Hiragino Sans", monospace';
const toolCol = (tool, p) => /Read|Grep|Glob/.test(tool) ? p.turq : /Edit|Write/.test(tool) ? p.red : /Bash/.test(tool) ? p.yellow : /Agent|Task/.test(tool) ? p.neon : /Web/.test(tool) ? p.sky2 : p.paper;
const STATE_JP = { idle: '休憩中', thinking: '考え中…', streaming: '執筆中', 'tool-use': '作業中', permission: '確認待ち', error: 'エラー!', complete: '完了!' };

// ------------------------------------------------------------------ pixel kit
// Gradients are flat: a mix of the two colours, or a transparent veil when one side is empty.
function blend(c1, c2, level) {
  const lv = Math.max(0, Math.min(1, level));
  if (!c1 && !c2) return 'rgba(0,0,0,0)';
  if (!c1) return rgba(c2, lv);
  if (!c2) return rgba(c1, 1 - lv);
  return mix(c1, c2, lv);
}
// 3x5 pixel font for digits and Latin capitals.
const FONT = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111',
  9: '111101111001110', ' ': '000000000000000', '.': '000000000000010', ':': '000010000010000', '-': '000000111000000',
  '/': '001001010100100', '%': '101001010100101', '!': '010010010000010', '?': '110001010000010', '>': '100110111110100',
  '+': '000010111010000', '#': '101111101111101', "'": '010010000000000', '(': '010100100100010', ')': '010001001001010',
  '=': '000111000111000', '_': '000000000000111', ',': '000000000010100', '♭': '100100110101110'
};
// Web fonts are blocked in widgets: kana come from the system Japanese font, cut to 1 bit so they stay pixel art.
const JP_FONT = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Osaka", sans-serif';
const jpCache = new Map(), jpCanvas = newCanvas(), jpCtx = jpCanvas.getContext('2d', { willReadFrequently: true });
function jpBitmap(s, size) {
  const key = size + '|' + s;
  let b = jpCache.get(key);
  if (b) return b;
  jpCtx.font = '600 ' + size + 'px ' + JP_FONT;
  const w = Math.max(1, Math.ceil(jpCtx.measureText(s).width)), h = size + 2;
  jpCanvas.width = w; jpCanvas.height = h;
  jpCtx.font = '600 ' + size + 'px ' + JP_FONT; jpCtx.textBaseline = 'top'; jpCtx.fillStyle = '#ffffff'; jpCtx.fillText(s, 0, 1);
  const d = jpCtx.getImageData(0, 0, w, h).data, bits = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) bits[i] = d[i * 4 + 3] > 120 ? 1 : 0;
  b = { w, h, bits };
  jpCache.set(key, b);
  if (jpCache.size > 300) jpCache.delete(jpCache.keys().next().value);
  return b;
}
const AROUND = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]];
// Drawing helpers on a scene's grid, in grid pixels.
function kit(c) {
  const K = { c, w: 0, h: 0 };
  const R = Math.round;
  K.rect = (x, y, w, h, col) => {
    const x0 = R(x), y0 = R(y), ww = R(x + w) - x0, hh = R(y + h) - y0;
    if (ww > 0 && hh > 0) { c.fillStyle = col; c.fillRect(x0, y0, ww, hh); }
  };
  K.px = (x, y, col) => { c.fillStyle = col; c.fillRect(R(x), R(y), 1, 1); };
  K.blend = (x, y, w, h, c1, c2, lv) => K.rect(x, y, w, h, blend(c1, c2, lv));
  K.vgrad = (x, y, w, h, c1, c2, n) => {
    n = n || 8;
    for (let i = 0; i < n; i++) { const y0 = y + i * h / n, y1 = y + (i + 1) * h / n; K.blend(x, y0, w, y1 - y0, c1, c2, i / (n - 1)); }
  };
  K.line = (x0, y0, x1, y1, col, th) => {
    x0 = R(x0); y0 = R(y0); x1 = R(x1); y1 = R(y1); th = th || 1;
    c.fillStyle = col;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 8000; guard++) {
      c.fillRect(x0, y0, th, th);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  };
  K.disc = (cx, cy, r, col) => {
    c.fillStyle = col; cx = R(cx); cy = R(cy); r = Math.max(0, R(r));
    for (let dy = -r; dy <= r; dy++) { const dx = Math.floor(Math.sqrt(r * r - dy * dy) + 0.4); c.fillRect(cx - dx, cy + dy, dx * 2 + 1, 1); }
  };
  K.ell = (cx, cy, rx, ry, col) => {
    c.fillStyle = col; cx = R(cx); cy = R(cy); rx = Math.max(0, R(rx)); ry = Math.max(0, R(ry));
    for (let dy = -ry; dy <= ry; dy++) { const dx = ry ? Math.floor(rx * Math.sqrt(1 - (dy * dy) / (ry * ry)) + 0.4) : rx; c.fillRect(cx - dx, cy + dy, dx * 2 + 1, 1); }
  };
  K.ring = (cx, cy, r, col, from, to, step) => {
    c.fillStyle = col; from = from || 0; to = to === undefined ? TAU : to;
    const n = Math.max(12, Math.round(r * 7 * Math.abs(to - from) / TAU) + 8);
    let lx = null, ly = null;
    for (let i = 0; i <= n; i++) {
      if (step && i % step) continue;
      const a = from + (to - from) * i / n, x = R(cx + Math.cos(a) * r), y = R(cy + Math.sin(a) * r);
      if (x !== lx || y !== ly) { c.fillRect(x, y, 1, 1); lx = x; ly = y; }
    }
  };
  // A solid arc `thick` pixels wide, drawn ring by ring so no gap shows between them.
  K.band = (cx, cy, r, thick, col, from, to) => { for (let d = 0; d < thick; d++) K.ring(cx, cy, r - d, col, from, to); };
  K.poly = (pts, col) => {
    c.fillStyle = col; c.beginPath();
    pts.forEach(([x, y], i) => { if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    c.closePath(); c.fill();
  };
  K.clip = (x, y, w, h) => { c.save(); c.beginPath(); c.rect(R(x), R(y), R(x + w) - R(x), R(y + h) - R(y)); c.clip(); };
  K.unclip = () => c.restore();
  K.rig = (name, pose, frame, x, y, size, pal, opts) => drawRig(c, name, pose, frame, x, y, size, pal, opts);
  K.textW = (s, sc) => { sc = sc || 1; return String(s).length * 4 * sc - sc; };
  K.text = (s, x, y, col, sc) => {
    const f = sc || 1, x0 = R(x), y0 = R(y);
    c.fillStyle = col; s = String(s).toUpperCase();
    for (let k = 0; k < s.length; k++) {
      const g = FONT[s[k]] || FONT['?'];
      for (let b = 0; b < 15; b++) if (g[b] === '1') c.fillRect(x0 + (b % 3) * f + k * 4 * f, y0 + Math.floor(b / 3) * f, f, f);
    }
  };
  K.textOut = (s, x, y, col, out, sc) => { sc = sc || 1; AROUND.forEach(([dx, dy]) => K.text(s, x + dx * sc, y + dy * sc, out, sc)); K.text(s, x, y, col, sc); };
  K.jpW = (s, size, sc) => jpBitmap(s, size || 12).w * (sc || 1);
  K.jp = (s, x, y, col, size, sc) => {
    const b = jpBitmap(s, size || 12), x0 = R(x), y0 = R(y);
    sc = sc || 1; c.fillStyle = col;
    for (let r = 0; r < b.h; r++) {
      let run = -1;
      for (let i = 0; i <= b.w; i++) {
        const on = i < b.w && b.bits[r * b.w + i];
        if (on && run < 0) run = i;
        if (!on && run >= 0) { c.fillRect(x0 + run * sc, y0 + r * sc, (i - run) * sc, sc); run = -1; }
      }
    }
  };
  K.jpOut = (s, x, y, col, out, size, sc) => {
    sc = sc || 1;
    AROUND.forEach(([dx, dy]) => K.jp(s, x + dx * sc, y + dy * sc, out, size, sc));
    K.jp(s, x, y, col, size, sc);
  };
  K.fitJp = (s, maxW, size) => { while (s.length > 2 && K.jpW(s, size) > maxW) s = s.slice(0, -2) + '…'; return s; };
  // Ballpoint capitals: the pixel font leaning right, a letter now and then off the line; kana and accents go
  // through the system font instead.
  K.hand = (s, x, y, col, sc, maxW) => {
    sc = sc || 1; maxW = maxW === undefined ? Infinity : maxW; s = String(s).toUpperCase();
    if (/[^\x20-\x7e]/.test(s)) { K.jp(K.fitJp(s, maxW, 5 * sc + 4), x, y - 2, col, 5 * sc + 4); return; }
    const n = Math.max(1, Math.floor((maxW + sc) / (4 * sc)));
    if (s.length > n) s = s.slice(0, Math.max(1, n - 1)) + '.';
    for (let k = 0; k < s.length; k++) {
      const g = FONT[s[k]] || FONT['?'], j = hash(s + k), dy = j < 0.22 ? -1 : j > 0.85 ? 1 : 0;
      for (let b = 0; b < 15; b++) {
        if (g[b] !== '1') continue;
        const row = Math.floor(b / 3), lean = Math.round((4 - row) * 0.3 * sc);
        K.rect(x + k * 4 * sc + (b % 3) * sc + lean, y + row * sc + dy, sc, sc, col);
      }
    }
  };
  return K;
}

// ------------------------------------------------------------------ characters
// Characters are shapes in a unit box (feet at y = 1, x centred on 0), rasterised at the scene's density: a finer
// grid gives them more pixels and more detail (glasses, buttons, laces) instead of shrinking them. Light comes from
// the top left, a one-pixel dark outline closes the silhouette, and each frame is cached once drawn.
// Part colour index per kind; an optional number after the colour is the size in pixels below which it is skipped.
const PART_COLOUR = { cap: 6, ell: 5, rect: 5, tri: 7, dot: 3 };
const rigCache = new Map();
function flipPart(pt) {
  const q = pt.slice();
  if (q[0] === 'cap') { q[1] = -q[1]; q[3] = -q[3]; }
  else if (q[0] === 'ell' || q[0] === 'dot') q[1] = -q[1];
  else if (q[0] === 'rect') q[1] = -(q[1] + q[3]);
  else if (q[0] === 'tri') { q[1] = -q[1]; q[3] = -q[3]; q[5] = -q[5]; }
  return q;
}
function scanTri(c, P) {
  const y0 = Math.round(Math.min(P[0][1], P[1][1], P[2][1])), y1 = Math.round(Math.max(P[0][1], P[1][1], P[2][1]));
  for (let y = y0; y <= y1; y++) {
    const yy = y + 0.5, xs = [];
    for (let e = 0; e < 3; e++) {
      const a = P[e], b = P[(e + 1) % 3];
      if ((a[1] <= yy && b[1] > yy) || (b[1] <= yy && a[1] > yy)) xs.push(a[0] + (yy - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
    }
    if (xs.length >= 2) { const l = Math.round(Math.min(xs[0], xs[1])), r = Math.round(Math.max(xs[0], xs[1])); if (r > l) c.fillRect(l, y, r - l, 1); }
  }
}
function rasterRig(parts, S, pal) {
  let x0 = 0, y0 = 1, x1 = 0, y1 = 1;
  const grow = (x, y, r) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); };
  parts.forEach((pt) => {
    if (pt[0] === 'cap') { grow(pt[1], pt[2], pt[5]); grow(pt[3], pt[4], pt[5]); }
    else if (pt[0] === 'ell') grow(pt[1], pt[2], Math.max(pt[3], pt[4]));
    else if (pt[0] === 'rect') { grow(pt[1], pt[2], 0); grow(pt[1] + pt[3], pt[2] + pt[4], 0); }
    else if (pt[0] === 'tri') { grow(pt[1], pt[2], 0); grow(pt[3], pt[4], 0); grow(pt[5], pt[6], 0); }
    else grow(pt[1], pt[2], 0.03);
  });
  const pad = 3, W = Math.ceil((x1 - x0) * S) + pad * 2 + 1, H = Math.ceil((y1 - y0) * S) + pad * 2 + 1;
  const cv = newCanvas(W, H);
  const c = cv.getContext('2d'), X = (x) => (x - x0) * S + pad, Y = (y) => (y - y0) * S + pad;
  const disc = (cx, cy, r) => {
    r = Math.max(0.5, r);
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
      const dx = Math.sqrt(Math.max(0, r * r - dy * dy)), l = Math.round(cx - dx), rr = Math.round(cx + dx);
      if (rr >= l && dx > 0) c.fillRect(l, Math.round(cy + dy), rr - l + 1, 1);
    }
  };
  parts.forEach((pt) => {
    // '_hole' punches through what is already drawn (a ring buoy's centre).
    const ci = PART_COLOUR[pt[0]], hole = pt[ci] === '_hole', col = hole ? '#000000' : pal[pt[ci]], min = pt[ci + 1] || 0;
    if (!col || S < min) return;
    c.fillStyle = col;
    c.globalCompositeOperation = hole ? 'destination-out' : 'source-over';
    if (pt[0] === 'cap') {
      const ax = X(pt[1]), ay = Y(pt[2]), bx = X(pt[3]), by = Y(pt[4]), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
      for (let i = 0; i <= n; i++) disc(ax + (bx - ax) * i / n, ay + (by - ay) * i / n, pt[5] * S);
    } else if (pt[0] === 'ell') {
      const cx = X(pt[1]), cy = Y(pt[2]), rx = Math.max(0.5, pt[3] * S), ry = Math.max(0.5, pt[4] * S);
      for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
        const f = 1 - (dy * dy) / (ry * ry);
        if (f < 0) continue;
        const dx = rx * Math.sqrt(f), l = Math.round(cx - dx), r = Math.round(cx + dx);
        c.fillRect(l, Math.round(cy + dy), Math.max(1, r - l + 1), 1);
      }
    } else if (pt[0] === 'rect') {
      const l = Math.round(X(pt[1])), tp = Math.round(Y(pt[2]));
      c.fillRect(l, tp, Math.max(1, Math.round(X(pt[1] + pt[3])) - l), Math.max(1, Math.round(Y(pt[2] + pt[4])) - tp));
    } else if (pt[0] === 'tri') scanTri(c, [[X(pt[1]), Y(pt[2])], [X(pt[3]), Y(pt[4])], [X(pt[5]), Y(pt[6])]]);
    else { const sz = Math.max(1, Math.round(S / 26)); c.fillRect(Math.round(X(pt[1])), Math.round(Y(pt[2])), sz, sz); }
  });
  c.globalCompositeOperation = 'source-over';
  // Cel shading from the top left (only once there is room for it), then the outline.
  const img = c.getImageData(0, 0, W, H), d = img.data, src = new Uint8ClampedArray(d), e = Math.max(1, Math.round(S / 22)), shade = S >= 12;
  const op = (x, y) => x >= 0 && y >= 0 && x < W && y < H && src[(y * W + x) * 4 + 3] > 0;
  const tint = (i, f) => { d[i] = Math.min(255, d[i] * f); d[i + 1] = Math.min(255, d[i + 1] * f); d[i + 2] = Math.min(255, d[i + 2] * f); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (src[i + 3]) { if (shade && !op(x + e, y + e)) tint(i, 0.74); else if (shade && !op(x - 1, y - 1)) tint(i, 1.18); }
    else if (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1)) { d[i] = 22; d[i + 1] = 18; d[i + 2] = 30; d[i + 3] = 255; }
  }
  c.putImageData(img, 0, 0);
  return { cv, ax: X(0), ay: Y(1) };
}
// A cached frame for a rig at a size; the fading copy drops every other pixel, like the old checker sprites.
function getRig(name, pose, frame, S, pal, flip, checker) {
  S = Math.max(4, Math.round(S));
  const key = name + '|' + pose + '|' + frame + '|' + S + '|' + (flip ? 1 : 0) + (checker ? 1 : 0) + '|' + JSON.stringify(pal);
  let r = rigCache.get(key);
  if (r) return r;
  if (rigCache.size > 600) rigCache.clear();
  let parts = RIGS[name](pose, frame, pal);
  if (flip) parts = parts.map(flipPart);
  r = rasterRig(parts, S, pal);
  if (checker) {
    const g = r.cv.getContext('2d');
    for (let y = 0; y < r.cv.height; y++) for (let x = y & 1; x < r.cv.width; x += 2) g.clearRect(x, y, 1, 1);
  }
  rigCache.set(key, r);
  return r;
}
// Draws a rig with its anchor (x centre, y at the feet) on the given grid point; `size` is its height in grid pixels.
function drawRig(c, name, pose, frame, x, y, size, pal, opts) {
  opts = opts || {};
  const r = getRig(name, pose, frame, size, pal, opts.flip, opts.checker);
  c.drawImage(r.cv, Math.round(x - r.ax), Math.round(y - r.ay));
}

// A surfboard under the surfer's pose, when the palette has one.
const BOARD = {
  ride: [['ell', 0, 1, 0.52, 0.045, 'board'], ['rect', -0.42, 0.993, 0.84, 0.014, 'stripe', 20], ['tri', -0.36, 1.03, -0.26, 1.03, -0.36, 1.1, 'board', 16]],
  paddle: [['ell', 0.08, 0.95, 0.6, 0.045, 'board'], ['rect', -0.45, 0.943, 0.98, 0.014, 'stripe', 20]],
  sit: [['ell', 0, 0.75, 0.55, 0.045, 'board'], ['rect', -0.45, 0.743, 0.9, 0.014, 'stripe', 20]],
  wipe: [['cap', 0.32, 0.98, 0.46, 0.42, 0.05, 'board'], ['cap', 0.32, 0.96, 0.46, 0.44, 0.012, 'stripe', 20]]
};
function surferBody(pose, f) {
    if (pose === 'paddle') {
      const a = f * 1.2;
      return [
        ['cap', 0.22, 0.86, 0.62, 0.9, 0.05, 'suit'], ['ell', 0.64, 0.9, 0.05, 0.03, 'skin'],
        ['cap', -0.22, 0.84, 0.24, 0.86, 0.1, 'suit'],
        ['cap', -0.14, 0.82, -0.14 + Math.cos(a) * 0.26, 0.86 + Math.abs(Math.sin(a)) * 0.16, 0.04, 'arm'],
        ['ell', -0.36, 0.76, 0.09, 0.09, 'skin'], ['ell', -0.33, 0.7, 0.1, 0.05, 'hair'], ['dot', -0.42, 0.76, 'mouth', 20]
      ];
    }
    if (pose === 'sit') {
      return [
        ['cap', 0.04, 0.72, 0.14, 0.97, 0.05, 'suit'], ['cap', -0.04, 0.72, -0.12, 0.97, 0.05, 'suit'],
        ['cap', 0, 0.44, 0, 0.72, 0.11, 'suit'],
        ['cap', 0.08, 0.48, 0.18, 0.7, 0.04, 'arm'], ['cap', -0.08, 0.48, -0.16, 0.7, 0.04, 'arm'],
        ['cap', 0, 0.36, 0, 0.42, 0.04, 'skin'], ['ell', 0, 0.27, 0.09, 0.1, 'skin'], ['ell', 0.01, 0.2, 0.095, 0.06, 'hair'],
        ['rect', -0.08, 0.255, 0.16, 0.03, 'glasses', 22], ['dot', 0, 0.33, 'mouth', 30]
      ];
    }
    if (pose === 'wipe') {
      return [['cap', -0.05, 1, 0.06, 0.66, 0.05, 'suit'], ['cap', 0.08, 1, 0.24, 0.7, 0.05, 'suit'],
        ['ell', 0.07, 0.63, 0.05, 0.035, 'skin'], ['ell', 0.25, 0.67, 0.05, 0.035, 'skin']];
    }
    const b = (f % 2) * 0.02;
    return [
      ['cap', 0.1, 0.58, 0.2, 0.76, 0.06, 'suit'], ['cap', 0.2, 0.76, 0.17, 0.96, 0.052, 'suit'],
      ['cap', -0.06, 0.58, -0.2, 0.74, 0.06, 'suit'], ['cap', -0.2, 0.74, -0.22, 0.96, 0.052, 'suit'],
      ['ell', 0.17, 0.975, 0.075, 0.028, 'skin'], ['ell', -0.24, 0.975, 0.075, 0.028, 'skin'],
      ['cap', 0.02, 0.37, 0.04, 0.58, 0.1, 'suit'], ['rect', -0.03, 0.47, 0.11, 0.015, 'trim', 34],
      ['cap', 0.08, 0.39, 0.34, 0.31 + b, 0.036, 'arm'], ['cap', -0.04, 0.41, -0.35, 0.47 - b, 0.036, 'arm'],
      ['ell', 0.36, 0.3 + b, 0.036, 0.036, 'skin'], ['ell', -0.37, 0.48 - b, 0.036, 0.036, 'skin'],
      ['cap', 0, 0.3, 0.01, 0.35, 0.035, 'skin'],
      ['ell', -0.01, 0.2, 0.088, 0.1, 'skin'], ['ell', 0.01, 0.135, 0.092, 0.058, 'hair'],
      ['rect', -0.1, 0.18, 0.1, 0.028, 'glasses', 22], ['dot', -0.06, 0.255, 'mouth', 30]
    ];
}

const RIGS = {
  surfer(pose, f, pal) { return (pal.board ? BOARD[pose] || [] : []).concat(surferBody(pose, f)); },
  singer(pose, f) {
    const open = pose === 'open', snap = f % 2;
    return [
      ['cap', -0.07, 0.62, -0.075, 0.93, 0.048, 'pants'], ['cap', 0.07, 0.62, 0.075, 0.93, 0.048, 'pants'],
      ['ell', -0.1, 0.965, 0.075, 0.032, 'shoe'], ['ell', 0.1, 0.965, 0.075, 0.032, 'shoe'],
      ['rect', -0.155, 0.3, 0.31, 0.36, 'jacket'], ['tri', -0.07, 0.3, 0.07, 0.3, 0, 0.46, 'shirt'],
      ['rect', -0.04, 0.305, 0.08, 0.03, 'tie', 20], ['dot', 0, 0.52, 'button', 26], ['dot', 0, 0.6, 'button', 26],
      snap ? ['cap', -0.15, 0.33, -0.22, 0.58, 0.042, 'jacket'] : ['cap', -0.15, 0.33, -0.25, 0.44, 0.042, 'jacket'],
      snap ? ['cap', 0.15, 0.33, 0.25, 0.44, 0.042, 'jacket'] : ['cap', 0.15, 0.33, 0.22, 0.58, 0.042, 'jacket'],
      snap ? ['ell', -0.225, 0.6, 0.04, 0.04, 'skin'] : ['ell', -0.26, 0.4, 0.04, 0.04, 'skin'],
      snap ? ['ell', 0.26, 0.4, 0.04, 0.04, 'skin'] : ['ell', 0.225, 0.6, 0.04, 0.04, 'skin'],
      ['cap', 0, 0.255, 0, 0.31, 0.04, 'skin'], ['ell', 0, 0.17, 0.1, 0.115, 'skin'],
      ['ell', 0.01, 0.075, 0.11, 0.055, 'hair'], ['ell', 0.06, 0.05, 0.065, 0.04, 'hair'],
      ['dot', -0.04, 0.16, 'eye', 18], ['dot', 0.035, 0.16, 'eye', 18],
      ['ell', 0, 0.225, 0.03, open ? 0.03 : 0.008, 'mouth']
    ];
  },
  coat(pose) {
    const gift = pose === 'gift';
    return [
      ['cap', -0.06, 0.72, -0.07, 0.94, 0.045, 'pants'], ['cap', 0.06, 0.72, 0.07, 0.94, 0.045, 'pants'],
      ['ell', -0.09, 0.965, 0.07, 0.03, 'shoe'], ['ell', 0.09, 0.965, 0.07, 0.03, 'shoe'],
      ['tri', -0.21, 0.8, 0.21, 0.8, 0, 0.36, 'coat'], ['rect', -0.15, 0.3, 0.3, 0.44, 'coat'],
      ['dot', 0.03, 0.45, 'button', 24], ['dot', 0.03, 0.55, 'button', 24], ['dot', 0.03, 0.65, 'button', 24],
      ['cap', -0.15, 0.33, -0.12, 0.55, 0.045, 'coat'], ['cap', 0.15, 0.33, 0.06, 0.53, 0.045, 'coat'],
      gift ? ['rect', -0.22, 0.47, 0.2, 0.15, 'gift'] : ['ell', -0.12, 0.57, 0.04, 0.04, 'skin'],
      gift ? ['rect', -0.13, 0.47, 0.025, 0.15, 'ribbon', 16] : ['ell', 0.06, 0.55, 0.04, 0.04, 'skin'],
      gift ? ['rect', -0.22, 0.53, 0.2, 0.025, 'ribbon', 16] : ['dot', 0, 0.5, 'none'],
      ['rect', -0.12, 0.26, 0.24, 0.07, 'scarf'], ['rect', 0.05, 0.3, 0.05, 0.16, 'scarf'],
      ['ell', 0, 0.17, 0.095, 0.11, 'skin'], ['ell', 0, 0.09, 0.105, 0.065, 'hat'], ['ell', 0, 0.025, 0.035, 0.03, 'pom', 18],
      ['dot', -0.035, 0.17, 'eye', 18], ['dot', 0.035, 0.17, 'eye', 18], ['dot', 0, 0.22, 'mouth', 26]
    ];
  },
  // The guitar is a little surfboard: board, stripe, then the neck toward the fretting hand.
  guitarist(pose, f) {
    const solo = pose === 'solo', strum = f % 2, C = [0.06, 0.55];
    const dir = solo ? [-0.85, -0.53] : [-0.98, -0.2], at = (d) => [C[0] + dir[0] * d, C[1] + dir[1] * d];
    const b0 = at(-0.16), b1 = at(0.07), n0 = at(0.07), n1 = at(0.46), hd = at(0.5), fret = at(0.36);
    return [
      ['cap', -0.06, 0.6, -0.16, 0.95, 0.05, 'suit'], ['cap', 0.06, 0.6, 0.15, 0.95, 0.05, 'suit'],
      ['ell', -0.19, 0.975, 0.08, 0.03, 'shoe'], ['ell', 0.18, 0.975, 0.08, 0.03, 'shoe'],
      ['cap', 0, solo ? 0.36 : 0.34, 0.01, 0.6, 0.11, 'suit'], ['tri', -0.05, 0.33, 0.05, 0.33, 0, 0.42, 'shirt'],
      ['rect', -0.02, 0.33, 0.04, 0.03, 'tie', 18],
      ['cap', b0[0], b0[1], b1[0], b1[1], 0.08, 'board'], ['cap', b0[0], b0[1], b1[0], b1[1], 0.018, 'stripe', 14],
      ['cap', n0[0], n0[1], n1[0], n1[1], 0.022, 'neck'], ['ell', hd[0], hd[1], 0.035, 0.03, 'neck'],
      ['cap', -0.08, 0.37, fret[0], fret[1], 0.04, 'suit'], ['ell', fret[0], fret[1], 0.04, 0.04, 'skin'],
      ['cap', 0.09, 0.38, 0.14, strum ? 0.48 : 0.56, 0.04, 'suit'], ['ell', 0.13, strum ? 0.5 : 0.58, 0.04, 0.04, 'skin'],
      ['cap', 0, 0.28, 0.005, 0.34, 0.04, 'skin'],
      ['ell', 0, solo ? 0.19 : 0.2, 0.09, 0.1, 'skin'], ['ell', 0.01, solo ? 0.12 : 0.13, 0.1, 0.06, 'hair'],
      ['rect', -0.08, solo ? 0.175 : 0.185, 0.16, 0.03, 'glasses', 16], ['dot', 0, solo ? 0.25 : 0.26, 'mouth', 28]
    ];
  },
  diver(pose, f) {
    if (pose === 'hang') {
      return [
        ['cap', -0.05, 0.62, -0.06, 0.95, 0.05, 'suit'], ['cap', 0.05, 0.62, 0.06, 0.95, 0.05, 'suit'],
        ['cap', 0, 0.35, 0, 0.62, 0.11, 'suit'],
        ['cap', -0.08, 0.37, -0.16, 0.05, 0.04, 'suit2'], ['cap', 0.08, 0.37, 0.16, 0.05, 0.04, 'suit2'],
        ['ell', 0, 0.24, 0.09, 0.1, 'helmet'], ['rect', -0.07, 0.24, 0.14, 0.035, 'goggles', 16]
      ];
    }
    const s = (f % 2) * 0.02;
    return [
      ['cap', -0.05, 0.6, -0.24, 0.9 + s, 0.055, 'suit'], ['cap', 0.05, 0.6, 0.24, 0.9 - s, 0.055, 'suit'],
      ['ell', -0.25, 0.94 + s, 0.05, 0.035, 'boot'], ['ell', 0.25, 0.94 - s, 0.05, 0.035, 'boot'],
      ['cap', 0, 0.36, 0, 0.62, 0.115, 'suit'], ['rect', -0.07, 0.4, 0.14, 0.2, 'rig', 20],
      ['cap', -0.08, 0.4, -0.34, 0.22 - s, 0.045, 'suit2'], ['cap', 0.08, 0.4, 0.34, 0.22 + s, 0.045, 'suit2'],
      ['ell', -0.36, 0.2 - s, 0.045, 0.045, 'glove'], ['ell', 0.36, 0.2 + s, 0.045, 0.045, 'glove'],
      ['ell', 0, 0.25, 0.09, 0.1, 'helmet'], ['rect', -0.07, 0.25, 0.14, 0.035, 'goggles', 16]
    ];
  },
  goblin(pose, f) {
    const fat = pose.indexOf('fat') === 0, look = pose.indexOf('look') > 0, bw = fat ? 0.5 : 0.36, chomp = f % 2;
    return [
      ['ell', -0.16, 0.95, 0.11, 0.05, 'dark'], ['ell', 0.16, 0.95, 0.11, 0.05, 'dark'],
      ['tri', -bw * 0.7, 0.45, -bw - 0.18, 0.12, -bw * 0.3, 0.38, 'body'], ['tri', bw * 0.7, 0.45, bw + 0.18, 0.12, bw * 0.3, 0.38, 'body'],
      ['ell', 0, 0.62, bw, 0.33, 'body'],
      ['ell', -0.13, 0.52, 0.085, 0.085, 'eye'], ['ell', 0.13, 0.52, 0.085, 0.085, 'eye'],
      ['ell', look ? -0.13 : -0.1, 0.53, 0.035, 0.04, 'pupil'], ['ell', look ? 0.13 : 0.16, 0.53, 0.035, 0.04, 'pupil'],
      ['ell', 0, 0.74, 0.15, chomp ? 0.09 : 0.025, 'mouth'],
      ['dot', -0.06, 0.68, 'tooth', 16], ['dot', 0.05, 0.68, 'tooth', 16],
      ['ell', -bw * 0.75, 0.66, 0.06, 0.04, 'blush', 22], ['ell', bw * 0.75, 0.66, 0.06, 0.04, 'blush', 22]
    ];
  },
  // Seen from above: eight panels around the tip.
  umbrella() {
    const parts = [], pt = (k) => [Math.cos(k * Math.PI / 4) * 0.5, 0.5 + Math.sin(k * Math.PI / 4) * 0.5];
    for (let k = 0; k < 8; k++) { const a = pt(k), b = pt(k + 1); parts.push(['tri', 0, 0.5, a[0], a[1], b[0], b[1], k % 2 ? 'b' : 'a']); }
    parts.push(['ell', 0, 0.5, 0.07, 0.07, 'tip', 8]);
    return parts;
  },
  can() {
    return [
      ['rect', -0.22, 0.1, 0.44, 0.86, 'body'], ['ell', 0, 0.96, 0.22, 0.04, 'body'], ['ell', 0, 0.1, 0.22, 0.07, 'lid'],
      ['rect', -0.22, 0.42, 0.44, 0.18, 'label'], ['rect', -0.14, 0.18, 0.06, 0.74, 'shine', 14], ['dot', 0.05, 0.08, 'tab', 18]
    ];
  },
  buoy() {
    const parts = [['ell', 0, 0.5, 0.5, 0.5, 'a']];
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + Math.PI / 4, d = 0.36;
      parts.push(['tri', 0, 0.5, Math.cos(a - d) * 0.5, 0.5 + Math.sin(a - d) * 0.5, Math.cos(a + d) * 0.5, 0.5 + Math.sin(a + d) * 0.5, 'b']);
    }
    parts.push(['ell', 0, 0.5, 0.24, 0.24, '_hole']);
    return parts;
  },
  chair() {
    const parts = [];
    for (let k = 0; k < 6; k++) parts.push(['rect', -0.5 + k / 6, 0, 1 / 6 + 0.002, 0.68, k % 2 ? 'b' : 'a']);
    parts.push(['rect', -0.53, 0.66, 1.06, 0.08, 'wood'], ['rect', -0.5, 0.74, 0.08, 0.26, 'wood'], ['rect', 0.42, 0.74, 0.08, 0.26, 'wood'],
      ['rect', -0.53, -0.03, 1.06, 0.05, 'wood', 14]);
    return parts;
  },
  note() {
    return [['ell', -0.14, 0.86, 0.17, 0.12, 'ink'], ['rect', 0, 0.12, 0.07, 0.74, 'ink'], ['tri', 0.02, 0.1, 0.36, 0.44, 0.07, 0.36, 'ink']];
  },
  heart() {
    return [['ell', -0.21, 0.32, 0.22, 0.22, 'ink'], ['ell', 0.21, 0.32, 0.22, 0.22, 'ink'], ['tri', -0.42, 0.4, 0.42, 0.4, 0, 0.98, 'ink'],
      ['ell', -0.25, 0.26, 0.07, 0.05, 'shine', 12]];
  },
  // A high-wing jump plane, nose to the right; the propeller blurs between two frames.
  plane(pose, f) {
    const parts = [
      ['tri', -0.98, 0.62, -0.66, 0.64, -1, 0.3, 'body'], ['rect', -1.02, 0.6, 0.3, 0.05, 'belly', 12],
      ['ell', 0.02, 0.66, 0.92, 0.14, 'body'], ['rect', -0.88, 0.58, 1.6, 0.16, 'body'],
      ['rect', -0.88, 0.72, 1.7, 0.06, 'belly'], ['rect', -0.86, 0.66, 1.66, 0.025, 'stripe', 14],
      ['ell', 0.66, 0.6, 0.14, 0.06, 'glass'], ['rect', -0.22, 0.6, 0.14, 0.13, 'door'],
      ['rect', -0.36, 0.5, 0.82, 0.05, 'wing'], ['cap', -0.02, 0.55, 0.12, 0.68, 0.012, 'belly', 16],
      ['cap', -0.05, 0.78, -0.1, 0.92, 0.02, 'belly', 14], ['ell', -0.1, 0.93, 0.05, 0.05, 'tyre', 10],
      ['cap', 0.55, 0.78, 0.58, 0.92, 0.02, 'belly', 14], ['ell', 0.58, 0.93, 0.05, 0.05, 'tyre', 10],
      ['rect', 0.93, f % 2 ? 0.46 : 0.6, 0.04, f % 2 ? 0.42 : 0.14, 'prop'], ['ell', 0.95, 0.67, 0.04, 0.05, 'belly']
    ];
    for (let k = 0; k < 4; k++) parts.push(['rect', 0.04 + k * 0.13, 0.61, 0.07, 0.05, 'glass', 10]);
    return parts;
  },
  car() {
    return [
      ['rect', -1.55, 0.35, 3.1, 0.42, 'body'],
      ['tri', -0.95, 0.36, 0.75, 0.36, -0.55, 0, 'body'], ['rect', -0.55, 0, 1, 0.36, 'body'], ['tri', 0.45, 0, 0.45, 0.36, 1.05, 0.36, 'body'],
      ['tri', -0.75, 0.33, -0.1, 0.33, -0.45, 0.06, 'glass'], ['rect', -0.45, 0.06, 0.35, 0.27, 'glass'],
      ['rect', 0, 0.06, 0.42, 0.27, 'glass'], ['tri', 0.42, 0.06, 0.42, 0.33, 0.85, 0.33, 'glass'],
      ['rect', -1.5, 0.55, 3, 0.06, 'stripe'], ['rect', -1.55, 0.72, 3.1, 0.05, 'trim', 14],
      ['ell', -0.95, 0.73, 0.27, 0.27, 'tyre'], ['ell', 0.95, 0.73, 0.27, 0.27, 'tyre'],
      ['ell', -0.95, 0.73, 0.12, 0.12, 'hub'], ['ell', 0.95, 0.73, 0.12, 0.12, 'hub'],
      ['rect', 1.47, 0.42, 0.1, 0.12, 'head'], ['rect', -1.58, 0.42, 0.1, 0.12, 'tail'],
      ['rect', -0.05, 0.4, 0.14, 0.03, 'trim', 18]
    ];
  }
};
const carPal = (p, blink) => ({ body: p.red, glass: mix(p.sky2, '#ffffff', 0.45), stripe: '#ffffff', tyre: '#141418', hub: '#c9ced6',
  head: blink ? '#ffa31a' : '#fff3a8', tail: blink ? '#ffa31a' : '#ff3030', trim: mix(p.red, '#000000', 0.35) });

// A retro sun on the pixel grid: a disc whose lower half is sliced by bands of the sky behind it.
function pxSun(K, x, y, r, p, sliced) {
  K.disc(x, y, r + 3, blend(null, p.sun, 0.25));
  K.disc(x, y, r, p.sun);
  if (sliced) for (let yy = y + 2; yy <= y + r; yy += 3) K.rect(x - r - 1, yy, r * 2 + 3, Math.max(1, Math.round((yy - y) / r * 2)), p.sky2);
}

// ------------------------------------------------------------------ screen
// VHS layer, kept calm for all-day viewing: soft scanlines, a faint ghost image, and a slow tracking band that rolls
// down about every twenty seconds.
function vhs(ctx, w, h, t) {
  const cv = ctx.canvas, dpr = cv.width / w;
  ctx.save();
  ctx.globalAlpha = 0.08; ctx.globalCompositeOperation = 'screen';
  ctx.drawImage(cv, 0, 0, cv.width, cv.height, 1.5, 0, w, h);
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,0.1)';
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  const cyc = (t * 0.05 + w * 0.0007) % 1;
  if (cyc < 0.12) {
    const y = Math.max(0, cyc / 0.12 * (h + 10) - 10), bh = Math.min(6, h - y);
    if (bh > 1) {
      ctx.drawImage(cv, 0, y * dpr, cv.width, bh * dpr, 2, y, w, bh);
      ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(0, y, w, bh);
    }
  }
}
// One grid pixel is 1.5 CSS px (density C): a bigger widget gets more pixels, never bigger ones. The scene draws on
// that grid with the day's palette, then the grid is blown up without smoothing and the VHS layer goes on top.
const GRID_CSS_PX = 1.5;
function pixScreen(canvas, render) {
  const S = CK.surface(canvas), low = newCanvas(), K = kit(low.getContext('2d'));
  return (dt, t) => {
    S.fit();
    const pd = Math.max(1, Math.round(GRID_CSS_PX * S.dpr));
    const lw = Math.max(16, Math.ceil(S.w * S.dpr / pd)), lh = Math.max(10, Math.ceil(S.h * S.dpr / pd));
    if (low.width !== lw || low.height !== lh) { low.width = lw; low.height = lh; }
    K.w = lw; K.h = lh;
    K.c.clearRect(0, 0, lw, lh);
    render(K, lw, lh, dt, t, dayPalette());
    const ctx = S.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(low, 0, 0, lw * pd, lh * pd);
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    vhs(ctx, S.w, S.h, t);
  };
}

// City Pop visualizer helpers (MIT, j0j0): the music read the way the City Pop scenes expect it, the shared
// drawings of the smooth scenes, and the two ways to put a scene on screen (smooth, or on the pack's pixel grid).
const MUS = VK.A;
const JP = JP_FONT;
function bandAvg(a, b) { const d = MUS.data || []; let s = 0; for (let i = a; i < b; i++) s += d[i] || 0; return s / ((b - a) * 255); }
// Log-spaced bands over bins 0-110; band 0 is bin 0, where the kick lives.
function bandOf(i, n) {
  const lo = Math.floor(Math.pow(111, i / n)) - 1, hi = Math.max(lo + 1, Math.floor(Math.pow(111, (i + 1) / n)) - 1);
  return bandAvg(Math.min(lo, 127), Math.min(hi, 128));
}
// The sixteenth inside the bar and the chord of a four-bar loop, counted on the beats the audio front-end finds.
let lastHitAt = 0;
function beatClock() {
  if (MUS.hit) lastHitAt = MUS.t;
  const period = MUS.bpm ? 60 / MUS.bpm : 0.55, frac = Math.min(0.999, (MUS.t - lastHitAt) / period), beat = MUS.beats % 4;
  MUS.step = beat * 4 + Math.floor(frac * 4);
  const bar = Math.floor(MUS.beats / 4) % 4;
  MUS.chord = bar === 3 && beat >= 2 ? 4 : bar;
}
function skyGrad(ctx, w, hz, p) { const g = ctx.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, p.sky1); g.addColorStop(1, p.sky2); ctx.fillStyle = g; ctx.fillRect(0, 0, w, hz + 1); }
function rrect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function palm(ctx, x, base, hgt, lean, col, t) {
  const tx = x + lean * hgt, ty = base - hgt;
  ctx.strokeStyle = col; ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2, hgt * 0.045);
  ctx.beginPath(); ctx.moveTo(x, base); ctx.quadraticCurveTo(x + lean * hgt * 0.2, base - hgt * 0.55, tx, ty); ctx.stroke();
  ctx.lineWidth = Math.max(2, hgt * 0.05);
  for (let k = 0; k < 7; k++) {
    const a = -Math.PI / 2 + (k - 3) * 0.48 + Math.sin(t * 1.3 + k) * 0.05, L = hgt * (0.42 - Math.abs(k - 3) * 0.03);
    const ex = tx + Math.cos(a) * L, ey = ty + Math.sin(a) * L + L * 0.55;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.quadraticCurveTo(tx + Math.cos(a) * L * 0.6, ty + Math.sin(a) * L * 0.7 - L * 0.1, ex, ey); ctx.stroke();
  }
}

// The renderer MOLTamp calls each frame, for a smooth scene drawn straight on the canvas.
function smoothVis(scene) {
  return function (ctx, data, W, H, colors, beat) {
    VK.frame(data, beat, colors);
    beatClock();
    scene(ctx, W, H, MUS.dt, MUS.t, dayPalette());
    vhs(ctx, W, H, MUS.t);
    VK.reset(ctx);
  };
}
// The same for a pixel scene: drawn on a grid of 1.5 CSS px pixels, then blown up without smoothing.
function pixVis(scene) {
  let low = null, K = null;
  return function (ctx, data, W, H, colors, beat) {
    VK.frame(data, beat, colors);
    beatClock();
    const lw = Math.max(16, Math.ceil(W / GRID_CSS_PX)), lh = Math.max(10, Math.ceil(H / GRID_CSS_PX));
    if (!low || low.width !== lw || low.height !== lh) { low = newCanvas(lw, lh); K = kit(low.getContext('2d')); }
    K.w = lw; K.h = lh;
    K.c.clearRect(0, 0, lw, lh);
    scene(K, lw, lh, MUS.dt, MUS.t, dayPalette());
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(low, 0, 0, lw * GRID_CSS_PX, lh * GRID_CSS_PX);
    ctx.restore();
    vhs(ctx, W, H, MUS.t);
    VK.reset(ctx);
  };
}

// Car EQ: the graphic equaliser of the coupe's car stereo, in the same ribbed black faceplate and chrome trim as the
// City Pop autoradio. Thirteen LED columns with falling peak hold, the dB scale and the band frequencies printed on
// the plastic, the LOUDNESS lamp on every beat and the tempo on a small amber LCD.
const EQ_FACE = '#0f1019', EQ_RIB = '#12131d', EQ_SILK = '#9aa0bd', EQ_DIM = '#5d6375', EQ_WIN = '#0a0806';
const EQ_LCD = '#e6a756', EQ_GHOST = '#2e2010', EQ_LCD_BG = '#1b1206';
// LEDs toned like the pack: amber at the bottom, light amber in the middle, red-orange for the last two.
const EQ_LED = ['#f0a040', '#ffd27a', '#ff5a36'].map(faded);
const EQ_OFF = EQ_LED.map((c) => mix(c, EQ_WIN, 0.86));
const EQ_FREQ = ['60', '150', '400', '1K', '2.4K', '6K', '15K'];
// Thirteen log-spaced columns over bins 0-99, each at least one bin wide; column 0 is bin 0, where the kick lives.
// The frequencies printed under every other column are the plastic's, as on the real thing.
const EQ_EDGES = (() => { const e = [0]; for (let i = 1; i <= 13; i++) e.push(Math.max(e[i - 1] + 1, Math.round(Math.pow(101, i / 13)) - 1)); return e; })();

function makeCarEq() {
  const N = 13, lvl = new Float32Array(N), peak = new Float32Array(N), hold = new Float32Array(N), avg = new Float32Array(3);
  // The display spans RANGE dB under a ceiling that follows the loudest band: it jumps up at once when the music
  // gets louder and sinks slowly, so the columns keep moving at any volume instead of sitting at the top.
  // The analyser's bytes are already decibels (about 70 dB from 0 to 255), so a band level is read as dB directly.
  const RANGE = 30, FULL_DB = 70, db = new Float32Array(N);
  let ceilDb = RANGE;
  return (K, w, h, dt) => {
    const u = Math.max(1, Math.min(Math.round(h / 110), Math.round(w / 200)));
    K.rect(0, 0, w, h, EQ_FACE);
    for (let y = 2; y < h; y += 3) K.rect(0, y, w, 1, EQ_RIB);
    K.rect(1, 1, w - 2, 1, '#9aa0b0'); K.rect(1, 1, 1, h - 2, '#7a7f8e'); K.rect(1, h - 2, w - 2, 1, '#3a3e4c'); K.rect(w - 2, 1, 1, h - 2, '#3a3e4c');

    // Top line: the model plate, the tempo LCD and the LOUDNESS lamp.
    const title = w > 150 * u ? 'GRAPHIC EQUALIZER' : 'EQUALIZER', titleEnd = 5 + K.textW(title, u) + 6;
    K.text(title, 5, 4, EQ_SILK, u);
    const loud = MUS.kick > 0.45, lt = 'LOUDNESS', rx = w - 5 - K.textW(lt, u), lamp = rx - 3 * u - 3;
    K.text(lt, rx, 4, loud ? EQ_LCD : EQ_DIM, u);
    K.rect(lamp, 4, 3 * u, 5 * u, loud ? '#ff6a3a' : '#3a1a12');
    const wide = w / h > 2.6, panelW = wide ? Math.min(Math.round(w * 0.2), 40 * u + 30) : 0;
    const bt = 'BPM ' + (MUS.bpm ? String(MUS.bpm) : '---'), btw = K.textW(bt, u) + 4;
    if (!panelW && lamp - 6 - btw > titleEnd) {
      const bx = lamp - 6 - btw;
      K.rect(bx, 2, btw, 5 * u + 4, EQ_LCD_BG); K.text(bt, bx + 2, 4, MUS.bpm ? EQ_LCD : EQ_GHOST, u);
    }

    // The LED window.
    const sw = K.textW('-20', u) + 4;
    const x0 = 5 + sw, y0 = 4 + 5 * u + 5, x1 = w - 5 - (panelW ? panelW + 6 : 0), y1 = h - 4 - 5 * u - 4;
    K.rect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2, '#3a3e4c'); K.rect(x0, y0, x1 - x0, y1 - y0, EQ_WIN);
    const dw = x1 - x0 - 4, dh = y1 - y0 - 4, cw = dw / N, SEG = Math.max(4, Math.min(16, Math.floor(dh / 3))), sh = dh / SEG;
    const mid = Math.round(SEG * 0.6);
    // Band levels in dB; the highs carry less energy, so a gentle tilt keeps the right side of the display alive.
    let loudest = 0;
    for (let i = 0; i < N; i++) { db[i] = bandAvg(EQ_EDGES[i], EQ_EDGES[i + 1]) * FULL_DB + i * 0.5; loudest = Math.max(loudest, db[i]); }
    ceilDb = loudest > ceilDb ? loudest : Math.max(RANGE, ceilDb - dt * 3);
    for (let i = 0; i < N; i++) {
      // A little headroom over the ceiling: only the real peaks reach the red segments.
      let v = Math.max(0, Math.min(1, (db[i] - (ceilDb - RANGE)) / (RANGE * 1.08)));
      // On real music bins 0-1 sit near full scale and a kick barely moves them: the three bass columns show their
      // swing around a slow average, plus the beat the audio front-end tracks.
      if (i < 3) {
        avg[i] += (v - avg[i]) * (1 - Math.exp(-dt / 1.5));
        if (v > 0.08) v = Math.max(0.05, Math.min(1, avg[i] + (v - avg[i]) * 2.2 + MUS.kick * 0.25));
      }
      lvl[i] += (v - lvl[i]) * (1 - Math.exp(-dt / (v > lvl[i] ? 0.04 : 0.16)));
      if (lvl[i] >= peak[i]) { peak[i] = lvl[i]; hold[i] = 0.7; } else { hold[i] -= dt; if (hold[i] <= 0) peak[i] = Math.max(0, peak[i] - dt * 0.5); }
      const n = Math.round(lvl[i] * SEG), pk = Math.min(SEG - 1, Math.round(peak[i] * SEG) - 1);
      for (let s = 0; s < SEG; s++) {
        const k = s >= SEG - 2 ? 2 : s >= mid ? 1 : 0, on = s < n || (s === pk && pk >= n && peak[i] > 0.04);
        K.rect(x0 + 2 + i * cw + 1, y0 + 2 + dh - (s + 1) * sh, cw - 2, sh - 1, on ? EQ_LED[k] : EQ_OFF[k]);
      }
    }
    [['+10', 0], ['0', 1 / 3], ['-10', 2 / 3], ['-20', 1]].forEach(([s, f]) => K.text(s, x0 - 3 - K.textW(s, u), y0 + 2 + f * (dh - 5 * u), EQ_SILK, u));
    K.text('HZ', x0 - 3 - K.textW('HZ', u), y1 + 3, EQ_DIM, u);
    EQ_FREQ.forEach((f, k) => { const cx = x0 + 2 + (k * 2 + 0.5) * cw; K.text(f, Math.round(cx - K.textW(f, u) / 2), y1 + 3, EQ_SILK, u); });

    // In a wide slot, the stereo's amber LCD: the preset and the tempo.
    if (panelW) {
      const px = x1 + 6, pw = w - 5 - px, py = y0, ph = y1 - y0;
      K.rect(px - 1, py - 1, pw + 2, ph + 2, '#3a2a10'); K.rect(px, py, pw, ph, EQ_LCD_BG);
      const rows = [['PRESET', 0, u, true], ['POP', 7 * u, 2 * u, true], [bt, 19 * u, u, !!MUS.bpm], ['LOUD', 26 * u, u, loud]];
      const top = py + Math.max(3, Math.round((ph - 31 * u) / 2));
      rows.forEach(([s, dy, sc, lit]) => {
        if (top + dy + 5 * sc <= py + ph - 2 && K.textW(s, sc) + 6 <= pw) K.text(s, px + Math.round((pw - K.textW(s, sc)) / 2), top + dy, lit ? EQ_LCD : EQ_GHOST, sc);
      });
    }
  };
}

module.exports = pixVis(makeCarEq());

;(function () {
  var render = module.exports;
  module.exports = function (ctx, data, W, H) { render.apply(this, arguments); VK.hint(ctx, W, H); };
})();

// audio-frontend v3 — shared input stage of the MOLTamp Widgets Galaxy visualizers (MIT, j0j0).
// MOLTamp hands over a 128-bin analyser spectrum (fftSize 256, smoothing 0.8, dB bytes): each bin spans ~187 Hz, so
// the kick lives in bins 0-2 only, bins 3-12 follow the bass line and off-beats, and loud masters pin bins 0-1 at 255.
// Measured on real music, a kick barely lifts those bins frame by frame, so beats are tracked rather than detected:
// tempo and phase are folded out of the last 8 s of low-end flux, every predicted beat is checked afterwards against
// the flux between beats, and flashes follow the predicted grid only while it holds (lock above 1.9, release below
// 1.4 or as soon as the low end goes quiet). Without a steady beat, only clear low-end hits flash. The spectrum itself
// is brought back to a usable range for the renderer (peaks tracked over ~4 s, raised to ~200/255, gain 1x-6x).
;(function () {
  var inner = module.exports;
  if (typeof inner !== 'function') return;
  var LOW = [1, 1, 1], HIST = 8, LOCK_ON = 1.9, LOCK_OFF = 1.4;
  var ref = 0, last = 0, out = null, prev = null, own = 0, sat = [0, 0, 0];
  var ts = [], os = [], wt = [], head = 0, nextEval = 0, slots = new Float64Array(24);
  var period = 0, phase = 0, lastPred = -1e9, pend = [], scored = [], lock = 0, locked = false;
  var fMean = 0, fVar = 0, cool = 0, act = 0, actSlow = 0;

  // Folds the weighted flux history over one beat period: returns the contrast of the strongest slot and its phase.
  function fold(P) {
    var S = slots.length, i, total = 0;
    for (i = 0; i < S; i++) slots[i] = 0;
    for (i = head; i < ts.length; i++) {
      var x = ts[i] / P;
      slots[Math.floor((x - Math.floor(x)) * S) % S] += wt[i];
      total += wt[i];
    }
    if (total <= 0) return null;
    var best = -1, at = 0, mean = total / S;
    for (i = 0; i < S; i++) {
      var v = slots[(i + S - 1) % S] + 2 * slots[i] + slots[(i + 1) % S];
      if (v > best) { best = v; at = i; }
    }
    var a = slots[(at + S - 1) % S], b = slots[at], c = slots[(at + 1) % S], den = a - 2 * b + c;
    var off = den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0;
    return { score: (best / 4 - mean) / mean, phase: ((at + off + 0.5) / S + 1) % 1 };
  }

  // Best tempo between 80 and 170 BPM (1 BPM steps, then 0.1 around the winner), with a mild pull toward 125 BPM
  // so that half and double tempos lose ties. Recent frames weigh more (3 s time constant) to follow tempo drifts.
  function evaluate(now) {
    while (head < ts.length && now - ts[head] > HIST) head++;
    if (head > 600) { ts = ts.slice(head); os = os.slice(head); wt = wt.slice(head); head = 0; }
    if (ts.length - head < 90) { period = 0; return; }
    for (var i = head; i < ts.length; i++) wt[i] = os[i] * Math.exp(-(now - ts[i]) / 3);
    var best = null, bpm;
    function consider(b) {
      var r = fold(60 / b);
      if (!r) return;
      var l = Math.log(b / 125) / Math.LN2;
      r.score *= Math.exp(-0.5 * l * l / 0.36);
      r.bpm = b;
      if (!best || r.score > best.score) best = r;
    }
    for (bpm = 80; bpm <= 170; bpm += 1) consider(bpm);
    if (!best) { period = 0; return; }
    var c0 = best.bpm;
    for (bpm = c0 - 1; bpm <= c0 + 1; bpm += 0.1) consider(bpm);
    period = 60 / best.bpm;
    phase = best.phase;
  }

  function meanIn(a, b) {
    var s = 0, c = 0;
    for (var i = ts.length - 1; i >= head && ts[i] > a; i--) if (ts[i] <= b) { s += os[i]; c++; }
    return c ? s / c : 0;
  }

  module.exports = function (ctx, data, W, H, colors, beat, waveData) {
    var now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    var dt = last ? Math.min(0.2, Math.max(0.001, now - last)) : 1 / 60;
    last = now;
    var src = beat || {}, hit = false, measured = false;
    if (data && data.length > 12) {
      var n = data.length, peak = 0, i, raw = data;
      if (!prev || prev.length !== n) prev = new Uint8Array(n);
      // Low-end flux (bins 0-2); a bin pinned at 255 most of the last ~4 s carries no information and is left out.
      var o = 0, wsum = 0, ks = 1 - Math.exp(-dt / 4);
      for (i = 0; i < LOW.length; i++) {
        sat[i] += ((raw[i] >= 254 ? 1 : 0) - sat[i]) * ks;
        if (sat[i] > 0.4) continue;
        wsum += LOW[i];
        var d = raw[i] - prev[i];
        if (d > 0) o += LOW[i] * d;
      }
      prev.set(raw);
      o = wsum ? o / (255 * wsum) : 0;
      ts.push(now); os.push(o); wt.push(0);
      if (now >= nextEval) { evaluate(now); nextEval = now + 0.25; }

      // Every predicted beat is checked once it has passed: flux on the beat against flux between beats.
      while (pend.length && now > pend[0][0] + pend[0][1] * 0.8 + 0.02) {
        var pb = pend.shift();
        scored.push([meanIn(pb[0] - 0.035, pb[0] + 0.05), meanIn(pb[0] + pb[1] * 0.2, pb[0] + pb[1] * 0.8)]);
        if (scored.length > 12) scored.shift();
        var on = 0, offb = 0;
        for (i = 0; i < scored.length; i++) { on += scored[i][0]; offb += scored[i][1]; }
        lock = scored.length < 4 ? 0 : offb > 0 ? on / offb : on > 0 ? 9 : 0;
      }
      var predicted = false;
      if (period > 0) {
        var tb = (Math.floor(now / period - phase) + phase) * period;
        if (tb > lastPred + 0.6 * period && now - tb < 0.1) {
          lastPred = tb;
          pend.push([tb, period]);
          predicted = true;
        }
      }
      // The low end going quiet (silence, a breakdown) drops the lock at once instead of after a dozen empty beats.
      act += (o - act) * (1 - Math.exp(-dt / 0.6));
      actSlow += (o - actSlow) * (1 - Math.exp(-dt / 6));
      if (act < actSlow * 0.2) { scored.length = 0; lock = 0; }
      locked = locked ? lock > LOCK_OFF : lock > LOCK_ON;

      var k = 1 - Math.exp(-dt / 1.0), diff = o - fMean;
      fMean += diff * k;
      fVar += (diff * diff - fVar) * k;
      cool -= dt;
      if (locked) hit = predicted;
      else if (o > fMean + 2.5 * Math.sqrt(fVar) + 0.01 && cool <= 0) { hit = true; cool = 0.3; }
      if (hit) own = 1;

      for (i = 1; i < n; i++) if (raw[i] > peak) peak = raw[i];
      ref = Math.max(peak, ref * Math.exp(-dt / 4));
      var gain = ref > 6 ? Math.max(1, Math.min(6, 200 / Math.max(ref, 24))) : 1;
      if (gain > 1.02) {
        if (!out || out.length !== n) out = new Uint8Array(n);
        for (i = 0; i < n; i++) { var v = raw[i] * gain; out[i] = v > 255 ? 255 : v; }
        data = out;
      }
      measured = true;
    }
    own *= Math.exp(-dt * 5);
    // MOLTamp's own flag fires off the beat on smoothed or compressed audio: with a spectrum to measure, only ours
    // counts; without one, MOLTamp's beat state passes through.
    var merged = measured
      ? { energy: src.energy, peak: src.peak, isBeat: hit, decay: own, tempo: locked ? 60 / period : 0, locked: locked }
      : src;
    return inner.call(this, ctx, data, W, H, colors, merged, waveData);
  };
})();
