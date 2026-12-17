'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { compute } = require('../server/tally');
const defaults = require('../server/defaults');
const { normalize, migrateV1 } = require('../server/config');
const { describe } = require('../server/describe');

// Contoh pemilihan 8 calon, 4 kursi, maks. 4 coblosan, surat kosong = blanko (sah).
const cfg = normalize({
  ...defaults(), voters: 90, seats: 4, minPick: 1, maxPick: 4, blankValid: true,
  candidates: Array.from({ length: 8 }, (_, i) => ({ name: `Calon ${i + 1}` })),
});
let seq = 0;
const ev = (o) => ({ seq: ++seq, ts: new Date(2026, 11, 17, 9, 0, seq).toISOString(), ...o });
const lembar = (id, picks) => ev({ type: 'lembar_add', id, picks });
const votes = (s) => Object.fromEntries(s.candidates.map((c) => [c.no, c.votes]));

test('status surat: 0 blanko, 1-4 sah, >4 tidak sah', () => {
  const s = compute([
    lembar('a', []),
    lembar('b', ['01']),
    lembar('c', ['01', '02', '03', '04']),
    lembar('d', ['01', '02', '03', '04', '05']),
  ], cfg);
  assert.deepStrictEqual([s.stats.blanko, s.stats.sah, s.stats.tidakSah, s.stats.counted], [1, 2, 1, 4]);
  assert.strictEqual(votes(s)['01'], 2, 'lembar tidak sah tidak menambah suara');
  assert.strictEqual(votes(s)['05'], 0);
  assert.strictEqual(s.stats.totalVotes, 5);
});

test('pembatalan mengeluarkan lembar dari hitungan, nomor lembar tetap', () => {
  const s = compute([
    lembar('a', ['01', '02']),
    lembar('b', ['01']),
    ev({ type: 'void', target: 'a', reason: 'salah input' }),
    lembar('c', ['03']),
  ], cfg);
  assert.strictEqual(votes(s)['01'], 1);
  assert.strictEqual(votes(s)['02'], 0);
  assert.strictEqual(s.stats.counted, 2);
  assert.strictEqual(s.entries.find((e) => e.id === 'c').no, 3);
  assert.strictEqual(s.stats.corrections, 1);
});

test('ubah lembar menyimpan riwayat dan menghitung ulang status', () => {
  const s = compute([
    lembar('a', ['01', '02']),
    ev({ type: 'lembar_edit', target: 'a', picks: ['01', '02', '03', '04', '05'], reason: 'ternyata 5 coblosan' }),
  ], cfg);
  assert.strictEqual(s.stats.tidakSah, 1);
  assert.strictEqual(s.stats.totalVotes, 0);
  assert.strictEqual(s.entries[0].history.length, 1);
});

test('peringkat kompetisi dan SERI di batas kursi ke-4', () => {
  const evs = [];
  const put = (no, n) => { for (let i = 0; i < n; i += 1) evs.push(ev({ type: 'tally_vote', id: `${no}-${i}`, cand: no })); };
  put('01', 6); put('02', 5); put('03', 4); put('04', 3); put('05', 3); put('06', 1);
  const s = compute(evs, cfg);
  const z = Object.fromEntries(s.candidates.map((c) => [c.no, [c.rank, c.zone]]));
  assert.deepStrictEqual(z['01'], [1, 'in']);
  assert.deepStrictEqual(z['03'], [3, 'in']);
  assert.deepStrictEqual(z['04'], [4, 'tie']);
  assert.deepStrictEqual(z['05'], [4, 'tie']);
  assert.deepStrictEqual(z['06'], [6, 'out']);
  assert.strictEqual(s.tie, true);
  assert.strictEqual(s.seatsContested, 1);
});

test('tanpa seri: 4 teratas terpilih', () => {
  const evs = [];
  const put = (no, n) => { for (let i = 0; i < n; i += 1) evs.push(ev({ type: 'tally_vote', id: `x${no}-${i}`, cand: no })); };
  put('01', 5); put('02', 5); put('03', 4); put('04', 3); put('05', 2);
  const s = compute(evs, cfg);
  const z = Object.fromEntries(s.candidates.map((c) => [c.no, [c.rank, c.zone]]));
  assert.deepStrictEqual(z['01'], [1, 'in']);
  assert.deepStrictEqual(z['02'], [1, 'in']);
  assert.deepStrictEqual(z['03'], [3, 'in']);
  assert.deepStrictEqual(z['04'], [4, 'in']);
  assert.deepStrictEqual(z['05'], [5, 'out']);
  assert.strictEqual(s.tie, false);
});

test('awal penghitungan (semua 0) tidak dianggap seri untuk tampilan', () => {
  const s = compute([], cfg);
  assert.strictEqual(s.tie, false);
  assert.strictEqual(s.tieRaw, true);
});

test('tally surat + peringatan konsistensi', () => {
  const s = compute([
    ev({ type: 'tally_sheet', id: 's1', sheet: 'sah' }),
    ev({ type: 'tally_vote', id: 'v1', cand: '01' }),
    ev({ type: 'tally_vote', id: 'v2', cand: '01' }),
  ], cfg);
  assert.strictEqual(s.stats.sah, 1);
  assert.ok(s.warnings.some((w) => w.includes('calon 01')));
});

test('finalisasi, buka kunci, jumlah pemilih, status layar', () => {
  const s = compute([
    ev({ type: 'display', screen: 'live' }),
    ev({ type: 'setting', key: 'voters', value: 100 }),
    ev({ type: 'finalize' }),
  ], cfg);
  assert.strictEqual(s.screen, 'live');
  assert.strictEqual(s.final, true);
  assert.strictEqual(s.stats.voters, 100);
  const s2 = compute([ev({ type: 'finalize' }), ev({ type: 'unlock', reason: 'koreksi' })], cfg);
  assert.strictEqual(s2.final, false);
});

test('pop-up per surat: lembar baru, koreksi ubah, koreksi batal, toggle', () => {
  const a = lembar('pa', ['02', '06', '07', '08']);
  let s = compute([a], cfg);
  assert.deepStrictEqual(s.lastPop, { seq: a.seq, kind: 'add', no: 1, picks: ['02', '06', '07', '08'], status: 'sah' });
  assert.strictEqual(s.popup, true);
  const b = lembar('pb', ['01', '02', '03', '04', '05']);
  const e = ev({ type: 'lembar_edit', target: 'pa', picks: ['02', '06'], reason: 'salah ketik' });
  s = compute([a, b, e], cfg);
  assert.deepStrictEqual(s.lastPop, { seq: e.seq, kind: 'edit', no: 1, fromPicks: ['02', '06', '07', '08'], fromStatus: 'sah', picks: ['02', '06'], status: 'sah', reason: 'salah ketik' });
  const v = ev({ type: 'void', target: 'pb', reason: 'dobel' });
  const t = ev({ type: 'tally_vote', id: 'tv', cand: '01' });
  const off = ev({ type: 'display', popup: false });
  s = compute([a, b, e, v, t, off], cfg);
  assert.deepStrictEqual(s.lastPop, { seq: v.seq, kind: 'void', no: 2, picks: ['01', '02', '03', '04', '05'], status: 'tidak_sah', reason: 'dobel' });
  assert.strictEqual(s.popup, false);
});

test('aturan umum: minimal coblosan & surat kosong tidak sah', () => {
  const c = normalize({ ...cfg, minPick: 2, maxPick: 3, blankValid: false });
  const s = compute([
    lembar('a', []), lembar('b', ['01']), lembar('c', ['01', '02']), lembar('d', ['01', '02', '03']), lembar('e', ['01', '02', '03', '04']),
  ], c);
  assert.deepStrictEqual(s.entries.map((e) => e.status), ['tidak_sah', 'tidak_sah', 'sah', 'sah', 'tidak_sah']);
  assert.strictEqual(s.stats.blanko, 0);
  assert.strictEqual(votes(s)['01'], 2);
  const d = describe({ type: 'lembar_add', id: 'a', picks: [] }, new Map(s.entries.map((e) => [e.id, e])), c);
  assert.match(d, /TIDAK SAH/);
});

test('satu kursi (mis. Ketua OSIS): unggul & seri di posisi 1', () => {
  const c = normalize({ ...defaults(), seats: 1, maxPick: 1, candidates: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] });
  let s = compute([lembar('a', ['01']), lembar('b', ['02']), lembar('c', ['01'])], c);
  assert.deepStrictEqual(s.candidates.map((x) => x.zone), ['in', 'out', 'out']);
  s = compute([lembar('a', ['01']), lembar('b', ['02'])], c);
  assert.ok(s.tie);
  assert.deepStrictEqual(s.tieCandidates, ['01', '02']);
  assert.strictEqual(s.seatsContested, 1);
});

test('normalisasi menjaga aturan tetap masuk akal', () => {
  const c = normalize({ ...defaults(), seats: 9, maxPick: 9, minPick: 5, candidates: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] });
  assert.deepStrictEqual([c.seats, c.maxPick, c.minPick], [2, 3, 3]);
  assert.deepStrictEqual(c.candidates.map((x) => x.no), ['01', '02', '03']);
  const many = normalize({ ...defaults(), candidates: Array.from({ length: 20 }, (_, i) => ({ name: `X${i}` })) });
  assert.strictEqual(many.candidates.length, 12);
  assert.strictEqual(defaults().pinHash, null);
});

test('migrasi pengaturan versi 1 mempertahankan aturan lama', () => {
  const v1 = {
    schoolName: 'Sekolah Lama', titleMain: 'Pemilihan Wakil Kepala Sekolah Lama', voters: 90, seats: 4, maxPick: 4,
    candidates: [{ no: '01', name: 'A' }, { no: '02', name: 'B' }, { no: '03', name: 'C' }],
    officials: { ketua: { name: 'K' }, saksi1: { name: 'S1' }, saksi2: { name: 'S2' }, kepsek: { name: 'KS', nip: '1' } },
  };
  const m = normalize(migrateV1(v1, { root: require('os').tmpdir(), mediaDir: require('path').join(require('os').tmpdir(), 'sirekap-test-media') }));
  assert.strictEqual(m.blankValid, true);
  assert.strictEqual(m.minPick, 1);
  assert.strictEqual(m.seats, 2, 'kursi disesuaikan: harus kurang dari jumlah calon');
  assert.deepStrictEqual(m.officials.saksi.map((x) => x.name), ['S1', 'S2']);
  assert.strictEqual(m.officials.pengesah.name, 'KS');
  assert.strictEqual(m.officials.pengesah.jabatan, 'Kepala Sekolah Lama');
  assert.strictEqual(m.office, 'Wakil Kepala Sekolah');
  assert.strictEqual(m.setupDone, true);
});
