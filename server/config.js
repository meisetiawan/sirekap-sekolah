'use strict';
// Normalisasi & migrasi pengaturan. Versi 1 (khusus satu sekolah) dipindahkan
// otomatis ke skema 2, termasuk menyalin logo/foto lama ke data/media.
const fs = require('fs');
const path = require('path');
const defaults = require('./defaults');

const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
const MAX_CAND = 12;
const MIN_CAND = 2;

const str = (v, max = 200) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const int = (v, d) => (Number.isInteger(Number(v)) ? Number(v) : d);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const pad2 = (n) => String(n).padStart(2, '0');

function person(o) { return { name: str(o && o.name, 120), nip: str(o && o.nip, 40) }; }

// Pastikan semua kolom ada & masuk akal. Tidak membuang data yang dikenal.
function normalize(cfg) {
  const d = defaults();
  const c = { ...d, ...cfg };
  for (const k of ['schoolName', 'city', 'eyebrow', 'office', 'titleMain', 'titleSub', 'dayDate', 'dateShort', 'place', 'tieText']) c[k] = str(c[k], 200);
  c.candidateType = c.candidateType === 'pasangan' ? 'pasangan' : 'perorangan';
  const list = Array.isArray(c.candidates) && c.candidates.length ? c.candidates : d.candidates;
  c.candidates = list.slice(0, MAX_CAND).map((x, i) => ({
    no: pad2(i + 1),
    name: str(x.name, 120) || `Calon ${i + 1}`,
    name2: str(x.name2, 120),
    photo: path.basename(str(x.photo, 200)),
    photo2: path.basename(str(x.photo2, 200)),
  }));
  const n = c.candidates.length;
  c.voters = clamp(int(c.voters, d.voters), 1, 100000);
  c.seats = clamp(int(c.seats, 1), 1, Math.max(1, n - 1));
  c.maxPick = clamp(int(c.maxPick, 1), 1, n);
  c.minPick = clamp(int(c.minPick, 1), 1, c.maxPick);
  c.blankValid = !!c.blankValid;
  c.media = { ...d.media, ...(c.media || {}) };
  for (const k of Object.keys(c.media)) c.media[k] = path.basename(str(c.media[k], 200));
  const o = c.officials || {};
  c.officials = {
    ketua: person(o.ketua),
    anKetua: { on: !!(o.anKetua && o.anKetua.on), ...person(o.anKetua), jabatan: str(o.anKetua && o.anKetua.jabatan, 80) },
    saksi: (Array.isArray(o.saksi) ? o.saksi : d.officials.saksi).slice(0, 4).map(person),
    pengesah: {
      on: o.pengesah ? o.pengesah.on !== false : true,
      jabatan: str(o.pengesah && o.pengesah.jabatan, 120) || `Kepala ${c.schoolName}`,
      ...person(o.pengesah),
    },
  };
  c.schemaVersion = 2;
  c.setupDone = !!c.setupDone;
  delete c.title;
  delete c.photoMap;
  return c;
}

function findImage(dir, base) {
  for (const ext of IMG_EXT) {
    const p = path.join(dir, base + ext);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

// Salin berkas lama ke data/media dengan nama baru; kembalikan nama berkas atau ''.
function adopt(src, mediaDir, base) {
  if (!src || !fs.existsSync(src)) return '';
  fs.mkdirSync(mediaDir, { recursive: true });
  const name = `${base}${path.extname(src).toLowerCase()}`;
  fs.copyFileSync(src, path.join(mediaDir, name));
  return name;
}

// Pengaturan versi 1 → versi 2.
function migrateV1(saved, { root, mediaDir }) {
  const c = { ...saved };
  const assets = path.join(root, 'assets');
  const foto = path.join(assets, 'foto');
  const photoMap = saved.photoMap || {};
  c.candidateType = 'perorangan';
  c.candidates = (saved.candidates || []).map((x) => {
    const mapped = photoMap[x.no] ? path.join(foto, path.basename(photoMap[x.no])) : null;
    const src = (mapped && fs.existsSync(mapped) ? mapped : null) || findImage(assets, x.no) || findImage(foto, x.no);
    return { name: x.name, name2: '', photo: adopt(src, mediaDir, `calon-${x.no}-1`), photo2: '' };
  });
  c.media = {
    logoSekolah: adopt(findImage(assets, 'logo_sma_1'), mediaDir, 'logo-sekolah'),
    logoPanitia: adopt(findImage(assets, 'panitia'), mediaDir, 'logo-panitia'),
    latar: adopt(findImage(path.join(root, 'public'), 'latar-sekolah'), mediaDir, 'latar'),
  };
  if (/wakil kepala/i.test(`${saved.titleMain || ''} ${saved.eyebrow || ''}`)) c.office = 'Wakil Kepala Sekolah';
  c.minPick = 1;
  c.blankValid = true; // aturan versi 1: tanpa coblosan = blanko (sah)
  c.tieText = 'diputuskan oleh Kepala Sekolah';
  const o = saved.officials || {};
  c.officials = {
    ketua: o.ketua,
    anKetua: o.anKetua,
    saksi: [o.saksi1, o.saksi2].filter(Boolean),
    pengesah: { on: true, jabatan: `Kepala ${saved.schoolName || ''}`.trim(), ...(o.kepsek || {}) },
  };
  c.setupDone = true;
  return c;
}

module.exports = { normalize, migrateV1, MAX_CAND, MIN_CAND, IMG_EXT, str, pad2 };
