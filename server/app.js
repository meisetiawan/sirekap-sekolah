'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exec } = require('child_process');
const { Store, stamp } = require('./store');
const { compute, sheetStatus } = require('./tally');
const { normalize, MAX_CAND, MIN_CAND, str } = require('./config');
const defaults = require('./defaults');
const { buildXlsx } = require('./xlsx');
const { describe, fmtTs, picksText, STATUS, SHEET } = require('./describe');

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3456;
const HOST = '127.0.0.1';
const OPEN = process.argv.includes('--open');
const DATA_DIR = process.env.SIREKAP_DATA || path.join(ROOT, 'data');

const store = new Store(DATA_DIR, { root: ROOT });
const MEDIA = store.mediaDir;

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (msg, status = 400) => { throw new ApiError(status, msg); };

// ---------- PIN & sesi ----------
const tokens = new Set();
let failCount = 0;
let lockUntil = 0;

function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(String(pin), salt, 32).toString('hex')}`;
}
function pinMatches(pin) {
  if (!store.cfg.pinHash) return false;
  const [s, h] = store.cfg.pinHash.split(':');
  const got = crypto.scryptSync(String(pin || ''), Buffer.from(s, 'hex'), 32);
  return crypto.timingSafeEqual(got, Buffer.from(h, 'hex'));
}
function verifyPin(pin) {
  if (!store.cfg.setupDone) return; // masih di wizard pertama kali
  const now = Date.now();
  if (now < lockUntil) fail(`Terlalu banyak PIN salah. Coba lagi dalam ${Math.ceil((lockUntil - now) / 1000)} detik.`, 429);
  if (pinMatches(pin)) { failCount = 0; return; }
  failCount += 1;
  store.append({ type: 'auth_fail' });
  broadcast();
  if (failCount >= 5) { lockUntil = now + 30000; failCount = 0; fail('PIN salah 5 kali. Dikunci 30 detik.', 429); }
  fail('PIN salah.', 403);
}
const validPinFormat = (pin) => /^\d{4,6}$/.test(String(pin || ''));

// ---------- Gambar (folder data/media) ----------
const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.ico': 'image/x-icon',
};
function versionOf(p) {
  try { const st = fs.statSync(p); return `${st.size}-${Math.floor(st.mtimeMs)}`; } catch (e) { return '0'; }
}
function mediaUrl(file) {
  if (!file) return null;
  const p = path.join(MEDIA, path.basename(file));
  if (!fs.existsSync(p)) return null;
  return `/media/file/${encodeURIComponent(path.basename(file))}?v=${versionOf(p)}`;
}
function candMeta() {
  const pair = store.cfg.candidateType === 'pasangan';
  return store.cfg.candidates.map((c) => ({
    no: c.no, name: c.name, name2: pair ? c.name2 : '',
    label: pair && c.name2 ? `${c.name} & ${c.name2}` : c.name,
    photo: mediaUrl(c.photo), photo2: pair ? mediaUrl(c.photo2) : null,
  }));
}
// Jenis berkas dari isi (bukan dari nama) agar hanya gambar yang diterima.
function imageExt(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  return null;
}
function saveMedia(base, b64) {
  const buf = Buffer.from(String(b64 || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (!buf.length) fail('Berkas kosong.');
  if (buf.length > 5 * 1024 * 1024) fail('Ukuran gambar maksimal 5 MB.');
  const ext = imageExt(buf);
  if (!ext) fail('Format gambar harus PNG, JPG, atau WEBP.');
  const name = `${base}-${stamp()}${ext}`;
  fs.writeFileSync(path.join(MEDIA, name), buf);
  return name;
}
// Hapus berkas media yang tidak dipakai lagi oleh pengaturan.
function pruneMedia() {
  const c = store.cfg;
  const used = new Set([...Object.values(c.media), ...c.candidates.flatMap((x) => [x.photo, x.photo2])].filter(Boolean));
  for (const f of fs.readdirSync(MEDIA)) {
    if (!used.has(f) && IMG_EXT.includes(path.extname(f).toLowerCase())) {
      try { fs.renameSync(path.join(MEDIA, f), path.join(store.backupDir, `media-lama-${f}`)); } catch (e) { /* abaikan */ }
    }
  }
}

// ---------- State ----------
function current() { return compute(store.events, store.cfg); }

function header() {
  const c = store.cfg;
  return {
    schoolName: c.schoolName, eyebrow: c.eyebrow, office: c.office, titleMain: c.titleMain, titleSub: c.titleSub,
    title: [c.titleMain, c.titleSub].filter(Boolean).join(' '),
    dayDate: c.dayDate, dateShort: c.dateShort, city: c.city, place: c.place, mode: store.mode,
    logoSekolah: mediaUrl(c.media.logoSekolah), logoPanitia: mediaUrl(c.media.logoPanitia), latar: mediaUrl(c.media.latar),
  };
}
function rules() {
  const c = store.cfg;
  return {
    seats: c.seats, minPick: c.minPick, maxPick: c.maxPick, blankValid: c.blankValid, tieText: c.tieText,
    candidateType: c.candidateType, count: c.candidates.length,
  };
}
function structureLocked() { return store.hasCountData('resmi') || store.hasCountData('latihan'); }

function publicState(s) {
  const base = {
    header: header(), candidates: candMeta(), rules: rules(), seats: store.cfg.seats, maxPick: store.cfg.maxPick, voters: s.stats.voters,
    screen: s.screen, final: s.final, sound: s.sound, volume: s.volume, showTally: s.showTally, popup: s.popup, lastFx: s.lastFx,
  };
  if (s.screen !== 'live') return base;
  return {
    ...base,
    live: {
      votes: Object.fromEntries(s.candidates.map((c) => [c.no, { votes: c.votes, rank: c.rank, zone: c.zone }])),
      ranking: s.ranking,
      tie: s.final ? s.tieRaw : s.tie,
      tieCandidates: s.tieCandidates,
      seatsContested: s.seatsContested,
      stats: s.stats,
      lastSheet: s.lastSheet,
      pop: s.popup && !s.final ? s.lastPop : null,
      tieNote: s.final ? s.tieNote : '',
    },
  };
}

function safeCfg() {
  const { pinHash, ...rest } = store.cfg;
  return rest;
}

function withDescriptions(s) {
  const byId = new Map(s.entries.map((e) => [e.id, e]));
  return store.events.map((e) => ({ seq: e.seq, ts: e.ts, type: e.type, desc: describe(e, byId, store.cfg) }));
}

function operatorState(s) {
  return {
    mode: store.mode, cfg: safeCfg(), header: header(), candidates: candMeta(), rules: rules(), state: s,
    log: withDescriptions(s), simulating: !!sim, locked: structureLocked(),
  };
}

// ---------- SSE ----------
const pubClients = new Set();
const opClients = new Set();
function sse(res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write('retry: 1500\n\n');
}
function broadcast() {
  const s = current();
  const pub = `data: ${JSON.stringify(publicState(s))}\n\n`;
  for (const r of pubClients) r.write(pub);
  if (opClients.size) {
    const op = `data: ${JSON.stringify(operatorState(s))}\n\n`;
    for (const c of opClients) {
      if (tokens.has(c.token)) c.res.write(op);
      else { c.res.end(); opClients.delete(c); }
    }
  }
}
function sendFx(fx) {
  const d = `event: fx\ndata: ${JSON.stringify({ fx })}\n\n`;
  for (const r of pubClients) r.write(d);
}
setInterval(() => {
  for (const r of pubClients) r.write(': ping\n\n');
  for (const c of opClients) c.res.write(': ping\n\n');
}, 15000).unref();

// ---------- Simulasi (khusus latihan) ----------
let sim = null;
function randomPicks() {
  const nos = store.cfg.candidates.map((c) => c.no);
  const { minPick, maxPick } = store.cfg;
  const weights = [9, 6, 8, 5, 7, 4, 6, 5, 7, 3, 6, 4];
  const r = Math.random();
  let k;
  if (r < 0.05) return [];
  if (r < 0.10) k = Math.min(nos.length, maxPick + 1 + Math.floor(Math.random() * 2));
  else {
    const q = Math.random();
    k = maxPick - (q < 0.72 ? 0 : q < 0.87 ? 1 : q < 0.96 ? 2 : 3);
    k = Math.max(minPick, Math.min(maxPick, k));
  }
  const pool = nos.map((no, i) => ({ no, w: weights[i] || 5 }));
  const out = [];
  while (out.length < k && pool.length) {
    const total = pool.reduce((a, b) => a + b.w, 0);
    let x = Math.random() * total;
    const idx = pool.findIndex((p) => { x -= p.w; return x <= 0; });
    out.push(pool.splice(idx < 0 ? 0 : idx, 1)[0].no);
  }
  return out.sort();
}
function stopSim(log = true) {
  if (!sim) return;
  clearInterval(sim);
  sim = null;
  if (log) store.append({ type: 'sim_stop' });
}
function startSim(count, interval) {
  stopSim(false);
  let left = count;
  store.append({ type: 'sim_start', count });
  sim = setInterval(() => {
    const s = current();
    if (left <= 0 || s.final || s.stats.counted >= s.stats.voters || store.mode !== 'latihan') {
      stopSim();
      broadcast();
      return;
    }
    store.append({ type: 'lembar_add', picks: randomPicks() });
    left -= 1;
    broadcast();
  }, interval);
}

// ---------- Aksi ----------
function assertCounting(s) { if (s.final) fail('Penghitungan sudah final. Buka kunci dulu di tab Laporan.'); }
function assertCapacity(s) {
  if (s.stats.counted >= s.stats.voters) fail(`Jumlah surat sudah mencapai batas pemilih (${s.stats.voters}). Input ditolak.`);
}
function validPicks(picks) {
  if (!Array.isArray(picks)) fail('Pilihan tidak valid.');
  const nos = new Set(store.cfg.candidates.map((c) => c.no));
  const uniq = [...new Set(picks.map(String))];
  if (uniq.some((p) => !nos.has(p))) fail('Nomor calon tidak dikenal.');
  return uniq.sort();
}
function needReason(r) {
  const t = String(r || '').trim();
  if (t.length < 3) fail('Alasan wajib diisi (minimal 3 huruf).');
  return t.slice(0, 500);
}
function findEntry(s, id) {
  const en = s.entries.find((e) => e.id === id);
  if (!en) fail('Entri tidak ditemukan.');
  return en;
}

const actions = {
  lembar_add(p, s) {
    assertCounting(s); const picks = validPicks(p.picks); assertCapacity(s);
    const ev = store.append({ type: 'lembar_add', picks });
    return { id: ev.id, no: s.stats.nextLembarNo };
  },
  lembar_edit(p, s) {
    assertCounting(s);
    const en = findEntry(s, p.target);
    if (en.kind !== 'lembar') fail('Hanya lembar yang bisa diubah.');
    if (en.voided) fail('Lembar ini sudah dibatalkan.');
    const picks = validPicks(p.picks);
    const reason = needReason(p.reason);
    if (picks.join() === en.picks.join()) fail('Isi lembar tidak berubah.');
    return store.append({ type: 'lembar_edit', target: en.id, picks, reason });
  },
  tally_vote(p, s) {
    assertCounting(s);
    if (!store.cfg.candidates.some((c) => c.no === p.cand)) fail('Nomor calon tidak dikenal.');
    return store.append({ type: 'tally_vote', cand: p.cand });
  },
  tally_sheet(p, s) {
    assertCounting(s);
    if (!['sah', 'blanko', 'tidak_sah'].includes(p.sheet)) fail('Jenis surat tidak dikenal.');
    assertCapacity(s);
    return store.append({ type: 'tally_sheet', sheet: p.sheet });
  },
  void(p, s) {
    assertCounting(s);
    const en = findEntry(s, p.target);
    if (en.voided) fail('Entri ini sudah dibatalkan.');
    return store.append({ type: 'void', target: en.id, reason: needReason(p.reason) });
  },
  display(p) {
    const ev = { type: 'display' };
    if ('screen' in p) {
      if (!['hidden', 'live'].includes(p.screen)) fail('Status layar tidak dikenal.');
      ev.screen = p.screen;
    }
    if ('sound' in p) ev.sound = !!p.sound;
    if ('volume' in p) ev.volume = Math.max(0, Math.min(1, Number(p.volume) || 0));
    if ('showTally' in p) ev.showTally = !!p.showTally;
    if ('popup' in p) ev.popup = !!p.popup;
    return store.append(ev);
  },
  sound_test() { sendFx('test'); return null; },
  finalize(p, s) {
    verifyPin(p.pin);
    if (s.final) fail('Penghitungan sudah final.');
    if (s.stats.counted === 0) fail('Belum ada surat yang dihitung.');
    return store.append({ type: 'finalize' });
  },
  unlock(p, s) {
    verifyPin(p.pin);
    if (!s.final) fail('Penghitungan belum final.');
    return store.append({ type: 'unlock', reason: needReason(p.reason) });
  },
  tie_note(p) {
    return store.append({ type: 'tie_note', text: String(p.text || '').slice(0, 2000) });
  },
  set_voters(p, s) {
    verifyPin(p.pin);
    const n = Number(p.value);
    if (!Number.isInteger(n) || n < 1 || n > 5000) fail('Jumlah pemilih tidak valid.');
    if (n < s.stats.counted) fail(`Tidak boleh lebih kecil dari surat yang sudah dihitung (${s.stats.counted}).`);
    if (n === s.stats.voters) fail('Jumlah pemilih tidak berubah.');
    return store.append({ type: 'setting', key: 'voters', from: s.stats.voters, value: n, reason: needReason(p.reason) });
  },
  // ----- Pengaturan identitas, calon, aturan, penandatangan -----
  set_identity(p) {
    verifyPin(p.pin);
    const v = p.identity || {};
    const keys = ['schoolName', 'city', 'eyebrow', 'office', 'titleMain', 'titleSub', 'dayDate', 'dateShort', 'place'];
    const changed = [];
    for (const k of keys) {
      if (!(k in v)) continue;
      const val = str(v[k], 200);
      if (['schoolName', 'titleMain', 'office'].includes(k) && !val) fail('Nama sekolah, nama pemilihan, dan jabatan yang dipilih wajib diisi.');
      if (val !== store.cfg[k]) { store.cfg[k] = val; changed.push(k); }
    }
    if (!changed.length) fail('Tidak ada yang berubah.');
    store.saveConfig();
    return store.append({ type: 'setting', key: 'identity', fields: changed });
  },
  set_media(p) {
    verifyPin(p.pin);
    const slot = String(p.slot || '');
    const MEDIA_SLOTS = { logoSekolah: 'logo-sekolah', logoPanitia: 'logo-panitia', latar: 'latar' };
    let what;
    if (slot in MEDIA_SLOTS) {
      store.cfg.media[slot] = p.data ? saveMedia(MEDIA_SLOTS[slot], p.data) : '';
      what = slot;
    } else if (slot === 'photo' || slot === 'photo2') {
      const c = store.cfg.candidates.find((x) => x.no === String(p.no));
      if (!c) fail('Nomor calon tidak dikenal.');
      c[slot] = p.data ? saveMedia(`calon-${c.no}-${slot === 'photo' ? 1 : 2}`, p.data) : '';
      what = `${slot === 'photo' ? 'foto' : 'foto wakil'} calon ${c.no}`;
    } else fail('Jenis gambar tidak dikenal.');
    store.saveConfig();
    pruneMedia();
    return store.append({ type: 'setting', key: 'media', what, removed: !p.data });
  },
  // Daftar calon lengkap. Sebelum ada data hitung: bebas (tambah/kurangi/urutkan/jenis).
  // Setelah ada data hitung: hanya penulisan nama (wajib alasan), nomor urut tetap.
  set_candidates(p, s) {
    if (s.final) fail('Penghitungan sudah final. Buka kunci dulu untuk mengubah data calon.');
    verifyPin(p.pin);
    const type = p.candidateType === 'pasangan' ? 'pasangan' : 'perorangan';
    const list = Array.isArray(p.candidates) ? p.candidates : [];
    if (list.length < MIN_CAND || list.length > MAX_CAND) fail(`Jumlah calon harus ${MIN_CAND}–${MAX_CAND}.`);
    const old = store.cfg.candidates;
    const next = list.map((x, i) => {
      const no = String(i + 1).padStart(2, '0');
      const name = str(x.name, 120);
      const name2 = type === 'pasangan' ? str(x.name2, 120) : '';
      if (!name) fail(`Nama calon ${no} tidak boleh kosong.`);
      if (type === 'pasangan' && !name2) fail(`Nama wakil pada pasangan ${no} tidak boleh kosong.`);
      // Foto ikut berpindah bila urutan diubah (from = nomor lama).
      const src = old.find((o) => o.no === String(x.from || ''));
      return { no, name, name2, photo: src ? src.photo : '', photo2: src ? src.photo2 : '' };
    });
    const locked = structureLocked();
    if (locked) {
      if (type !== store.cfg.candidateType || next.length !== old.length || next.some((c, i) => String(list[i].from || '') !== c.no)) {
        fail('Jumlah, urutan, dan jenis calon terkunci karena sudah ada data penghitungan. Reset data latihan & resmi dulu untuk mengubahnya.');
      }
    }
    const changes = [];
    next.forEach((c, i) => {
      const o = old.find((x) => x.no === String(list[i].from || '')) || {};
      const from = [o.name, o.name2].filter(Boolean).join(' & ');
      const to = [c.name, c.name2].filter(Boolean).join(' & ');
      if (o.no !== c.no || from !== to) changes.push({ no: c.no, from: o.no ? `${o.no !== c.no ? `(semula ${o.no}) ` : ''}${from}` : '(baru)', to });
    });
    const removed = old.filter((o) => !list.some((x) => String(x.from || '') === o.no)).map((o) => o.no);
    if (!changes.length && !removed.length && type === store.cfg.candidateType) fail('Tidak ada data calon yang berubah.');
    const reason = locked ? needReason(p.reason) : String(p.reason || '').trim().slice(0, 500);
    store.cfg.candidateType = type;
    store.cfg.candidates = next;
    // Aturan disesuaikan agar tetap masuk akal untuk jumlah calon baru.
    store.cfg = normalize(store.cfg);
    store.saveConfig();
    pruneMedia();
    return store.append({ type: 'setting', key: 'candidates', candidateType: type, changes, removed, reason });
  },
  set_rules(p) {
    verifyPin(p.pin);
    const r = p.rules || {};
    const c = store.cfg;
    const n = c.candidates.length;
    const next = {
      seats: Number(r.seats), minPick: Number(r.minPick), maxPick: Number(r.maxPick), blankValid: !!r.blankValid,
      tieText: str(r.tieText, 200) || 'diputuskan oleh Kepala Sekolah',
    };
    if (!Number.isInteger(next.seats) || next.seats < 1 || next.seats >= n) fail(`Jumlah terpilih harus 1 sampai ${n - 1} (kurang dari jumlah calon).`);
    if (!Number.isInteger(next.maxPick) || next.maxPick < 1 || next.maxPick > n) fail(`Maksimal coblosan harus 1 sampai ${n}.`);
    if (!Number.isInteger(next.minPick) || next.minPick < 1 || next.minPick > next.maxPick) fail('Minimal coblosan harus 1 sampai maksimal coblosan.');
    const keys = ['seats', 'minPick', 'maxPick', 'blankValid'];
    const changedCore = keys.filter((k) => next[k] !== c[k]);
    if (changedCore.length && structureLocked()) {
      fail('Aturan penghitungan terkunci karena sudah ada data penghitungan. Reset data latihan & resmi dulu untuk mengubahnya. (Teks aturan seri tetap bisa diubah.)');
    }
    if (!changedCore.length && next.tieText === c.tieText) fail('Aturan tidak berubah.');
    Object.assign(c, next);
    store.saveConfig();
    return store.append({ type: 'setting', key: 'rules', rules: next });
  },
  set_officials(p) {
    verifyPin(p.pin);
    const o = p.officials || {};
    const person = (x, need) => {
      const name = str(x && x.name, 120);
      if (need && !name) fail(`Nama ${need} tidak boleh kosong.`);
      return { name, nip: str(x && x.nip, 40) };
    };
    const saksi = (Array.isArray(o.saksi) ? o.saksi : []).slice(0, 4).map((x) => person(x));
    const a = o.anKetua || {};
    const an = { on: !!a.on, name: str(a.name, 120), jabatan: str(a.jabatan, 80), nip: str(a.nip, 40) };
    if (an.on && !an.name) fail('Isi nama yang menandatangani atas nama Ketua Panitia.');
    const g = o.pengesah || {};
    const pengesah = { on: !!g.on, jabatan: str(g.jabatan, 120), name: str(g.name, 120), nip: str(g.nip, 40) };
    if (pengesah.on && !pengesah.jabatan) fail('Isi jabatan pejabat yang mengesahkan (mis. Kepala Sekolah).');
    store.cfg.officials = { ketua: person(o.ketua), anKetua: an, saksi, pengesah };
    store.saveConfig();
    return store.append({ type: 'setting', key: 'penandatangan', anKetua: an.on ? an.name : null });
  },
  finish_setup(p, s) {
    if (store.cfg.setupDone) fail('Wizard sudah selesai.');
    const v = Number(p.voters);
    if (!Number.isInteger(v) || v < 1 || v > 100000) fail('Jumlah pemilih tidak valid.');
    store.cfg.voters = v;
    store.cfg.setupDone = true;
    store.saveConfig();
    if (s.stats.voters !== v) store.append({ type: 'setting', key: 'voters', from: s.stats.voters, value: v, reason: 'Wizard pengaturan awal' });
    return store.append({ type: 'setting', key: 'setup_done' });
  },
  rerun_setup(p) {
    verifyPin(p.pin);
    store.cfg.setupDone = false;
    store.saveConfig();
    return store.append({ type: 'setting', key: 'setup_rerun' });
  },
  set_mode(p) {
    verifyPin(p.pin);
    if (!['resmi', 'latihan'].includes(p.mode)) fail('Mode tidak dikenal.');
    if (p.mode === store.mode) fail('Sudah berada di mode tersebut.');
    stopSim();
    store.switchMode(p.mode);
    return store.append({ type: 'mode_switch', mode: p.mode });
  },
  reset(p) {
    let reason = String(p.reason || '').trim();
    if (store.mode === 'resmi') {
      verifyPin(p.pin);
      if (p.confirm !== 'RESET') fail('Ketik RESET (huruf besar) untuk konfirmasi.');
      reason = needReason(reason);
    }
    stopSim(false);
    const archived = store.resetMode();
    return store.append({ type: 'reset_start', reason, archived: archived ? path.basename(archived) : '' });
  },
  change_pin(p) {
    verifyPin(p.oldPin);
    if (!validPinFormat(p.newPin)) fail('PIN baru harus 4–6 angka.');
    store.cfg.pinHash = hashPin(p.newPin);
    store.saveConfig();
    return store.append({ type: 'setting', key: 'pin' });
  },
  simulate(p, s) {
    if (store.mode !== 'latihan') fail('Simulasi hanya tersedia di Mode Latihan.');
    assertCounting(s);
    const count = Math.max(1, Math.min(200, Number(p.count) || 20));
    const interval = Math.max(150, Math.min(5000, Number(p.interval) || 800));
    startSim(count, interval);
    return null;
  },
  simulate_stop() { stopSim(); return null; },
  backup_now() { return { file: path.basename(store.backup() || '') }; },
};

// ---------- Ekspor / impor pengaturan (berikut gambar) ----------
const SETTING_KEYS = ['schoolName', 'city', 'eyebrow', 'office', 'titleMain', 'titleSub', 'dayDate', 'dateShort', 'place',
  'voters', 'seats', 'minPick', 'maxPick', 'blankValid', 'tieText', 'candidateType', 'candidates', 'media', 'officials'];
function settingsExport() {
  const cfg = Object.fromEntries(SETTING_KEYS.map((k) => [k, store.cfg[k]]));
  const files = {};
  const names = [...Object.values(cfg.media), ...cfg.candidates.flatMap((c) => [c.photo, c.photo2])].filter(Boolean);
  for (const f of names) {
    const fp = path.join(MEDIA, f);
    if (fs.existsSync(fp)) files[f] = fs.readFileSync(fp).toString('base64');
  }
  return { app: 'sirekap', kind: 'pengaturan', version: 2, exportedAt: new Date().toISOString(), cfg, files };
}
function settingsImport(body) {
  verifyPin(body.pin);
  const d = body.data || {};
  if (d.app !== 'sirekap' || d.kind !== 'pengaturan' || !d.cfg) fail('Berkas ini bukan berkas pengaturan Sirekap.');
  if (structureLocked()) fail('Sudah ada data penghitungan. Reset data latihan & resmi dulu sebelum memuat pengaturan lain.');
  const renamed = {};
  for (const [name, b64] of Object.entries(d.files || {})) {
    const base = path.basename(name, path.extname(name)).replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'gambar';
    renamed[name] = saveMedia(base.replace(/-\d{8}-\d{6}$/, ''), b64);
  }
  const map = (f) => renamed[f] || '';
  const inc = { ...d.cfg };
  inc.media = Object.fromEntries(Object.entries(inc.media || {}).map(([k, v]) => [k, map(v)]));
  inc.candidates = (inc.candidates || []).map((c) => ({ ...c, photo: map(c.photo), photo2: map(c.photo2) }));
  const keep = { pinHash: store.cfg.pinHash, dataMode: store.cfg.dataMode, setupDone: true };
  const next = normalize({ ...defaults(), ...Object.fromEntries(SETTING_KEYS.filter((k) => k in inc).map((k) => [k, inc[k]])), ...keep });
  store.cfg = next;
  store.saveConfig();
  pruneMedia();
  const s = current();
  if (s.stats.voters !== next.voters) store.append({ type: 'setting', key: 'voters', from: s.stats.voters, value: next.voters, reason: 'Memuat berkas pengaturan' });
  store.append({ type: 'setting', key: 'import' });
}

// ---------- Laporan ----------
function keterangan(c, s) {
  if (s.final) return c.zone === 'in' ? 'Terpilih' : c.zone === 'tie' ? 'SERI' : '-';
  const top = store.cfg.seats === 1 ? 'Unggul (sementara)' : `${store.cfg.seats} besar (sementara)`;
  return c.zone === 'in' ? top : c.zone === 'tie' && s.tie ? 'SERI (sementara)' : '-';
}

function reportData() {
  const s = current();
  return {
    generatedAt: new Date().toISOString(), mode: store.mode, cfg: safeCfg(), header: header(),
    candidates: candMeta(), rules: rules(), state: { ...s, keterangan: Object.fromEntries(s.candidates.map((c) => [c.no, keterangan(c, s)])) },
    log: withDescriptions(s),
  };
}

function fileSlug() {
  return (store.cfg.titleMain || 'Pemilihan').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'Pemilihan';
}

function exportXlsx() {
  const s = current();
  const c = store.cfg;
  const byNo = Object.fromEntries(s.candidates.map((x) => [x.no, x]));
  const status = s.final ? 'FINAL' : 'BELUM FINAL (sementara)';
  const modeLbl = store.mode === 'resmi' ? 'DATA RESMI' : 'DATA LATIHAN';
  const meta = Object.fromEntries(candMeta().map((x) => [x.no, x]));
  const pair = c.candidateType === 'pasangan';
  const rekap = {
    name: 'Rekap Calon', widths: [10, pair ? 56 : 34, 10, 12, 34],
    rows: [
      [header().title], [`${c.dayDate} – ${c.place}`], [`${modeLbl} – ${status}`], [],
      ['No. Urut', pair ? 'Pasangan Calon' : 'Nama Calon', 'Suara', 'Peringkat', 'Keterangan'],
      ...c.candidates.map((x) => [x.no, meta[x.no].label, byNo[x.no].votes, byNo[x.no].rank, keterangan(byNo[x.no], s)]),
      [],
      ['', 'Urutan peringkat'],
      ...s.ranking.map((no, i) => [i + 1, `${no} – ${meta[no].label}`, byNo[no].votes]),
    ],
    boldRows: new Set([0, 4, 6 + c.candidates.length]),
  };
  if (s.tieNote) rekap.rows.push([], ['', 'Catatan keputusan penyelesaian SERI'], ['', s.tieNote]);
  const lembar = {
    name: 'Daftar Lembar', widths: [11, 14, 20, 26, 14, 12, 34, 40],
    rows: [['No. Lembar', 'Sumber', 'Waktu', 'Pilihan', 'Status', 'Dibatalkan', 'Alasan Pembatalan', 'Riwayat Perubahan']],
    boldRows: new Set([0]),
  };
  for (const en of s.entries) {
    const hist = (en.history || []).map((h) => `${fmtTs(h.ts)}: dari [${picksText(h.picks)}] – ${h.reason}`).join(' | ');
    if (en.kind === 'lembar') lembar.rows.push([en.no, 'Per lembar', fmtTs(en.ts), picksText(en.picks), STATUS[en.status], en.voided ? 'Ya' : '', en.voidReason || '', hist]);
    else if (en.kind === 'vote') lembar.rows.push(['-', 'Tally suara', fmtTs(en.ts), `Calon ${en.cand}`, '', en.voided ? 'Ya' : '', en.voidReason || '', '']);
    else lembar.rows.push(['-', 'Tally surat', fmtTs(en.ts), '', SHEET[en.sheet], en.voided ? 'Ya' : '', en.voidReason || '', '']);
  }
  const log = {
    name: 'Log Audit', widths: [7, 20, 16, 90],
    rows: [['Urutan', 'Waktu', 'Jenis', 'Keterangan'], ...withDescriptions(s).map((l) => [l.seq, fmtTs(l.ts), l.type, l.desc])],
    boldRows: new Set([0]),
  };
  const st = s.stats;
  const stat = {
    name: 'Statistik', widths: [40, 20],
    rows: [
      ['Statistik', 'Nilai'],
      ['Jumlah pemilih (DPT)', st.voters], ['Surat dihitung', st.counted], ['Surat sah (berisi)', st.sah],
      ['Surat blanko (sah)', st.blanko], ['Surat tidak sah', st.tidakSah], ['Total suara sah untuk calon', st.totalVotes],
      ['Selisih terhadap DPT', st.remaining], ['Jumlah koreksi (pembatalan/perubahan)', st.corrections],
      ['Input pertama', fmtTs(st.firstTs)], ['Input terakhir', fmtTs(st.lastTs)], ['Waktu finalisasi', fmtTs(s.finalTs)],
      ['Status', status], ['Mode data', modeLbl], ['Diekspor pada', fmtTs(new Date().toISOString())],
    ],
    boldRows: new Set([0]),
  };
  return buildXlsx([rekap, lembar, log, stat]);
}

// ---------- HTTP ----------
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function sendFile(res, file, extraHeaders = {}) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('Tidak ditemukan'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...extraHeaders });
    res.end(buf);
  });
}
function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new ApiError(413, 'Data terlalu besar.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(new ApiError(400, 'JSON tidak valid.')); }
    });
    req.on('error', reject);
  });
}
function tokenOf(req, url) { return req.headers['x-token'] || url.searchParams.get('token') || ''; }
function requireAuth(req, url) {
  const t = tokenOf(req, url);
  if (!tokens.has(t)) fail('Sesi berakhir. Silakan masukkan PIN lagi.', 401);
  return t;
}
function insideDir(dir, rel) {
  const p = path.normalize(path.join(dir, rel));
  return p.startsWith(dir + path.sep) ? p : null;
}
function newToken() { const t = crypto.randomBytes(24).toString('hex'); tokens.add(t); return t; }

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;
  const m = req.method;

  if (m === 'GET') {
    if (p === '/') { res.writeHead(302, { Location: '/operator' }); res.end(); return; }
    if (p === '/operator' || p === '/layar' || p === '/berita-acara') { sendFile(res, path.join(PUBLIC, `${p.slice(1)}.html`)); return; }
    if (p.startsWith('/static/')) {
      const f = insideDir(PUBLIC, decodeURIComponent(p.slice(8)));
      if (f) { sendFile(res, f); return; }
    }
    if (p.startsWith('/media/file/')) {
      const f = insideDir(MEDIA, path.basename(decodeURIComponent(p.slice(12))));
      if (f && IMG_EXT.includes(path.extname(f).toLowerCase())) { sendFile(res, f, { 'Cache-Control': 'max-age=86400' }); return; }
      res.writeHead(404); res.end(); return;
    }
    if (p === '/api/public/stream') {
      sse(res);
      pubClients.add(res);
      res.write(`data: ${JSON.stringify(publicState(current()))}\n\n`);
      req.on('close', () => pubClients.delete(res));
      return;
    }
    if (p === '/api/session') {
      sendJson(res, 200, { hasPin: !!store.cfg.pinHash, valid: tokens.has(tokenOf(req, url)), mode: store.mode });
      return;
    }
    if (p === '/api/stream') {
      const token = requireAuth(req, url);
      sse(res);
      const client = { res, token };
      opClients.add(client);
      res.write(`data: ${JSON.stringify(operatorState(current()))}\n\n`);
      req.on('close', () => opClients.delete(client));
      return;
    }
    if (p === '/api/report') { requireAuth(req, url); sendJson(res, 200, reportData()); return; }
    if (p === '/api/export.xlsx') {
      requireAuth(req, url);
      const buf = exportXlsx();
      store.append({ type: 'export', what: 'Excel' });
      broadcast();
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="Rekap-${fileSlug()}-${store.mode}-${stamp()}.xlsx"`,
        'Cache-Control': 'no-store',
      });
      res.end(buf);
      return;
    }
    if (p === '/api/settings-export.json') {
      requireAuth(req, url);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="Pengaturan-Sirekap-${stamp()}.json"`,
      });
      res.end(JSON.stringify(settingsExport(), null, 1));
      store.append({ type: 'export', what: 'pengaturan' });
      broadcast();
      return;
    }
    if (p === '/api/backup.json') {
      requireAuth(req, url);
      store.append({ type: 'export', what: 'cadangan JSON' });
      broadcast();
      const body = JSON.stringify({ exportedAt: new Date().toISOString(), mode: store.mode, cfg: safeCfg(), events: store.events }, null, 1);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="Cadangan-Sirekap-${store.mode}-${stamp()}.json"`,
      });
      res.end(body);
      return;
    }
  }

  if (m === 'POST') {
    if (p === '/api/setup-pin') {
      if (store.cfg.pinHash) fail('PIN sudah pernah dibuat.', 409);
      const body = await readBody(req);
      if (!validPinFormat(body.pin)) fail('PIN harus 4–6 angka.');
      store.cfg.pinHash = hashPin(body.pin);
      store.saveConfig();
      store.append({ type: 'setting', key: 'pin' });
      broadcast();
      sendJson(res, 200, { token: newToken() });
      return;
    }
    if (p === '/api/login') {
      const body = await readBody(req);
      verifyPin(body.pin);
      store.append({ type: 'login' });
      broadcast();
      sendJson(res, 200, { token: newToken() });
      return;
    }
    if (p === '/api/logout') {
      tokens.delete(tokenOf(req, url));
      sendJson(res, 200, { ok: true });
      return;
    }
    if (p === '/api/settings-import') {
      requireAuth(req, url);
      const body = await readBody(req, 80e6);
      settingsImport(body);
      broadcast();
      sendJson(res, 200, { ok: true });
      return;
    }
    if (p === '/api/action') {
      requireAuth(req, url);
      const body = await readBody(req, 8e6);
      const fn = actions[body.type];
      if (!fn) fail('Aksi tidak dikenal.');
      const result = fn(body, current());
      broadcast();
      sendJson(res, 200, { ok: true, result });
      return;
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Tidak ditemukan');
}

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    const code = err.status || 500;
    if (code === 500) console.error(err);
    if (!res.headersSent) sendJson(res, code, { error: code === 500 ? `Kesalahan server: ${err.message}` : err.message });
    else res.end();
  });
});

function openBrowser() {
  if (process.platform === 'win32') exec(`start "" "http://localhost:${PORT}/operator"`);
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`Aplikasi sudah berjalan di http://localhost:${PORT} — membuka browser.`);
    if (OPEN) openBrowser();
    setTimeout(() => process.exit(0), 500);
    return;
  }
  throw err;
});

server.listen(PORT, HOST, () => {
  console.log('==============================================');
  console.log(` SIREKAP – ${store.cfg.titleMain}`);
  console.log(` Operator : http://localhost:${PORT}/operator`);
  console.log(` Layar LCD: http://localhost:${PORT}/layar`);
  console.log(` Mode data: ${store.mode.toUpperCase()}`);
  console.log(' JANGAN TUTUP jendela ini selama penghitungan.');
  console.log('==============================================');
  if (OPEN) openBrowser();
});

function shutdown() {
  try { store.backup(); } catch (e) { /* abaikan */ }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { server, store };
