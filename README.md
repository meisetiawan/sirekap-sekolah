# Sirekap – Rekap Suara Pemilihan Sekolah

Aplikasi rekapitulasi suara **realtime** untuk pemilihan di sekolah: Wakil Kepala Sekolah, Ketua OSIS, Ketua & Wakil Ketua OSIS (pasangan calon), MPK, ketua kelas, dan sejenisnya.
Operator mengetik isi tiap surat suara di laptop; hasilnya langsung tampil di **LCD/proyektor** untuk disaksikan bersama, lalu dicetak sebagai **berita acara**.

- **Offline**, satu laptop, tanpa internet dan tanpa database: cukup Node.js.
- **Tanpa pustaka tambahan** (0 dependensi npm).
- Identitas sekolah, logo, latar, calon, aturan, dan penandatangan **diatur lewat wizard & menu Pengaturan**: tidak perlu mengubah kode.

## Fitur
- **Calon perorangan atau pasangan calon** (2 nama + 2 foto per nomor urut), 2–12 nomor urut.
- **Aturan fleksibel**: jumlah terpilih (kursi), minimal & maksimal coblosan, surat tanpa coblosan = blanko (sah) atau tidak sah, teks penyelesaian bila seri.
- **Input cepat dengan keyboard** (angka + Enter), atau *tally cepat* sebagai cadangan.
- **Koreksi tercatat**: ubah/batalkan lembar wajib alasan; log audit hanya bisa ditambah.
- **Layar LCD 16:9** dengan peringkat bergerak, zona terpilih, label SERI/TERPILIH, tally gerbang lima, efek suara, dan pop-up isi tiap surat. Hasil bisa disembunyikan sampai panitia siap.
- **Mode Latihan & Data Resmi** terpisah, dengan simulasi untuk gladi resik.
- **Tahan listrik padam**: setiap input langsung ditulis ke disk; cadangan otomatis tiap 10 input / 1 menit.
- **Laporan**: berita acara A4 siap cetak/PDF, ekspor Excel (rekap, daftar lembar, log, statistik), cadangan JSON.
- **Ekspor/impor pengaturan** (termasuk gambar) untuk dipindah ke laptop lain.
- Dilindungi **PIN operator**.

## Cara memakai
1. Pasang **Node.js 18+** dari <https://nodejs.org>.
2. Unduh repositori ini (*Code → Download ZIP*), ekstrak.
3. Windows: klik dua kali **`jalankan.bat`**. Sistem lain: `npm start` (atau `node server.js`), lalu buka <http://localhost:3456/operator>.
4. Buat PIN operator, lalu ikuti **wizard pengaturan awal**.
5. Untuk layar LCD buka <http://localhost:3456/layar> (tombol *Buka layar LCD* di halaman Operator).

Panduan lengkap untuk panitia/operator ada di **[PANDUAN.md](PANDUAN.md)**.

## Data & privasi
Semua data tersimpan **hanya di laptop** dalam folder `data/`:

| Berkas | Isi |
|---|---|
| `data/config.json` | pengaturan (identitas, calon, aturan, penandatangan) dan hash PIN |
| `data/media/` | logo, latar, dan foto calon yang diunggah |
| `data/events-latihan.jsonl`, `data/events-resmi.jsonl` | log peristiwa (setiap input suara, koreksi, pengaturan) |
| `data/backup/` | cadangan otomatis |

Folder `data/` sudah dimasukkan ke `.gitignore`: **jangan** mengunggahnya ke GitHub karena berisi nama, foto, dan hasil pemilihan.

Pengaturan lain:
- `PORT`: port server (bawaan `3456`).
- `SIREKAP_DATA`: lokasi folder data (bawaan `./data`), misalnya untuk menyimpan beberapa pemilihan terpisah.

Server hanya mendengarkan di `127.0.0.1` (tidak bisa diakses dari laptop lain).

## Pengembangan
```
npm test
```
Struktur singkat:
- `server/`: server HTTP, penyimpanan, logika hitung (`tally.js`), pengaturan & migrasi (`config.js`).
- `public/`: halaman Operator, Layar LCD, Berita Acara.
- `test/`: tes otomatis (`node --test`).

## Lisensi
[MIT](LICENSE) © 2026 Meiseti Awan. Silakan dipakai dan dikembangkan, dengan tetap mencantumkan nama pembuat.
