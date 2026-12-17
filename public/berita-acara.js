// Berita acara rekapitulasi (A4, siap cetak / simpan PDF).
(function () {
  const { esc } = U;
  const token = new URLSearchParams(location.search).get('token') || localStorage.getItem('sirekap_token') || '';
  const root = document.getElementById('root');

  const terbilang = (n) => {
    const s = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
    if (n < 12) return n === 0 ? 'nol' : s[n];
    if (n < 20) return `${terbilang(n - 10)} belas`;
    if (n < 100) return `${terbilang(Math.floor(n / 10))} puluh${n % 10 ? ` ${terbilang(n % 10)}` : ''}`;
    if (n < 200) return `seratus${n % 100 ? ` ${terbilang(n % 100)}` : ''}`;
    if (n < 1000) return `${terbilang(Math.floor(n / 100))} ratus${n % 100 ? ` ${terbilang(n % 100)}` : ''}`;
    if (n < 2000) return `seribu${n % 1000 ? ` ${terbilang(n % 1000)}` : ''}`;
    return `${terbilang(Math.floor(n / 1000))} ribu${n % 1000 ? ` ${terbilang(n % 1000)}` : ''}`;
  };
  const num = (n) => `${n} (${terbilang(n)})`;

  function sigBox(title, o) {
    const t = (Array.isArray(title) ? title : [title]).map(esc).join('<br>');
    const nm = o.name ? esc(o.name) : '(.....................................)';
    return `<div class="box"><div>${t}</div><div><div class="name">${nm}</div>${o.nip ? `<div>NIP ${esc(o.nip)}</div>` : ''}</div></div>`;
  }

  function render(r) {
    const c = r.cfg;
    const s = r.state;
    const st = s.stats;
    const byNo = Object.fromEntries(s.candidates.map((x) => [x.no, x]));
    const o = c.officials;
    const wm = r.mode !== 'resmi' ? 'LATIHAN' : !s.final ? 'DRAF – BELUM FINAL' : '';
    const meta = Object.fromEntries(r.candidates.map((x) => [x.no, x]));
    const nameOf = (no) => (meta[no] ? meta[no].label : no);
    const elected = s.ranking.filter((no) => byNo[no].zone === 'in');
    const R = r.rules;
    const pair = R.candidateType === 'pasangan';
    const what = pair ? 'pasangan calon' : 'calon';
    const office = r.header.office ? ` sebagai ${esc(r.header.office)}` : '';
    const title = r.header.title;
    const pickRule = R.minPick === R.maxPick
      ? `memilih ${R.maxPick === 1 ? 'satu' : `tepat ${R.maxPick} (${terbilang(R.maxPick)})`} ${what}`
      : `memilih ${R.minPick > 1 ? `paling sedikit ${R.minPick} (${terbilang(R.minPick)}) dan ` : ''}paling banyak ${R.maxPick} (${terbilang(R.maxPick)}) ${what}`;
    const badRule = [R.minPick > 1 ? `kurang dari ${R.minPick}` : '', `lebih dari ${R.maxPick}`].filter(Boolean).join(' atau ');
    const ruleText = `setiap pemilih ${pickRule}; surat suara dengan coblosan ${badRule} dinyatakan tidak sah, dan surat suara tanpa coblosan dinyatakan ${R.blankValid ? 'blanko (sah)' : 'tidak sah'}`;
    const endDot = (x) => (/\.$/.test(x) ? '' : '.');

    let hasil = '';
    if (s.final) {
      if (elected.length) {
        const last = nameOf(elected[elected.length - 1]);
        hasil = `<p>Berdasarkan hasil penghitungan suara tersebut, ${what} yang memperoleh suara terbanyak dan <b>terpilih</b>${office} adalah: ${elected.map((no) => `<b>${esc(no)} ${esc(nameOf(no))}</b>`).join('; ')}${endDot(last)}</p>`;
      }
      if (s.tieRaw && s.tieCandidates.length) {
        hasil += `<div class="note"><b>Terdapat perolehan suara SERI</b> pada batas kursi ke-${R.seats} antara ${s.tieCandidates.map((no) => `${esc(no)} ${esc(nameOf(no))}`).join('; ')} (masing-masing ${byNo[s.tieCandidates[0]].votes} suara) untuk ${s.seatsContested} kursi. Penetapan ${esc(R.tieText)}.<br><br><b>Keputusan:</b> ${s.tieNote ? esc(s.tieNote) : '.............................................................................................................................................................'}</div>`;
      }
    } else {
      hasil = '<p><i>Penghitungan belum difinalkan. Dokumen ini adalah draf dan belum dapat ditandatangani.</i></p>';
    }

    document.title = `Berita Acara – ${title}`;
    root.innerHTML = `<div class="page">
      ${wm ? `<div class="wm">${esc(wm)}</div>` : ''}
      <div class="kop">
        ${r.header.logoSekolah ? `<img src="${r.header.logoSekolah}" alt="">` : '<span></span>'}
        <div class="t">
          <div class="l1">${esc(c.eyebrow.toUpperCase())}</div>
          <div class="l2">${esc(c.schoolName.toUpperCase())}</div>
          <div class="l3">${esc(c.titleSub)}</div>
        </div>
        ${r.header.logoPanitia ? `<img src="${r.header.logoPanitia}" alt="">` : '<span></span>'}
      </div>

      <h1>BERITA ACARA REKAPITULASI PENGHITUNGAN SUARA</h1>
      <div class="subtitle">${esc(title.toUpperCase())}</div>

      <p>Pada hari ini <b>${esc(c.dayDate)}</b>, pukul ............ s.d. ............ WIB, bertempat di <b>${esc(c.place)}</b>, telah dilaksanakan penghitungan suara ${esc(title)}, dengan ketentuan ${ruleText}. Dipilih ${R.seats} (${terbilang(R.seats)}) ${what} dengan suara terbanyak. Hasil penghitungan suara adalah sebagai berikut:</p>

      <table>
        <thead><tr><th style="width:16mm">No. Urut</th><th>${pair ? 'Pasangan Calon' : 'Nama Calon'}</th><th style="width:30mm">Perolehan Suara</th><th style="width:20mm">Peringkat</th><th style="width:34mm">Keterangan</th></tr></thead>
        <tbody>
          ${c.candidates.map((x) => `<tr><td class="c">${esc(x.no)}</td><td>${pair ? `${esc(x.name)}<br>${esc(x.name2)}` : esc(x.name)}</td><td class="c"><b>${byNo[x.no].votes}</b></td><td class="c">${byNo[x.no].rank}</td><td class="c">${esc(s.keterangan[x.no])}</td></tr>`).join('')}
          <tr><td colspan="2" class="r"><b>Jumlah suara sah untuk calon</b></td><td class="c"><b>${st.totalVotes}</b></td><td colspan="2"></td></tr>
        </tbody>
      </table>

      <table class="stats">
        <tr><td>Jumlah pemilih terdaftar</td><td>${num(st.voters)} orang</td><td>Surat suara sah (berisi)</td><td>${num(st.sah)} lembar</td></tr>
        <tr><td>Surat suara yang dihitung</td><td>${num(st.counted)} lembar</td><td>${R.blankValid ? 'Surat suara blanko (sah)' : 'Surat suara kosong'}</td><td>${R.blankValid ? `${num(st.blanko)} lembar` : 'dihitung tidak sah'}</td></tr>
        <tr><td>Selisih terhadap jumlah pemilih</td><td>${num(st.remaining)}</td><td>Surat suara tidak sah</td><td>${num(st.tidakSah)} lembar</td></tr>
        <tr><td colspan="2">Koreksi input selama penghitungan</td><td colspan="2">${num(st.corrections)} kali (tercatat di log audit)</td></tr>
      </table>

      ${hasil}

      <div class="sign-block">
        <p>Demikian berita acara ini dibuat dengan sebenarnya untuk dapat dipergunakan sebagaimana mestinya.</p>
        <div class="place-date">${esc(c.city)}, ${esc(c.dateShort)}</div>
        <div class="sig" style="grid-template-columns:repeat(${Math.min(3, 1 + o.saksi.length)}, 1fr)">
          ${o.anKetua && o.anKetua.on && o.anKetua.name
            ? sigBox(['a.n. Ketua Panitia,', ...(o.anKetua.jabatan ? [`${o.anKetua.jabatan},`] : [])], o.anKetua)
            : sigBox('Ketua Panitia,', o.ketua)}
          ${o.saksi.map((x, i) => sigBox(o.saksi.length > 1 ? `Saksi ${i + 1},` : 'Saksi,', x)).join('')}
        </div>
        ${o.pengesah.on ? `<div class="approve">
          <div>Mengesahkan,<br>${esc(o.pengesah.jabatan)}</div>
          <div><div class="name">${esc(o.pengesah.name)}</div>${o.pengesah.nip ? `<div>NIP ${esc(o.pengesah.nip)}</div>` : ''}</div>
        </div>` : ''}
      </div>
      <p class="small" style="margin-top:6mm">Catatan sistem: input pertama ${U.dateTime(st.firstTs)}, input terakhir ${U.dateTime(st.lastTs)}${s.finalTs ? `, difinalkan ${U.dateTime(s.finalTs)}` : ''}. Dicetak ${U.dateTime(r.generatedAt)} dari aplikasi Sirekap (${r.mode === 'resmi' ? 'data resmi' : 'data latihan'}).</p>
    </div>`;
  }

  fetch(`/api/report?token=${encodeURIComponent(token)}`)
    .then(async (res) => {
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Gagal memuat data.');
      render(j);
    })
    .catch((e) => { root.innerHTML = `<div class="err"><b>Berita acara tidak dapat dimuat.</b><br>${esc(e.message)}<br><br>Buka halaman ini dari tombol <b>Berita acara</b> di halaman Operator setelah masuk dengan PIN.</div>`; });
}());
