# Panduan Operator – Sirekap

Panduan singkat untuk panitia/operator. Cetak satu lembar dan letakkan di samping laptop pada hari-H.

## A. Persiapan (beberapa hari sebelumnya)
1. Pasang **Node.js** (versi 18 atau lebih baru) dari <https://nodejs.org>.
2. Klik dua kali **`jalankan.bat`** (Windows) atau jalankan `npm start`. Browser membuka halaman Operator.
3. Pertama kali: **buat PIN operator** (4–6 angka). Catat dan simpan baik-baik.
4. **Wizard pengaturan awal** muncul otomatis:
   1. *Sekolah & pemilihan*: nama sekolah, kota, nama panitia, nama pemilihan, periode, tanggal, tempat; unggah logo sekolah, logo panitia, dan (opsional) gambar latar layar LCD.
   2. *Calon*: pilih **perorangan** atau **pasangan calon**, isi 2–12 nomor urut, unggah foto.
   3. *Aturan*: jumlah pemilih (DPT), jumlah yang terpilih, minimal & maksimal coblosan, status surat tanpa coblosan, penyelesaian bila seri.
   4. *Penandatangan* berita acara: ketua panitia (bisa a.n.), saksi (0–4), pejabat yang mengesahkan.
   Semua isian bisa diubah lagi di tab **Pengaturan**.
5. Gladi resik di **Mode Latihan**: input beberapa lembar, coba *Batalkan* dan *Ubah*, coba *Simulasi*, cek layar LCD & suara, cetak berita acara contoh.
6. Simpan **Ekspor pengaturan (.json)** di flashdisk sebagai cadangan pengaturan.

## B. Hari-H
1. Laptop **dicolok charger**, mode tidur dimatikan (*Settings → System → Power → Screen and sleep → Never*).
2. Sambungkan LCD/proyektor (HDMI), tekan **Win + P → Extend**. Pastikan keluaran suara Windows adalah **Speakers**, bukan HDMI (bila speaker dicolok ke jack audio laptop).
3. Jalankan **`jalankan.bat`**, masuk dengan PIN. **Jangan tutup jendela hitam** selama penghitungan.
4. **Pengaturan → Mode & data → Pindah ke DATA RESMI** (PIN). Label "MODE LATIHAN" harus hilang.
5. Tab **Layar LCD → Buka layar LCD**. Seret jendelanya ke LCD, tekan **F11**, lalu **klik sekali** di layar LCD (mengaktifkan suara). Tekan **Tes suara**.
6. Hasil awalnya **disembunyikan**. Tekan **Tampilkan** saat panitia siap.

## C. Menginput suara (mode per lembar)
| Langkah | Tombol |
|---|---|
| Tandai calon yang dicoblos | angka **1–9** (atau klik kartu); nomor **10–12**: tekan **1** lalu **0/1/2** dengan cepat |
| Simpan lembar | **Enter** |
| Kosongkan pilihan lembar ini | **Esc** |
| Batalkan lembar terakhir | **Ctrl + Z** (wajib isi alasan) |

* Status surat (SAH / BLANKO / TIDAK SAH) dihitung otomatis menurut **aturan** di Pengaturan, dan tampil sebelum lembar disimpan.
* Salah input lembar lama: di *Input terakhir* atau tab *Daftar & Log*, klik **Ubah** atau **Batalkan**. Alasan wajib, tercatat di log.
* **Tally cepat** (cadangan): tekan nomor calon setiap nama dibacakan, lalu **S** = sah, **B** = blanko, **T** = tidak sah setiap selesai satu surat.
* Input melebihi jumlah pemilih (DPT) otomatis ditolak.
* Layar LCD menampilkan **pop-up 3 detik** untuk tiap surat (termasuk koreksi). Bisa dimatikan di tab **Layar LCD**.
* Setelah ada data penghitungan, **jumlah/urutan/jenis calon dan aturan dikunci**. Penulisan nama masih bisa diperbaiki (PIN + alasan).

## D. Selesai menghitung
1. **Laporan & Final → Finalkan penghitungan** (PIN). Layar LCD menampilkan **TERPILIH**, atau **SERI** bila suara sama di batas kursi terakhir.
2. Bila **SERI**: tulis keputusannya di *Catatan keputusan penyelesaian SERI*, lalu **Simpan catatan**.
3. **Berita acara (cetak / PDF)** → *Cetak / Simpan PDF*.
4. **Ekspor Excel** dan **Unduh cadangan (.json)**, salin ke flashdisk.

## E. Pemilihan berikutnya
1. Pastikan laporan & cadangan pemilihan sebelumnya sudah disimpan.
2. **Pengaturan → Mode & data**: reset **data latihan** dan **data resmi** (data lama diarsipkan di folder `data`, tidak dihapus).
3. Ubah pengaturan (atau **Buka wizard…**, atau **Muat pengaturan…** dari berkas).

## F. Kalau terjadi masalah
| Masalah | Yang dilakukan |
|---|---|
| Listrik padam / laptop mati | Nyalakan, jalankan `jalankan.bat`, masuk dengan PIN. **Data tetap utuh** sampai input terakhir. |
| Jendela hitam tertutup | Jalankan `jalankan.bat` lagi. |
| Layar LCD tidak berubah | Lihat titik hijau di pojok kanan atas Operator. Di layar LCD tekan **F5**. |
| Tidak ada suara | Klik sekali di layar LCD, cek *Suara aktif* & volume, cek keluaran suara Windows. |
| Lupa PIN | Tutup aplikasi. Buka `data/config.json` dengan Notepad, ubah `"pinHash": "…"` menjadi `"pinHash": null`, simpan, jalankan lagi, buat PIN baru. |
| Butuh salinan data | Folder `data` (`events-resmi.jsonl`), cadangan otomatis di `data/backup`. |

**Penting:** satu laptop, satu operator. Jangan menjalankan data resmi di dua laptop sekaligus.
