'use strict';
// Teks log audit berbahasa Indonesia untuk tiap peristiwa.
const { sheetStatus } = require('./tally');

const STATUS = { sah: 'SAH', blanko: 'BLANKO (sah)', tidak_sah: 'TIDAK SAH' };
const SHEET = { sah: 'sah (berisi)', blanko: 'blanko', tidak_sah: 'tidak sah' };

const picksText = (p) => (p && p.length ? p.join(', ') : 'tanpa coblosan');

function pad(n) { return String(n).padStart(2, '0'); }
function fmtTs(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function entryLabel(en) {
  if (!en) return 'entri tidak dikenal';
  if (en.kind === 'lembar') return `Lembar #${en.no}`;
  if (en.kind === 'vote') return `Tally suara calon ${en.cand}`;
  return `Tally surat ${SHEET[en.sheet] || en.sheet}`;
}

const FIELD = {
  schoolName: 'nama sekolah', city: 'kota', eyebrow: 'nama panitia', office: 'jabatan yang dipilih', titleMain: 'nama pemilihan',
  titleSub: 'periode', dayDate: 'hari/tanggal', dateShort: 'tanggal tanda tangan', place: 'tempat',
};
const MEDIA = { logoSekolah: 'logo sekolah', logoPanitia: 'logo panitia', latar: 'gambar latar layar LCD' };

function describe(e, byId, cfg = { maxPick: 4 }) {
  const rules = typeof cfg === 'number' ? { maxPick: cfg } : cfg;
  const en = byId.get(e.target || e.id);
  switch (e.type) {
    case 'lembar_add': {
      const st = sheetStatus(e.picks, rules);
      return `${entryLabel(en)} disimpan: ${picksText(e.picks)} (${STATUS[st]})`;
    }
    case 'lembar_edit': return `${entryLabel(en)} diubah menjadi ${picksText(e.picks)}. Alasan: ${e.reason}`;
    case 'tally_vote': return `Tally +1 suara untuk calon ${e.cand}`;
    case 'tally_sheet': return `Tally +1 surat ${SHEET[e.sheet] || e.sheet}`;
    case 'void': return `DIBATALKAN: ${entryLabel(en)}. Alasan: ${e.reason}`;
    case 'display': {
      const parts = [];
      if ('screen' in e) parts.push(e.screen === 'live' ? 'hasil DITAMPILKAN' : 'hasil DISEMBUNYIKAN');
      if ('sound' in e) parts.push(`suara ${e.sound ? 'aktif' : 'dibisukan'}`);
      if ('volume' in e) parts.push(`volume ${Math.round(e.volume * 100)}%`);
      if ('showTally' in e) parts.push(`tally ${e.showTally ? 'ditampilkan' : 'disembunyikan'}`);
      if ('popup' in e) parts.push(`pop-up per surat ${e.popup ? 'aktif' : 'nonaktif'}`);
      return `Layar LCD: ${parts.join(', ')}`;
    }
    case 'finalize': return 'Penghitungan DIFINALKAN, input dikunci';
    case 'unlock': return `Kunci final DIBUKA. Alasan: ${e.reason}`;
    case 'tie_note': return 'Catatan keputusan penyelesaian SERI disimpan';
    case 'setting':
      if (e.key === 'voters') return `Jumlah pemilih diubah ${e.from} → ${e.value}. Alasan: ${e.reason}`;
      if (e.key === 'pin') return 'PIN operator diganti';
      if (e.key === 'penandatangan') return `Pengaturan penandatangan diubah${e.anKetua ? ` (Ketua Panitia diwakilkan: a.n. Ketua Panitia oleh ${e.anKetua})` : ''}`;
      if (e.key === 'photo') return `Foto calon ${e.no} diatur: ${e.file || '(dikosongkan)'}`;
      if (e.key === 'candidate_names') {
        return `Nama calon diubah: ${(e.changes || []).map((c) => `${c.no} "${c.from}" → "${c.to}"`).join('; ')}. Alasan: ${e.reason}`;
      }
      if (e.key === 'identity') return `Identitas diubah: ${(e.fields || []).map((f) => FIELD[f] || f).join(', ')}`;
      if (e.key === 'media') return `Gambar ${MEDIA[e.what] || e.what} ${e.removed ? 'dihapus' : 'diunggah'}`;
      if (e.key === 'candidates') {
        const parts = (e.changes || []).map((c) => `${c.no} ${c.from} → ${c.to}`);
        if ((e.removed || []).length) parts.push(`dihapus: nomor lama ${e.removed.join(', ')}`);
        return `Data calon (${e.candidateType === 'pasangan' ? 'pasangan calon' : 'perorangan'}) diubah: ${parts.join('; ') || 'jenis calon'}${e.reason ? `. Alasan: ${e.reason}` : ''}`;
      }
      if (e.key === 'rules') {
        const r = e.rules || {};
        return `Aturan diubah: ${r.seats} terpilih, coblosan ${r.minPick}–${r.maxPick}, surat kosong ${r.blankValid ? 'BLANKO (sah)' : 'TIDAK SAH'}, seri ${r.tieText}`;
      }
      if (e.key === 'setup_done') return 'Wizard pengaturan awal selesai';
      if (e.key === 'setup_rerun') return 'Wizard pengaturan dibuka kembali';
      if (e.key === 'import') return 'Pengaturan dimuat dari berkas';
      return `Pengaturan ${e.key} diubah${e.reason ? `. Alasan: ${e.reason}` : ''}`;
    case 'mode_switch': return `Beralih ke data ${e.mode === 'resmi' ? 'RESMI' : 'LATIHAN'}`;
    case 'reset_start': return `Data direset (data lama diarsipkan${e.archived ? `: ${e.archived}` : ''})${e.reason ? `. Alasan: ${e.reason}` : ''}`;
    case 'login': return 'Operator masuk';
    case 'auth_fail': return 'PIN salah dimasukkan';
    case 'export': return `Ekspor ${e.what}`;
    case 'sim_start': return `Simulasi dimulai (${e.count} lembar)`;
    case 'sim_stop': return 'Simulasi dihentikan';
    default: return e.type;
  }
}

module.exports = { describe, fmtTs, entryLabel, picksText, STATUS, SHEET };
