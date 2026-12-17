'use strict';
// Pengaturan bawaan (contoh fiktif). Sekolah mengisi data sebenarnya lewat wizard
// saat aplikasi pertama kali dijalankan, lalu bisa diubah di menu Pengaturan.
// Semua isian tersimpan di data/config.json (tidak ikut repositori).
module.exports = () => ({
  schemaVersion: 2,
  setupDone: false,

  // Identitas sekolah & acara
  schoolName: 'SMA Contoh',
  city: 'Kota Contoh',
  eyebrow: 'Panitia Pemilihan Ketua OSIS',
  office: 'Ketua OSIS', // jabatan yang dipilih
  titleMain: 'Pemilihan Ketua OSIS SMA Contoh',
  titleSub: 'Periode 2027/2028',
  dayDate: 'Senin, 1 Februari 2027',
  dateShort: '1 Februari 2027',
  place: 'Aula SMA Contoh',

  // Aturan
  voters: 300,
  seats: 1, // jumlah yang terpilih
  minPick: 1, // minimal coblosan agar sah
  maxPick: 1, // maksimal coblosan agar sah
  blankValid: false, // surat tanpa coblosan: true = BLANKO (sah), false = TIDAK SAH
  tieText: 'diputuskan oleh Kepala Sekolah',

  // Calon
  candidateType: 'perorangan', // 'perorangan' | 'pasangan'
  candidates: [
    { no: '01', name: 'Calon Satu', name2: '', photo: '', photo2: '' },
    { no: '02', name: 'Calon Dua', name2: '', photo: '', photo2: '' },
    { no: '03', name: 'Calon Tiga', name2: '', photo: '', photo2: '' },
  ],

  // Gambar (nama file di folder data/media)
  media: { logoSekolah: '', logoPanitia: '', latar: '' },

  // Penandatangan berita acara
  officials: {
    ketua: { name: '', nip: '' },
    anKetua: { on: false, name: '', jabatan: '', nip: '' }, // bila Ketua Panitia berhalangan
    saksi: [{ name: '', nip: '' }, { name: '', nip: '' }],
    pengesah: { on: true, jabatan: 'Kepala SMA Contoh', name: '', nip: '' },
  },

  dataMode: 'latihan',
  pinHash: null,
});
