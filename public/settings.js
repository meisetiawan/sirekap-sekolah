// Formulir pengaturan (identitas, gambar, calon, aturan, penandatangan).
// Dipakai di tab Pengaturan dan di wizard pertama kali.
(function () {
  const { esc } = U;
  const MAX_CAND = 12;
  const MIN_CAND = 2;
  const norm = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

  // Perkecil gambar di browser sebelum dikirim (hemat ruang, tetap tajam di LCD).
  async function shrink(file, maxSide, type, quality) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * k);
    cv.height = Math.round(bmp.height * k);
    const g = cv.getContext('2d');
    if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); }
    g.drawImage(bmp, 0, 0, cv.width, cv.height);
    return cv.toDataURL(type, quality);
  }
  const SHRINK = {
    logoSekolah: [600, 'image/png'], logoPanitia: [600, 'image/png'], latar: [1920, 'image/jpeg', 0.86],
    photo: [800, 'image/jpeg', 0.88], photo2: [800, 'image/jpeg', 0.88],
  };
  function pickFile() {
    return new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/png,image/jpeg,image/webp';
      inp.onchange = () => resolve(inp.files[0] || null);
      inp.click();
    });
  }

  function create(ctx) {
    // ctx: { getS, act, modal, toast, wizard }
    const S = () => ctx.getS();
    const setupDone = () => S().cfg.setupDone;

    // Simpan dengan PIN (setelah wizard) atau langsung (di wizard).
    function withPin({ title, body = '', reason = false, reasonLabel = 'Alasan (wajib)', confirmText = 'Simpan', run }) {
      if (!setupDone()) return run({}).then(() => true);
      const fields = [];
      if (reason) fields.push({ name: 'reason', label: reasonLabel, placeholder: 'Contoh: melengkapi gelar sesuai SK' });
      fields.push({ name: 'pin', type: 'password', label: 'PIN operator' });
      return ctx.modal({ title, body, fields, confirmText, onSubmit: (v) => run(v) }).then((r) => !!r);
    }

    // ---------- Identitas ----------
    const ID_FIELDS = [
      ['schoolName', 'Nama sekolah', 'SMA Negeri 1 Contoh'],
      ['city', 'Kota/kabupaten (untuk tempat & tanggal tanda tangan)', 'Kota Contoh'],
      ['eyebrow', 'Nama panitia', 'Panitia Pemilihan Ketua OSIS'],
      ['office', 'Jabatan yang dipilih', 'Ketua OSIS / Wakil Kepala Sekolah'],
      ['titleMain', 'Nama pemilihan (judul utama)', 'Pemilihan Ketua OSIS SMA Negeri 1 Contoh'],
      ['titleSub', 'Periode / keterangan (baris kedua)', 'Periode 2027/2028'],
      ['dayDate', 'Hari, tanggal pelaksanaan', 'Senin, 1 Februari 2027'],
      ['dateShort', 'Tanggal pada tanda tangan', '1 Februari 2027'],
      ['place', 'Tempat penghitungan', 'Aula SMA Negeri 1 Contoh'],
    ];
    const identity = {
      el: null, dirty: false,
      build(el) {
        this.el = el;
        el.innerHTML = `<div class="set-grid">${ID_FIELDS.map(([k, lbl, ph]) => `<label>${esc(lbl)}<input data-k="${k}" maxlength="200" placeholder="${esc(ph)}"></label>`).join('')}</div>`
          + (ctx.wizard ? '' : '<div class="set-acts"><button type="button" class="btn" data-reset>Kembalikan</button><button type="button" class="btn primary" data-save>Simpan identitas…</button></div>');
        el.addEventListener('input', () => { this.dirty = true; });
        if (!ctx.wizard) {
          el.querySelector('[data-reset]').onclick = () => { this.dirty = false; this.fill(true); };
          el.querySelector('[data-save]').onclick = () => this.save().catch((e) => ctx.toast(e.message, 'err'));
        }
      },
      fill(force) {
        if (this.dirty && !force) return;
        ID_FIELDS.forEach(([k]) => { this.el.querySelector(`[data-k="${k}"]`).value = S().cfg[k] || ''; });
      },
      collect() { return Object.fromEntries(ID_FIELDS.map(([k]) => [k, norm(this.el.querySelector(`[data-k="${k}"]`).value)])); },
      changed() { const v = this.collect(); return ID_FIELDS.some(([k]) => v[k] !== (S().cfg[k] || '')); },
      async save() {
        if (!this.changed()) { if (!ctx.wizard) ctx.toast('Tidak ada yang berubah.'); return true; }
        const identity = this.collect();
        const ok = await withPin({ title: 'Simpan identitas?', run: (v) => ctx.act('set_identity', { pin: v.pin, identity }) });
        if (ok) { this.dirty = false; if (!ctx.wizard) ctx.toast('Identitas disimpan', 'ok'); }
        return ok;
      },
    };

    // ---------- Gambar ----------
    const MEDIA = [
      ['logoSekolah', 'Logo sekolah', 'Tampil di kiri atas layar LCD & kop berita acara.'],
      ['logoPanitia', 'Logo panitia', 'Tampil di kanan atas layar LCD & kop berita acara.'],
      ['latar', 'Gambar latar layar LCD', 'Opsional. Foto/ilustrasi sekolah, dibuat redup otomatis agar tulisan tetap terbaca.'],
    ];
    async function upload(slot, no) {
      const file = await pickFile();
      if (!file) return;
      if (file.size > 25 * 1024 * 1024) { ctx.toast('Berkas terlalu besar (maks. 25 MB sebelum diperkecil).', 'err'); return; }
      let data;
      try { const [side, type, q] = SHRINK[slot]; data = await shrink(file, side, type, q); } catch (e) { ctx.toast('Berkas tidak bisa dibaca sebagai gambar.', 'err'); return; }
      const ok = await withPin({ title: 'Simpan gambar?', body: `<img src="${data}" alt="" style="max-width:100%;max-height:220px;display:block;margin:auto;border-radius:10px">`, run: (v) => ctx.act('set_media', { pin: v.pin, slot, no, data }) })
        .catch((e) => { ctx.toast(e.message, 'err'); return false; });
      if (ok) ctx.toast('Gambar disimpan', 'ok');
    }
    function removeMedia(slot, no) {
      return withPin({ title: 'Hapus gambar ini?', confirmText: 'Hapus', run: (v) => ctx.act('set_media', { pin: v.pin, slot, no, data: '' }) })
        .then((ok) => { if (ok) ctx.toast('Gambar dihapus', 'ok'); })
        .catch((e) => ctx.toast(e.message, 'err'));
    }
    const media = {
      el: null,
      build(el) {
        this.el = el;
        el.innerHTML = `<div class="media-grid">${MEDIA.map(([k, lbl, hint]) => `<div class="media-item" data-slot="${k}"><div class="media-prev ${k === 'latar' ? 'wide' : ''}"></div><div><b>${esc(lbl)}</b><p class="muted small">${esc(hint)}</p><button type="button" class="btn sm" data-up>Unggah…</button> <button type="button" class="btn sm ghost" data-del>Hapus</button></div></div>`).join('')}</div>`;
        el.addEventListener('click', (e) => {
          const it = e.target.closest('.media-item');
          if (!it) return;
          if (e.target.closest('[data-up]')) upload(it.dataset.slot);
          if (e.target.closest('[data-del]')) removeMedia(it.dataset.slot);
        });
      },
      fill() {
        const h = S().header;
        const url = { logoSekolah: h.logoSekolah, logoPanitia: h.logoPanitia, latar: h.latar };
        MEDIA.forEach(([k]) => {
          const it = this.el.querySelector(`[data-slot="${k}"]`);
          const pv = it.querySelector('.media-prev');
          const html = url[k] ? `<img src="${url[k]}" alt="">` : '<span>belum ada</span>';
          if (pv.dataset.u !== (url[k] || '')) { pv.innerHTML = html; pv.dataset.u = url[k] || ''; }
          it.querySelector('[data-del]').hidden = !url[k];
        });
      },
    };

    // ---------- Calon ----------
    const cands = {
      el: null, dirty: false, rows: [], type: 'perorangan', reason: '',
      build(el) {
        this.el = el;
        el.innerHTML = `<div class="ctype"><label><input type="radio" name="ctype" value="perorangan"> Perorangan <small>(1 nama + 1 foto per nomor)</small></label>`
          + '<label><input type="radio" name="ctype" value="pasangan"> Pasangan calon <small>(mis. Ketua &amp; Wakil Ketua: 2 nama + 2 foto)</small></label></div>'
          + '<div class="lock-note" data-lock hidden></div><div class="crows" data-rows></div>'
          + `<div class="set-acts"><button type="button" class="btn" data-add>+ Tambah calon</button><span class="grow"></span>${ctx.wizard ? '' : '<button type="button" class="btn" data-reset>Kembalikan</button><button type="button" class="btn primary" data-save>Simpan data calon…</button>'}</div>`
          + '<p class="muted small">Klik kotak foto untuk mengunggah. Foto bisa diunggah setelah calon tersimpan. Nomor urut mengikuti urutan baris.</p>';
        el.querySelectorAll('[name=ctype]').forEach((r) => { r.onchange = () => { this.type = r.value; this.dirty = true; this.draw(); }; });
        el.querySelector('[data-add]').onclick = () => {
          if (this.rows.length >= MAX_CAND) { ctx.toast(`Maksimal ${MAX_CAND} calon.`, 'err'); return; }
          this.rows.push({ from: '', name: '', name2: '' });
          this.dirty = true;
          this.draw();
          const ins = this.el.querySelectorAll('.crow input[data-f="name"]');
          ins[ins.length - 1].focus();
        };
        if (!ctx.wizard) {
          el.querySelector('[data-reset]').onclick = () => { this.dirty = false; this.fill(true); };
          el.querySelector('[data-save]').onclick = () => this.save().catch((e) => ctx.toast(e.message, 'err'));
        }
        el.addEventListener('input', (e) => {
          const r = e.target.closest('.crow');
          if (!r || !e.target.dataset.f) return;
          this.rows[Number(r.dataset.i)][e.target.dataset.f] = e.target.value;
          this.dirty = true;
        });
        el.addEventListener('click', (e) => {
          const r = e.target.closest('.crow');
          if (!r) return;
          const i = Number(r.dataset.i);
          const b = e.target.closest('[data-op]');
          if (b) {
            const op = b.dataset.op;
            if (op === 'up' && i > 0) [this.rows[i - 1], this.rows[i]] = [this.rows[i], this.rows[i - 1]];
            if (op === 'down' && i < this.rows.length - 1) [this.rows[i + 1], this.rows[i]] = [this.rows[i], this.rows[i + 1]];
            if (op === 'del') {
              if (this.rows.length <= MIN_CAND) { ctx.toast(`Minimal ${MIN_CAND} calon.`, 'err'); return; }
              this.rows.splice(i, 1);
            }
            this.dirty = true;
            this.draw();
            return;
          }
          const ph = e.target.closest('[data-photo]');
          if (ph) {
            const slot = ph.dataset.photo;
            const rm = !!e.target.closest('[data-rm]');
            if (!this.rows[i].from || this.dirty) {
              // Di wizard daftar calon disimpan otomatis dulu; di Pengaturan diminta simpan manual.
              if (!ctx.wizard) { ctx.toast('Simpan data calon dulu, baru unggah foto.', 'err'); return; }
              this.save().then((ok) => { if (ok) upload(slot, String(i + 1).padStart(2, '0')); }).catch((er) => ctx.toast(er.message, 'err'));
              return;
            }
            if (rm) removeMedia(slot, this.rows[i].from);
            else upload(slot, this.rows[i].from);
          }
        });
      },
      locked() { return S().locked; },
      fill(force) {
        if (this.dirty && !force) { this.draw(); return; }
        const c = S().cfg;
        this.type = c.candidateType;
        this.rows = c.candidates.map((x) => ({ from: x.no, name: x.name, name2: x.name2 || '' }));
        this.draw();
      },
      draw() {
        const st = S();
        const locked = this.locked();
        const final = st.state.final;
        this.el.querySelectorAll('[name=ctype]').forEach((r) => { r.checked = r.value === this.type; r.disabled = locked || final; });
        const pair = this.type === 'pasangan';
        const meta = Object.fromEntries(st.candidates.map((x) => [x.no, x]));
        const lk = this.el.querySelector('[data-lock]');
        lk.hidden = !locked && !final;
        lk.innerHTML = final ? 'Penghitungan sudah FINAL — data calon dikunci. Buka kunci di tab Laporan &amp; Final bila perlu.'
          : 'Sudah ada data penghitungan: <b>jumlah, urutan, dan jenis calon dikunci</b>. Penulisan nama masih bisa diperbaiki (wajib alasan). Untuk pemilihan baru, reset data latihan &amp; resmi dulu.';
        const photoBox = (r, slot, title) => {
          const m = meta[r.from];
          const url = m && !this.dirty ? m[slot] : null;
          const nm = slot === 'photo' ? r.name : r.name2;
          return `<div class="cphoto-up" data-photo="${slot}" title="${esc(title)}">${url ? `<img src="${url}" alt=""><button type="button" class="rm" data-rm title="Hapus foto">×</button>` : `<span>${esc(U.initials(nm || '?') || '+')}</span><small>foto</small>`}</div>`;
        };
        this.el.querySelector('[data-rows]').innerHTML = this.rows.map((r, i) => {
          const no = String(i + 1).padStart(2, '0');
          const moved = r.from && r.from !== no ? `<small class="moved">semula ${esc(r.from)}</small>` : r.from ? '' : '<small class="moved">baru</small>';
          return `<div class="crow ${pair ? 'pair' : ''}" data-i="${i}"><span class="no">${no}${moved}</span>`
            + `${photoBox(r, 'photo', pair ? 'Foto calon ketua' : 'Foto calon')}`
            + `<div class="cnames"><input data-f="name" maxlength="120" value="${esc(r.name)}" placeholder="${pair ? 'Nama calon ketua (dengan gelar bila ada)' : 'Nama calon (dengan gelar bila ada)'}" ${final ? 'disabled' : ''}>`
            + `${pair ? `<input data-f="name2" maxlength="120" value="${esc(r.name2)}" placeholder="Nama calon wakil" ${final ? 'disabled' : ''}>` : ''}</div>`
            + `${pair ? photoBox(r, 'photo2', 'Foto calon wakil') : ''}`
            + `<span class="ops"><button type="button" class="btn sm" data-op="up" ${locked || final || i === 0 ? 'disabled' : ''} title="Naik">↑</button><button type="button" class="btn sm" data-op="down" ${locked || final || i === this.rows.length - 1 ? 'disabled' : ''} title="Turun">↓</button><button type="button" class="btn sm danger" data-op="del" ${locked || final ? 'disabled' : ''} title="Hapus">×</button></span></div>`;
        }).join('');
        this.el.querySelector('[data-add]').disabled = locked || final || this.rows.length >= MAX_CAND;
        this.el.querySelectorAll('[data-save],[data-reset]').forEach((b) => { b.disabled = final; });
      },
      collect() { return this.rows.map((r) => ({ from: r.from, name: norm(r.name), name2: norm(r.name2) })); },
      changed() {
        const c = S().cfg;
        const list = this.collect();
        if (this.type !== c.candidateType || list.length !== c.candidates.length) return true;
        return list.some((r, i) => r.from !== c.candidates[i].no || r.name !== c.candidates[i].name || (this.type === 'pasangan' && r.name2 !== (c.candidates[i].name2 || '')));
      },
      validate() {
        const list = this.collect();
        const pair = this.type === 'pasangan';
        const bad = list.findIndex((r) => !r.name || (pair && !r.name2));
        if (bad >= 0) throw new Error(`Lengkapi nama ${pair ? 'pasangan' : 'calon'} nomor ${String(bad + 1).padStart(2, '0')}.`);
        return list;
      },
      async save() {
        if (!this.changed()) { if (!ctx.wizard) ctx.toast('Tidak ada data calon yang berubah.'); return true; }
        const list = this.validate();
        const pair = this.type === 'pasangan';
        const locked = this.locked();
        const body = `<ol class="clist">${list.map((r) => `<li>${esc(r.name)}${pair ? ` &amp; ${esc(r.name2)}` : ''}</li>`).join('')}</ol>`
          + (locked ? 'Nama baru langsung tampil di layar LCD, berita acara, dan Excel. Perolehan suara tidak berubah.' : '');
        const ok = await withPin({
          title: 'Simpan data calon?', body, reason: locked,
          run: (v) => ctx.act('set_candidates', { pin: v.pin, reason: v.reason, candidateType: this.type, candidates: list }),
        });
        if (ok) { this.dirty = false; this.fill(true); if (!ctx.wizard) ctx.toast('Data calon disimpan', 'ok'); }
        return ok;
      },
    };

    // ---------- Aturan ----------
    const rules = {
      el: null, dirty: false,
      build(el) {
        this.el = el;
        el.innerHTML = `<div class="lock-note" data-lock hidden>Sudah ada data penghitungan: <b>aturan dikunci</b> agar hasil tidak berubah di tengah jalan. Teks penyelesaian seri tetap bisa diubah. Untuk pemilihan baru, reset data latihan &amp; resmi dulu.</div>`
          + '<div class="set-grid rules">'
          + (ctx.wizard ? '<label>Jumlah pemilih (DPT)<input type="number" data-k="voters" min="1" max="100000"></label>' : '')
          + '<label>Jumlah yang terpilih (kursi)<input type="number" data-k="seats" min="1"></label>'
          + '<label>Minimal coblosan agar sah<input type="number" data-k="minPick" min="1"></label>'
          + '<label>Maksimal coblosan agar sah<input type="number" data-k="maxPick" min="1"></label>'
          + '<label>Surat suara tanpa coblosan<select data-k="blankValid"><option value="1">BLANKO (tetap sah, tidak menambah suara)</option><option value="0">TIDAK SAH</option></select></label>'
          + '<label class="wide">Bila suara SERI di batas kursi terakhir, penetapan…<input data-k="tieText" maxlength="200" placeholder="diputuskan oleh Kepala Sekolah"></label>'
          + '</div><div class="rule-sum" data-sum></div>'
          + (ctx.wizard ? '' : '<div class="set-acts"><button type="button" class="btn" data-reset>Kembalikan</button><button type="button" class="btn primary" data-save>Simpan aturan…</button></div>');
        el.addEventListener('input', () => { this.dirty = true; this.summary(); });
        el.addEventListener('change', () => { this.dirty = true; this.summary(); });
        if (!ctx.wizard) {
          el.querySelector('[data-reset]').onclick = () => { this.dirty = false; this.fill(true); };
          el.querySelector('[data-save]').onclick = () => this.save().catch((e) => ctx.toast(e.message, 'err'));
        }
      },
      q(k) { return this.el.querySelector(`[data-k="${k}"]`); },
      fill(force) {
        const st = S();
        const locked = st.locked;
        ['seats', 'minPick', 'maxPick', 'blankValid'].forEach((k) => { this.q(k).disabled = locked; });
        this.el.querySelector('[data-lock]').hidden = !locked;
        const n = st.cfg.candidates.length;
        ['seats', 'minPick', 'maxPick'].forEach((k) => { this.q(k).max = k === 'seats' ? n - 1 : n; });
        if (this.dirty && !force) { this.summary(); return; }
        const c = st.cfg;
        if (this.q('voters')) this.q('voters').value = st.state.stats.voters;
        this.q('seats').value = c.seats;
        this.q('minPick').value = c.minPick;
        this.q('maxPick').value = c.maxPick;
        this.q('blankValid').value = c.blankValid ? '1' : '0';
        this.q('tieText').value = c.tieText;
        this.summary();
      },
      collect() {
        return {
          seats: Number(this.q('seats').value), minPick: Number(this.q('minPick').value), maxPick: Number(this.q('maxPick').value),
          blankValid: this.q('blankValid').value === '1', tieText: norm(this.q('tieText').value),
        };
      },
      summary() {
        const r = this.collect();
        const n = S().cfg.candidates.length;
        const pick = r.minPick === r.maxPick ? `tepat ${r.maxPick}` : `${r.minPick}–${r.maxPick}`;
        const parts = [
          `Dari <b>${n}</b> calon, dipilih <b>${r.seats}</b> dengan suara terbanyak.`,
          `Surat <b>SAH</b> bila mencoblos ${pick} calon.`,
          `Tanpa coblosan: <b>${r.blankValid ? 'BLANKO (sah)' : 'TIDAK SAH'}</b>.`,
          `${r.minPick > 1 ? `Kurang dari ${r.minPick} atau l` : 'L'}ebih dari ${r.maxPick} coblosan: <b>TIDAK SAH</b>.`,
          `Seri di kursi terakhir: ${esc(r.tieText || 'diputuskan oleh Kepala Sekolah')}.`,
        ];
        this.el.querySelector('[data-sum]').innerHTML = parts.join(' ');
      },
      validate() {
        const r = this.collect();
        const n = S().cfg.candidates.length;
        if (!Number.isInteger(r.seats) || r.seats < 1 || r.seats >= n) throw new Error(`Jumlah terpilih harus 1 sampai ${n - 1}.`);
        if (!Number.isInteger(r.maxPick) || r.maxPick < 1 || r.maxPick > n) throw new Error(`Maksimal coblosan harus 1 sampai ${n}.`);
        if (!Number.isInteger(r.minPick) || r.minPick < 1 || r.minPick > r.maxPick) throw new Error('Minimal coblosan harus 1 sampai maksimal coblosan.');
        if (this.q('voters')) {
          const v = Number(this.q('voters').value);
          if (!Number.isInteger(v) || v < 1) throw new Error('Isi jumlah pemilih (DPT).');
        }
        return r;
      },
      voters() { return this.q('voters') ? Number(this.q('voters').value) : null; },
      changed() { const r = this.collect(); const c = S().cfg; return ['seats', 'minPick', 'maxPick', 'blankValid', 'tieText'].some((k) => r[k] !== c[k]); },
      async save() {
        const r = this.validate();
        if (!this.changed()) { if (!ctx.wizard) ctx.toast('Aturan tidak berubah.'); return true; }
        const ok = await withPin({ title: 'Simpan aturan?', body: this.el.querySelector('[data-sum]').innerHTML, run: (v) => ctx.act('set_rules', { pin: v.pin, rules: r }) });
        if (ok) { this.dirty = false; if (!ctx.wizard) ctx.toast('Aturan disimpan', 'ok'); }
        return ok;
      },
    };

    // ---------- Penandatangan ----------
    const officials = {
      el: null, dirty: false, saksi: [],
      build(el) {
        this.el = el;
        el.innerHTML = '<div class="off2"><div class="off-row"><b>Ketua Panitia</b><input data-k="ketua_name" placeholder="Nama (dengan gelar)"><input data-k="ketua_nip" placeholder="NIP (opsional)"></div>'
          + '<div class="off-row"><label class="chk"><input type="checkbox" data-k="an_on"><span>Ketua berhalangan: <b>a.n. Ketua Panitia</b></span></label><input data-k="an_name" placeholder="Nama yang menandatangani"><input data-k="an_nip" placeholder="NIP (opsional)"><span></span><span></span><input data-k="an_jabatan" placeholder="Jabatan, mis. Sekretaris Panitia (opsional)"></div>'
          + '<div data-saksi></div><div><button type="button" class="btn sm" data-addsaksi>+ Tambah saksi</button></div>'
          + '<div class="off-row"><label class="chk"><input type="checkbox" data-k="pg_on"><span>Ada pejabat yang <b>mengesahkan</b></span></label><input data-k="pg_jabatan" placeholder="Jabatan, mis. Kepala SMA Negeri 1 Contoh"><span></span><span></span><span></span><input data-k="pg_name" placeholder="Nama (dengan gelar)"><input data-k="pg_nip" placeholder="NIP (opsional)"></div></div>'
          + (ctx.wizard ? '' : '<div class="set-acts"><button type="button" class="btn" data-reset>Kembalikan</button><button type="button" class="btn primary" data-save>Simpan penandatangan…</button></div>')
          + '<p class="muted small">Nama boleh dikosongkan untuk ditulis tangan saat mencetak berita acara.</p>';
        el.addEventListener('input', (e) => {
          this.dirty = true;
          const sr = e.target.closest('[data-si]');
          if (sr) this.saksi[Number(sr.dataset.si)][e.target.dataset.f] = e.target.value;
          this.sync();
        });
        el.querySelector('[data-addsaksi]').onclick = () => { if (this.saksi.length < 4) { this.saksi.push({ name: '', nip: '' }); this.dirty = true; this.drawSaksi(); } };
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-delsaksi]');
          if (b) { this.saksi.splice(Number(b.dataset.delsaksi), 1); this.dirty = true; this.drawSaksi(); }
        });
        if (!ctx.wizard) {
          el.querySelector('[data-reset]').onclick = () => { this.dirty = false; this.fill(true); };
          el.querySelector('[data-save]').onclick = () => this.save().catch((e) => ctx.toast(e.message, 'err'));
        }
      },
      q(k) { return this.el.querySelector(`[data-k="${k}"]`); },
      sync() {
        ['an_name', 'an_nip', 'an_jabatan'].forEach((k) => { this.q(k).disabled = !this.q('an_on').checked; });
        ['pg_jabatan', 'pg_name', 'pg_nip'].forEach((k) => { this.q(k).disabled = !this.q('pg_on').checked; });
      },
      drawSaksi() {
        this.el.querySelector('[data-saksi]').innerHTML = this.saksi.map((x, i) => `<div class="off-row" data-si="${i}"><b>Saksi ${i + 1}</b><input data-f="name" value="${esc(x.name)}" placeholder="Nama (dengan gelar)"><input data-f="nip" value="${esc(x.nip)}" placeholder="NIP (opsional)"><button type="button" class="btn sm ghost" data-delsaksi="${i}" title="Hapus saksi">×</button></div>`).join('')
          || '<p class="muted small">Tanpa saksi.</p>';
        this.el.querySelector('[data-addsaksi]').disabled = this.saksi.length >= 4;
      },
      fill(force) {
        if (this.dirty && !force) return;
        const o = S().cfg.officials;
        this.q('ketua_name').value = o.ketua.name; this.q('ketua_nip').value = o.ketua.nip;
        this.q('an_on').checked = !!o.anKetua.on; this.q('an_name').value = o.anKetua.name; this.q('an_nip').value = o.anKetua.nip; this.q('an_jabatan').value = o.anKetua.jabatan;
        this.q('pg_on').checked = !!o.pengesah.on; this.q('pg_jabatan').value = o.pengesah.jabatan; this.q('pg_name').value = o.pengesah.name; this.q('pg_nip').value = o.pengesah.nip;
        this.saksi = o.saksi.map((x) => ({ ...x }));
        this.drawSaksi();
        this.sync();
      },
      collect() {
        const v = (k) => norm(this.q(k).value);
        return {
          ketua: { name: v('ketua_name'), nip: v('ketua_nip') },
          anKetua: { on: this.q('an_on').checked, name: v('an_name'), nip: v('an_nip'), jabatan: v('an_jabatan') },
          saksi: this.saksi.map((x) => ({ name: norm(x.name), nip: norm(x.nip) })),
          pengesah: { on: this.q('pg_on').checked, jabatan: v('pg_jabatan'), name: v('pg_name'), nip: v('pg_nip') },
        };
      },
      async save() {
        if (!this.dirty && ctx.wizard) return true;
        const officials = this.collect();
        const ok = await withPin({ title: 'Simpan penandatangan?', run: (v) => ctx.act('set_officials', { pin: v.pin, officials }) });
        if (ok) { this.dirty = false; if (!ctx.wizard) ctx.toast('Penandatangan disimpan', 'ok'); }
        return ok;
      },
    };

    return { identity, media, cands, rules, officials, upload };
  }

  window.SirekapSettings = { create };
}());
