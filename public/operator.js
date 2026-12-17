// Halaman Operator: input suara, koreksi, kontrol layar, laporan, pengaturan.
(function () {
  const { $, $$, esc } = U;
  let token = localStorage.getItem('sirekap_token') || '';
  let S = null; // state dari server
  let es = null;
  const picks = new Set();
  let inputMode = localStorage.getItem('sirekap_inputMode') === 'tally' ? 'tally' : 'lembar';
  let tab = 'input';
  let candKey = '';
  let setUi = null; // formulir pengaturan (tab Pengaturan)
  let wz = null; // wizard
  let setSub = 'umum';
  let tieDirty = false;

  // ---------- util ----------
  function toast(msg, kind = '') {
    const t = $('#toast');
    t.textContent = msg;
    t.className = `show ${kind}`;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.className = kind; }, 2800);
  }
  async function http(method, url, body) {
    const r = await fetch(url, {
      method, headers: { 'content-type': 'application/json', 'x-token': token },
      body: body ? JSON.stringify(body) : undefined,
    });
    let j = {};
    try { j = await r.json(); } catch (e) { /* kosong */ }
    if (r.status === 401) { showLogin(true); throw new Error(j.error || 'Sesi berakhir.'); }
    if (!r.ok) throw new Error(j.error || `Gagal (${r.status})`);
    return j;
  }
  const act = (type, p = {}) => http('POST', '/api/action', { type, ...p }).then((j) => j.result);
  const R = () => (S ? S.rules : { minPick: 1, maxPick: 4, blankValid: true });
  const maxPick = () => R().maxPick;
  const statusOf = (n) => {
    const r = R();
    if (n === 0) return r.blankValid ? 'blanko' : 'tidak_sah';
    return n > r.maxPick || n < r.minPick ? 'tidak_sah' : 'sah';
  };
  const candName = (no) => (S.candidates.find((c) => c.no === no) || {}).label || no;
  const picksTxt = (arr) => (arr && arr.length ? arr.join(', ') : 'tanpa coblosan');
  function entryLabel(en) {
    if (en.kind === 'lembar') return `Lembar #${en.no}`;
    if (en.kind === 'vote') return `Tally +1 calon ${en.cand}`;
    return `Tally surat ${U.STATUS[en.sheet].toLowerCase()}`;
  }

  // ---------- modal ----------
  function fieldHtml(x) {
    const v = x.value != null ? esc(x.value) : '';
    const ph = x.placeholder ? ` placeholder="${esc(x.placeholder)}"` : '';
    switch (x.type) {
      case 'password': return `<label>${esc(x.label)}<input name="${x.name}" type="password" inputmode="numeric" maxlength="6" autocomplete="off" required></label>`;
      case 'textarea': return `<label>${esc(x.label)}<textarea name="${x.name}" rows="3"${ph}>${v}</textarea></label>`;
      case 'number': return `<label>${esc(x.label)}<input name="${x.name}" type="number" value="${v}" min="${x.min || 1}" required></label>`;
      case 'hidden': return `<input name="${x.name}" type="hidden" value="${v}">`;
      case 'picks': return `<div class="cand-grid" data-picks="${x.name}"></div><div class="preview" data-picks-prev="${x.name}"></div>`;
      default: return `<label>${esc(x.label)}<input name="${x.name}" type="text" value="${v}"${ph}${x.required === false ? '' : ' required'} autocomplete="off"></label>`;
    }
  }
  function modal({ title, body = '', fields = [], confirmText = 'OK', cancelText = 'Batal', danger = false, onSubmit, mount }) {
    return new Promise((resolve) => {
      const dlg = $('#modal');
      const f = $('#modalForm');
      f.innerHTML = `<h2>${esc(title)}</h2>${body ? `<div class="m-body">${body}</div>` : ''}${fields.map(fieldHtml).join('')}`
        + `<div class="m-err"></div><div class="m-actions"><button type="button" class="btn" data-cancel>${esc(cancelText)}</button>`
        + `<button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(confirmText)}</button></div>`;
      fields.filter((x) => x.type === 'picks').forEach((x) => {
        const holder = f.querySelector(`[data-picks="${x.name}"]`);
        const prev = f.querySelector(`[data-picks-prev="${x.name}"]`);
        const sel = new Set(x.value || []);
        holder.sel = sel;
        const upd = () => {
          const st = statusOf(sel.size);
          prev.className = `preview ${st}`;
          prev.textContent = `${sel.size} coblosan → ${U.STATUS[st]}`;
        };
        S.candidates.forEach((c) => {
          const b = candButton(c);
          b.classList.toggle('on', sel.has(c.no));
          b.onclick = (e) => {
            e.preventDefault();
            if (sel.has(c.no)) sel.delete(c.no); else sel.add(c.no);
            b.classList.toggle('on', sel.has(c.no));
            upd();
          };
          holder.appendChild(b);
        });
        upd();
      });
      const close = (val) => { if (dlg.open) dlg.close(); resolve(val); };
      f.querySelector('[data-cancel]').onclick = () => close(null);
      dlg.oncancel = (e) => { e.preventDefault(); close(null); };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const vals = {};
        fields.forEach((x) => {
          if (x.type === 'picks') vals[x.name] = [...f.querySelector(`[data-picks="${x.name}"]`).sel].sort();
          else vals[x.name] = f.elements[x.name].value.trim();
        });
        const btn = f.querySelector('[type=submit]');
        btn.disabled = true;
        try {
          if (onSubmit) await onSubmit(vals);
          close(vals);
        } catch (err) {
          f.querySelector('.m-err').textContent = err.message;
          btn.disabled = false;
        }
      };
      if (mount) mount(f);
      dlg.showModal();
      const first = f.querySelector('input:not([type=hidden]),textarea,select');
      if (first) first.focus();
    });
  }

  // ---------- login ----------
  async function session() {
    const r = await fetch('/api/session', { headers: { 'x-token': token } });
    return r.json();
  }
  async function boot() {
    let s;
    try { s = await session(); } catch (e) { setTimeout(boot, 1500); return; }
    if (s.valid) startApp(); else showLogin(s.hasPin);
  }
  function showLogin(hasPin) {
    if (es) { es.close(); es = null; }
    $('#app').hidden = true;
    $('#login').hidden = false;
    const setup = hasPin === false;
    $('#loginForm').dataset.setup = setup ? '1' : '';
    $('#setupNote').hidden = !setup;
    $('#pin2Wrap').hidden = !setup;
    $('#pin2').required = setup;
    $('#loginBtn').textContent = setup ? 'Buat PIN & masuk' : 'Masuk';
    setTimeout(() => $('#pin1').focus(), 50);
  }
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const setup = !!$('#loginForm').dataset.setup;
    const p1 = $('#pin1').value.trim();
    const err = $('#loginErr');
    err.textContent = '';
    if (setup && p1 !== $('#pin2').value.trim()) { err.textContent = 'PIN tidak sama.'; return; }
    try {
      const r = await fetch(setup ? '/api/setup-pin' : '/api/login', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: p1 }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Gagal masuk.');
      token = j.token;
      localStorage.setItem('sirekap_token', token);
      $('#pin1').value = '';
      $('#pin2').value = '';
      startApp();
    } catch (ex) { err.textContent = ex.message; $('#pin1').select(); }
  });

  function startApp() {
    $('#login').hidden = true;
    $('#app').hidden = false;
    connect();
  }
  function connect() {
    if (es) es.close();
    es = new EventSource(`/api/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = (e) => {
      $('#conn').classList.remove('off');
      S = JSON.parse(e.data);
      render();
    };
    es.onerror = () => {
      $('#conn').classList.add('off');
      if (es && es.readyState === EventSource.CLOSED) {
        setTimeout(async () => {
          try { const s = await session(); if (s.valid) connect(); else showLogin(s.hasPin); } catch (ex) { connect(); }
        }, 1500);
      }
    };
  }
  $('#logout').onclick = async () => {
    try { await http('POST', '/api/logout'); } catch (e) { /* abaikan */ }
    token = '';
    localStorage.removeItem('sirekap_token');
    showLogin(true);
  };

  // ---------- tab ----------
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    tab = b.dataset.tab;
    $$('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
    $$('.panel').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
    if (S) render();
    scaleFrame();
  });

  // ---------- kartu calon ----------
  function candButton(c) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cand';
    b.dataset.no = c.no;
    if (c.name2) {
      b.classList.add('pair');
      const ph = document.createElement('div');
      ph.className = 'cphotos';
      ph.appendChild(U.photo(c, 'cphoto'));
      ph.appendChild(U.photo({ name: c.name2, photo: c.photo2 }, 'cphoto'));
      b.appendChild(ph);
    } else b.appendChild(U.photo(c, 'cphoto'));
    const nm = c.name2 ? `${esc(c.name)}<small>&amp; ${esc(c.name2)}</small>` : esc(c.name);
    b.insertAdjacentHTML('beforeend', `<span class="cno">${esc(c.no)}</span><span class="check"></span><span class="cname">${nm}</span><span class="cvotes"></span>`);
    return b;
  }
  function buildGrids() {
    const key = S.candidates.map((c) => `${c.no}|${c.name}|${c.name2}|${c.photo}|${c.photo2}`).join(';');
    if (key === candKey) return;
    candKey = key;
    const pg = $('#pickGrid');
    const tg = $('#tallyGrid');
    pg.innerHTML = '';
    tg.innerHTML = '';
    const cols = S.candidates.length <= 4 ? S.candidates.length : S.candidates.length <= 8 ? 4 : S.candidates.length <= 10 ? 5 : 6;
    pg.style.setProperty('--cols', cols);
    tg.style.setProperty('--cols', cols);
    $$('.kbdMax').forEach((k) => { k.textContent = S.candidates.length > 9 ? '12' : S.candidates.length; });
    S.candidates.forEach((c) => {
      const b1 = candButton(c);
      b1.onclick = () => { togglePick(c.no); b1.blur(); };
      pg.appendChild(b1);
      const b2 = candButton(c);
      b2.onclick = () => { vote(c.no); b2.blur(); };
      tg.appendChild(b2);
    });
  }

  // ---------- aksi input ----------
  function togglePick(no) {
    if (!S || S.state.final) return;
    if (picks.has(no)) picks.delete(no); else picks.add(no);
    renderInput();
  }
  // Penyimpanan lembar diantrekan berurutan: Enter yang ditekan cepat tidak pernah hilang.
  let saveQueue = Promise.resolve();
  function saveSheet() {
    if (!S) return;
    if (S.state.final) { toast('Penghitungan sudah final.', 'err'); return; }
    // Ambil isi lembar lalu kosongkan SEKARANG, agar tombol yang ditekan untuk lembar
    // berikutnya (sebelum server menjawab) tidak ikut terhapus.
    const arr = [...picks].sort();
    picks.clear();
    renderInput();
    saveQueue = saveQueue.then(async () => {
      try {
        const r = await act('lembar_add', { picks: arr });
        const st = statusOf(arr.length);
        toast(`Lembar #${r.no} tersimpan: ${picksTxt(arr)} (${U.STATUS[st]})`, st === 'tidak_sah' ? 'err' : 'ok');
      } catch (e) {
        if (picks.size === 0) arr.forEach((p) => picks.add(p));
        renderInput();
        toast(`Lembar BELUM tersimpan (${picksTxt(arr)}): ${e.message}`, 'err');
      }
    });
  }
  async function vote(no) {
    if (!S || S.state.final) return;
    const btn = $(`#tallyGrid .cand[data-no="${no}"]`);
    if (btn) { btn.classList.remove('flash'); void btn.offsetWidth; btn.classList.add('flash'); }
    try { await act('tally_vote', { cand: no }); } catch (e) { toast(e.message, 'err'); }
  }
  async function sheet(kind) {
    if (!S || S.state.final) return;
    try { await act('tally_sheet', { sheet: kind }); toast(`Surat ${U.STATUS[kind].toLowerCase()} dicatat`, kind === 'tidak_sah' ? 'err' : 'ok'); } catch (e) { toast(e.message, 'err'); }
  }
  function entryById(id) { return S.state.entries.find((e) => e.id === id); }
  function voidEntry(en, presetReason = '') {
    let detail = '';
    if (en.kind === 'lembar') detail = `Isi: <b>${esc(picksTxt(en.picks))}</b> (${U.STATUS[en.status]}), disimpan ${U.time(en.ts)}.`;
    else detail = `Disimpan ${U.time(en.ts)}.`;
    return modal({
      title: `Batalkan ${entryLabel(en)}?`,
      body: `${detail}<br>Entri tidak dihapus: ditandai <b>dibatalkan</b>, tidak dihitung, dan tercatat di log.`,
      fields: [{ name: 'reason', label: 'Alasan pembatalan (wajib)', value: presetReason, placeholder: 'Contoh: salah tekan nomor calon' }],
      confirmText: 'Batalkan entri', danger: true,
      onSubmit: (v) => act('void', { target: en.id, reason: v.reason }),
    }).then((r) => { if (r) toast(`${entryLabel(en)} dibatalkan`, 'ok'); });
  }
  function editEntry(en) {
    return modal({
      title: `Ubah ${entryLabel(en)}`,
      body: `Isi sekarang: <b>${esc(picksTxt(en.picks))}</b> (${U.STATUS[en.status]}). Pilih ulang calon yang dicoblos pada lembar ini.`,
      fields: [
        { name: 'picks', type: 'picks', value: en.picks },
        { name: 'reason', label: 'Alasan perubahan (wajib)', placeholder: 'Contoh: coblosan nomor 05 terlewat' },
      ],
      confirmText: 'Simpan perubahan',
      onSubmit: (v) => act('lembar_edit', { target: en.id, picks: v.picks, reason: v.reason }),
    }).then((r) => { if (r) toast(`${entryLabel(en)} diubah`, 'ok'); });
  }
  function undoLast() {
    if (!S || S.state.final) return;
    const last = [...S.state.entries].reverse().find((e) => !e.voided);
    if (!last) { toast('Belum ada input untuk dibatalkan.'); return; }
    voidEntry(last, 'Salah input');
  }
  function onEntryAction(e) {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const en = entryById(b.dataset.id);
    if (!en) return;
    if (b.dataset.act === 'void') voidEntry(en);
    else if (b.dataset.act === 'edit') editEntry(en);
  }
  $('#recent').addEventListener('click', onEntryAction);
  $('#entryTable').addEventListener('click', onEntryAction);

  $('#btnSave').onclick = saveSheet;
  $('#btnClear').onclick = () => { picks.clear(); renderInput(); };
  $$('.sheet-buttons [data-sheet]').forEach((b) => { b.onclick = () => { sheet(b.dataset.sheet); b.blur(); }; });
  $('#modeSwitch').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    inputMode = b.dataset.mode;
    localStorage.setItem('sirekap_inputMode', inputMode);
    renderInput();
  });

  document.addEventListener('keydown', (e) => {
    if (!S || $('#modal').open || $('#app').hidden || tab !== 'input') return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoLast(); return; }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      numKey(Number(e.key));
      return;
    }
    if (inputMode === 'lembar') {
      if (e.key === 'Enter') { e.preventDefault(); saveSheet(); } else if (e.key === 'Escape') { picks.clear(); renderInput(); }
    } else {
      const k = e.key.toLowerCase();
      if (k === 's') sheet('sah'); else if (k === 'b') sheet('blanko'); else if (k === 't') sheet('tidak_sah');
    }
  });

  // Angka 1–9 langsung; untuk 10–12 tekan "1" lalu "0"/"1"/"2" dengan cepat.
  let numBuf = null;
  function pickNo(n) {
    if (n < 1 || n > S.candidates.length) return;
    const no = S.candidates[n - 1].no;
    if (inputMode === 'lembar') togglePick(no); else vote(no);
  }
  function numKey(d) {
    const many = S.candidates.length >= 10;
    if (numBuf) {
      clearTimeout(numBuf.t);
      const two = 10 + d;
      numBuf = null;
      if (d <= 2 && two <= S.candidates.length) { pickNo(two); return; }
      pickNo(1);
      if (d >= 1) pickNo(d);
      return;
    }
    if (many && d === 1) { numBuf = { t: setTimeout(() => { numBuf = null; pickNo(1); }, 650) }; return; }
    if (d >= 1) pickNo(d);
  }

  // ---------- render ----------
  function render() {
    if (!S) return;
    buildGrids();
    renderTop();
    renderBanners();
    renderInput();
    renderSide();
    if (tab === 'daftar') renderDaftar();
    if (tab === 'layar') renderLayar();
    if (tab === 'laporan') renderLaporan();
    if (tab === 'pengaturan') renderPengaturan();
    renderWizard();
  }

  function renderTop() {
    const st = S.state;
    const mb = $('#modeBadge');
    mb.textContent = S.mode === 'resmi' ? 'Data resmi' : 'Mode latihan';
    mb.className = `badge ${S.mode}`;
    const lb = $('#lifeBadge');
    lb.textContent = st.final ? 'Final' : 'Penghitungan';
    lb.className = `badge ${st.final ? 'final' : 'counting'}`;
    const ss = $('#screenState');
    ss.textContent = st.screen === 'live' ? 'LIVE' : 'Tersembunyi';
    ss.className = st.screen === 'live' ? 'st-live' : '';
    $('#quickScreen').textContent = st.screen === 'live' ? 'Sembunyikan' : 'Tampilkan';
  }

  function renderBanners() {
    const st = S.state;
    const out = [];
    if (S.mode === 'latihan') out.push('<div class="banner latihan">MODE LATIHAN — data ini bukan data resmi. Sebelum penghitungan sebenarnya, pindah ke <b>Data resmi</b> di tab Pengaturan.</div>');
    if (st.final) out.push('<div class="banner final">Penghitungan sudah FINAL — input dikunci. Buka kunci di tab Laporan &amp; Final bila perlu koreksi.</div>');
    if (S.simulating) out.push('<div class="banner latihan">Simulasi sedang berjalan… (hentikan di tab Pengaturan)</div>');
    if (!st.final && st.stats.counted >= st.stats.voters) out.push(`<div class="banner warn">Jumlah surat sudah mencapai ${st.stats.voters} (jumlah pemilih). Input surat baru ditolak.</div>`);
    if (st.warnings.length) out.push(`<div class="banner warn"><div>Periksa:<ul>${st.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div></div>`);
    const html = out.join('');
    if ($('#banners').innerHTML !== html) $('#banners').innerHTML = html;
  }

  function renderInput() {
    if (!S) return;
    const st = S.state;
    $$('#modeSwitch button').forEach((b) => b.classList.toggle('active', b.dataset.mode === inputMode));
    $('#modeLembar').hidden = inputMode !== 'lembar';
    $('#modeTally').hidden = inputMode !== 'tally';
    $('.input-main').classList.toggle('locked', st.final);
    $('#sheetNo').textContent = `#${st.stats.nextLembarNo}`;
    const votes = Object.fromEntries(st.candidates.map((c) => [c.no, c.votes]));
    const over = picks.size > maxPick();
    $$('#pickGrid .cand').forEach((b) => {
      b.classList.toggle('on', picks.has(b.dataset.no));
      b.classList.toggle('over', over);
      b.querySelector('.cvotes').textContent = `${votes[b.dataset.no]} suara`;
    });
    $$('#tallyGrid .cand').forEach((b) => { b.querySelector('.cvotes').textContent = votes[b.dataset.no]; });
    const n = picks.size;
    const s = statusOf(n);
    const pv = $('#preview');
    pv.className = `preview ${s}`;
    const list = [...picks].sort().join(', ');
    const r = R();
    if (n === 0) pv.innerHTML = r.blankValid ? '<span>Tanpa coblosan → BLANKO <small>(tetap sah)</small></span><small>Tekan Simpan bila lembar memang kosong</small>'
      : '<span>Tanpa coblosan → TIDAK SAH</span><small>Tekan Simpan bila lembar memang kosong</small>';
    else if (s === 'sah') pv.innerHTML = `<span>${n} coblosan → SAH</span><small>${esc(list)}</small>`;
    else pv.innerHTML = `<span>${n} coblosan → TIDAK SAH <small>(${n > r.maxPick ? `lebih dari ${r.maxPick}` : `kurang dari ${r.minPick}`})</small></span><small>${esc(list)}</small>`;
    $('#btnSave').disabled = st.final || st.stats.counted >= st.stats.voters;
  }

  function recentItem(en) {
    let what;
    if (en.kind === 'lembar') what = `<b>#${en.no}</b> · ${esc(picksTxt(en.picks))} <span class="pill ${en.status}">${U.STATUS[en.status]}</span>`;
    else if (en.kind === 'vote') what = `Tally +1 <b>${esc(en.cand)}</b> ${esc(candName(en.cand))}`;
    else what = `Surat <span class="pill ${en.sheet}">${U.STATUS[en.sheet]}</span> (tally)`;
    const why = en.voided ? `<span class="why">dibatalkan: ${esc(en.voidReason)}</span>` : '';
    const btns = en.voided || S.state.final ? '' : `${en.kind === 'lembar' ? `<button class="btn sm" data-act="edit" data-id="${en.id}">Ubah</button>` : ''}<button class="btn sm danger" data-act="void" data-id="${en.id}">Batalkan</button>`;
    return `<li class="${en.voided ? 'voided' : ''}"><span class="what">${what}${why}</span><span class="tm">${U.time(en.ts)}</span>${btns}</li>`;
  }

  function renderSide() {
    const st = S.state;
    const t = st.stats;
    $('#stCounted').textContent = t.counted;
    $('#stVoters').textContent = t.voters;
    $('#stProgress').style.width = `${Math.min(100, (t.counted / Math.max(1, t.voters)) * 100)}%`;
    $('#stSah').textContent = t.sah;
    $('#stBlanko').textContent = t.blanko;
    $('#stTs').textContent = t.tidakSah;
    const byNo = Object.fromEntries(st.candidates.map((c) => [c.no, c]));
    $('#miniRank').innerHTML = st.ranking.map((no) => {
      const c = byNo[no];
      const tie = (st.tie || st.final) && c.zone === 'tie' ? '<span class="tie">SERI</span>' : '';
      return `<li><span class="r">${c.rank}</span><span class="n">${esc(no)}</span><span class="nm">${esc(candName(no))} ${tie}</span><span class="v">${c.votes}</span></li>`;
    }).join('');
    const recent = st.entries.slice(-15).reverse();
    $('#recent').innerHTML = recent.length ? recent.map(recentItem).join('') : '<li class="muted">Belum ada input.</li>';
  }

  function renderDaftar() {
    const st = S.state;
    const f = $('#entryFilter').value;
    const q = $('#entrySearch').value.trim().toLowerCase();
    let rows = [...st.entries].reverse();
    if (f === 'voided') rows = rows.filter((e) => e.voided);
    else if (f === 'tally') rows = rows.filter((e) => e.kind !== 'lembar');
    else if (f !== 'all') rows = rows.filter((e) => !e.voided && ((e.kind === 'lembar' && e.status === f) || (e.kind === 'sheet' && e.sheet === f)));
    if (q) {
      rows = rows.filter((e) => {
        const hay = e.kind === 'lembar' ? `#${e.no} ${e.no} ${e.picks.join(' ')}` : e.kind === 'vote' ? e.cand : e.sheet;
        return hay.toLowerCase().includes(q.replace(/^#/, '')) || (`#${e.no}` === q);
      });
    }
    const body = rows.map((e) => {
      const kind = e.kind === 'lembar' ? 'Per lembar' : e.kind === 'vote' ? 'Tally suara' : 'Tally surat';
      const isi = e.kind === 'lembar' ? picksTxt(e.picks) : e.kind === 'vote' ? `Calon ${e.cand} – ${candName(e.cand)}` : '';
      const status = e.kind === 'lembar' ? `<span class="pill ${e.status}">${U.STATUS[e.status]}</span>` : e.kind === 'sheet' ? `<span class="pill ${e.sheet}">${U.STATUS[e.sheet]}</span>` : '';
      const hist = (e.history || []).map((h) => `diubah ${U.time(h.ts)} dari [${esc(picksTxt(h.picks))}]: ${esc(h.reason)}`).join('<br>');
      const ket = [e.voided ? `<span class="pill void">DIBATALKAN</span> ${esc(e.voidReason)}` : '', hist].filter(Boolean).join('<br>');
      const btns = e.voided || st.final ? '' : `${e.kind === 'lembar' ? `<button class="btn sm" data-act="edit" data-id="${e.id}">Ubah</button> ` : ''}<button class="btn sm danger" data-act="void" data-id="${e.id}">Batalkan</button>`;
      return `<tr class="${e.voided ? 'voided' : ''}"><td class="num">${e.kind === 'lembar' ? `#${e.no}` : '–'}</td><td>${kind}</td><td>${U.time(e.ts)}</td><td class="picks">${esc(isi)}</td><td>${status}</td><td>${ket}</td><td>${btns}</td></tr>`;
    }).join('');
    $('#entryTable').innerHTML = `<thead><tr><th>No.</th><th>Jenis</th><th>Waktu</th><th>Isi</th><th>Status</th><th>Keterangan</th><th></th></tr></thead><tbody>${body || '<tr><td colspan="7" class="muted">Tidak ada data.</td></tr>'}</tbody>`;

    const lq = $('#logSearch').value.trim().toLowerCase();
    let logs = [...S.log].reverse();
    if (lq) logs = logs.filter((l) => l.desc.toLowerCase().includes(lq));
    $('#logTable').innerHTML = `<thead><tr><th>#</th><th>Waktu</th><th>Keterangan</th></tr></thead><tbody>${logs.map((l) => `<tr><td class="num">${l.seq}</td><td>${U.dateTime(l.ts)}</td><td>${esc(l.desc)}</td></tr>`).join('')}</tbody>`;
  }
  $('#entryFilter').onchange = () => S && renderDaftar();
  $('#entrySearch').oninput = () => S && renderDaftar();
  $('#logSearch').oninput = () => S && renderDaftar();

  // ---------- layar ----------
  function renderLayar() {
    const st = S.state;
    $('#scrHide').classList.toggle('on', st.screen !== 'live');
    $('#scrLive').classList.toggle('on', st.screen === 'live');
    $('#soundOn').checked = st.sound;
    if (document.activeElement !== $('#volume')) $('#volume').value = Math.round(st.volume * 100);
    $('#volLbl').textContent = `${$('#volume').value}%`;
    $('#tallyOn').checked = st.showTally;
    $('#popupOn').checked = st.popup !== false;
  }
  const setScreen = (screen) => act('display', { screen }).then(() => toast(screen === 'live' ? 'Hasil DITAMPILKAN di layar LCD' : 'Hasil DISEMBUNYIKAN', 'ok')).catch((e) => toast(e.message, 'err'));
  $('#scrHide').onclick = () => setScreen('hidden');
  $('#scrLive').onclick = () => setScreen('live');
  $('#quickScreen').onclick = () => setScreen(S && S.state.screen === 'live' ? 'hidden' : 'live');
  $('#soundOn').onchange = (e) => act('display', { sound: e.target.checked }).catch((x) => toast(x.message, 'err'));
  $('#tallyOn').onchange = (e) => act('display', { showTally: e.target.checked }).catch((x) => toast(x.message, 'err'));
  $('#popupOn').onchange = (e) => act('display', { popup: e.target.checked }).then(() => toast(e.target.checked ? 'Pop-up per surat AKTIF' : 'Pop-up per surat NONAKTIF', 'ok')).catch((x) => toast(x.message, 'err'));
  $('#volume').oninput = (e) => { $('#volLbl').textContent = `${e.target.value}%`; };
  $('#volume').onchange = (e) => act('display', { volume: Number(e.target.value) / 100 }).catch((x) => toast(x.message, 'err'));
  $('#soundTest').onclick = () => act('sound_test').then(() => toast('Bunyi tes dikirim ke layar LCD')).catch((x) => toast(x.message, 'err'));
  const openLcd = () => window.open('/layar', 'sirekap_lcd', 'popup=yes,width=1280,height=720');
  $('#openLcd').onclick = openLcd;
  $('#openLcd2').onclick = openLcd;
  function scaleFrame() {
    const box = $('.lcd-preview');
    if (box && box.offsetWidth) $('#lcdFrame').style.transform = `scale(${box.offsetWidth / 1920})`;
  }
  window.addEventListener('resize', scaleFrame);

  // ---------- laporan & final ----------
  function renderLaporan() {
    const st = S.state;
    const t = st.stats;
    const lb = $('#lifeBox');
    lb.className = `life-box${st.final ? ' final' : ''}`;
    lb.innerHTML = st.final
      ? `<b>FINAL</b> sejak ${U.dateTime(st.finalTs)}. Input dikunci.`
      : `<b>Penghitungan berlangsung</b> — ${t.counted} dari ${t.voters} surat dihitung (sah ${t.sah}, blanko ${t.blanko}, tidak sah ${t.tidakSah}).`;
    $('#btnFinal').disabled = st.final;
    $('#btnUnlock').disabled = !st.final;
    const tb = $('#tieBox');
    if (t.counted > 0 && st.tieRaw && st.tieCandidates.length) {
      tb.innerHTML = `<div class="seri"><b>SERI di batas kursi ke-${S.cfg.seats}</b>${st.final ? '' : ' (sementara)'}: ${st.tieCandidates.map((no) => `${esc(no)} ${esc(candName(no))}`).join(', ')} memperebutkan ${st.seatsContested} kursi. Penetapan ${esc(S.cfg.tieText)}.</div>`;
    } else tb.innerHTML = '';
    const ta = $('#tieNote');
    if (document.activeElement !== ta && !tieDirty) ta.value = st.tieNote || '';
  }
  $('#tieNote').oninput = () => { tieDirty = true; };
  $('#saveTieNote').onclick = () => act('tie_note', { text: $('#tieNote').value }).then(() => { tieDirty = false; toast('Catatan disimpan', 'ok'); }).catch((e) => toast(e.message, 'err'));
  $('#btnFinal').onclick = () => {
    const t = S.state.stats;
    const warn = t.counted < t.voters ? `<p class="note">Surat dihitung <b>${t.counted}</b> dari ${t.voters} pemilih (selisih ${t.remaining}). Pastikan semua surat di kotak sudah dibuka.</p>` : '';
    modal({
      title: 'Finalkan penghitungan?',
      body: `${warn}Setelah final, input dikunci dan layar LCD menampilkan label <b>TERPILIH</b>/<b>SERI</b> (bila hasil sedang ditampilkan).`,
      fields: [{ name: 'pin', type: 'password', label: 'PIN operator' }],
      confirmText: 'Finalkan',
      onSubmit: (v) => act('finalize', { pin: v.pin }),
    }).then((r) => { if (r) toast('Penghitungan difinalkan', 'ok'); });
  };
  $('#btnUnlock').onclick = () => modal({
    title: 'Buka kunci final?',
    body: 'Input akan bisa diubah lagi. Tindakan ini tercatat di log.',
    fields: [{ name: 'reason', label: 'Alasan (wajib)' }, { name: 'pin', type: 'password', label: 'PIN operator' }],
    confirmText: 'Buka kunci', danger: true,
    onSubmit: (v) => act('unlock', { pin: v.pin, reason: v.reason }),
  }).then((r) => { if (r) toast('Kunci dibuka', 'ok'); });
  $('#btnBA').onclick = () => window.open('/berita-acara', '_blank');
  $('#btnXlsx').onclick = () => { location.href = `/api/export.xlsx?token=${encodeURIComponent(token)}`; };
  $('#btnBackup').onclick = () => { location.href = `/api/backup.json?token=${encodeURIComponent(token)}`; };
  $('#btnBackupNow').onclick = () => act('backup_now').then((r) => toast(r && r.file ? `Cadangan dibuat: ${r.file}` : 'Belum ada data untuk dicadangkan', 'ok')).catch((e) => toast(e.message, 'err'));

  // ---------- pengaturan ----------
  function ctxFor(wizard) {
    return { getS: () => S, act, modal, toast, wizard };
  }
  function renderPengaturan() {
    const st = S.state;
    const mb = $('#modeBox');
    mb.className = `life-box ${S.mode}`;
    mb.innerHTML = S.mode === 'resmi'
      ? '<b>DATA RESMI</b> — dipakai untuk penghitungan sebenarnya.'
      : '<b>MODE LATIHAN</b> — untuk gladi resik. Layar LCD menampilkan label MODE LATIHAN.';
    $('#btnSwitchMode').textContent = S.mode === 'resmi' ? 'Pindah ke mode latihan…' : 'Pindah ke DATA RESMI…';
    $('#btnReset').textContent = S.mode === 'resmi' ? 'Reset data resmi…' : 'Reset data latihan…';
    $('#simBox').hidden = S.mode !== 'latihan';
    $('#simStart').disabled = S.simulating || st.final;
    $('#simStop').disabled = !S.simulating;
    $('#votersNow').textContent = st.stats.voters;
    if (!setUi) {
      setUi = SirekapSettings.create(ctxFor(false));
      setUi.identity.build($('#setIdentity'));
      setUi.media.build($('#setMedia'));
      setUi.cands.build($('#setCands'));
      setUi.rules.build($('#setRules'));
      setUi.officials.build($('#setOfficials'));
    }
    if (document.activeElement && $('[data-panel="pengaturan"]').contains(document.activeElement) && document.activeElement.matches('input,select,textarea')) {
      setUi.media.fill();
      return; // jangan timpa isian yang sedang diketik
    }
    setUi.identity.fill();
    setUi.media.fill();
    setUi.cands.fill();
    setUi.rules.fill();
    setUi.officials.fill();
  }
  $('#setTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-sub]');
    if (!b) return;
    setSub = b.dataset.sub;
    $$('#setTabs button').forEach((x) => x.classList.toggle('active', x === b));
    $$('[data-sub-panel]').forEach((p) => { p.hidden = p.dataset.subPanel !== setSub; });
  });
  $('#btnSetExport').onclick = () => { location.href = `/api/settings-export.json?token=${encodeURIComponent(token)}`; };
  $('#btnSetImport').onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) return;
      let data;
      try { data = JSON.parse(await f.text()); } catch (e) { toast('Berkas tidak bisa dibaca.', 'err'); return; }
      if (!data || data.kind !== 'pengaturan') { toast('Ini bukan berkas pengaturan Sirekap.', 'err'); return; }
      const c = data.cfg || {};
      modal({
        title: 'Muat pengaturan dari berkas?',
        body: `<p><b>${esc(c.titleMain || '')}</b><br>${esc(c.schoolName || '')} · ${(c.candidates || []).length} calon · ${esc(c.seats)} terpilih</p>Seluruh pengaturan sekarang (identitas, gambar, calon, aturan, penandatangan) diganti isi berkas. PIN dan data suara tidak berubah.`,
        fields: [{ name: 'pin', type: 'password', label: 'PIN operator' }],
        confirmText: 'Muat pengaturan',
        onSubmit: (v) => http('POST', '/api/settings-import', { pin: v.pin, data }),
      }).then((r) => { if (r) { refreshForms(); toast('Pengaturan dimuat', 'ok'); } });
    };
    inp.click();
  };
  function refreshForms() {
    if (!setUi) return;
    ['identity', 'cands', 'rules', 'officials'].forEach((k) => { setUi[k].dirty = false; });
  }
  $('#btnWizard').onclick = () => modal({
    title: 'Buka wizard pengaturan?',
    body: 'Wizard menampilkan langkah-langkah pengaturan dari awal. Isian yang sudah ada tetap dipakai dan bisa diperbaiki. Selama wizard terbuka, perubahan tidak meminta PIN.',
    fields: [{ name: 'pin', type: 'password', label: 'PIN operator' }],
    confirmText: 'Buka wizard',
    onSubmit: (v) => act('rerun_setup', { pin: v.pin }),
  });

  // ---------- wizard pertama kali ----------
  const WZ_STEPS = ['Sekolah', 'Calon', 'Aturan', 'Penandatangan', 'Selesai'];
  function renderWizard() {
    const show = !S.cfg.setupDone;
    $('#wizard').hidden = !show;
    document.body.classList.toggle('wz-open', show);
    if (!show) { wz = null; return; }
    if (!wz) {
      wz = { step: 0, ui: SirekapSettings.create(ctxFor(true)) };
      wz.ui.identity.build($('#wzIdentity'));
      wz.ui.media.build($('#wzMedia'));
      wz.ui.cands.build($('#wzCands'));
      wz.ui.rules.build($('#wzRules'));
      wz.ui.officials.build($('#wzOfficials'));
      wzGo(0);
    }
    const ui = wz.ui;
    const typing = document.activeElement && $('#wizard').contains(document.activeElement) && document.activeElement.matches('input,select,textarea');
    ui.media.fill();
    if (!typing) { ui.identity.fill(); ui.cands.fill(); ui.rules.fill(); ui.officials.fill(); }
    if (wz.step === 4) wzSummary();
  }
  function wzGo(i) {
    wz.step = i;
    $$('#wizard [data-step]').forEach((s) => { s.hidden = Number(s.dataset.step) !== i; });
    $('#wzSteps').innerHTML = WZ_STEPS.map((n, k) => `<li class="${k === i ? 'on' : k < i ? 'done' : ''}">${k + 1}. ${n}</li>`).join('');
    $('#wzBack').hidden = i === 0;
    $('#wzNext').textContent = i === 4 ? 'Selesai & mulai gunakan' : 'Lanjut';
    $('#wzErr').textContent = '';
    if (i === 4) wzSummary();
    $('.wz-body').scrollTop = 0;
  }
  function wzSummary() {
    const c = S.cfg;
    const r = S.rules;
    const v = wz.ui.rules.voters() || S.state.stats.voters;
    $('#wzDone').innerHTML = `<div class="wz-sum"><p><b>${esc(c.titleMain)}</b><br>${esc(c.titleSub)}<br>${esc(c.dayDate)} · ${esc(c.place)}</p>`
      + `<p>${S.candidates.length} ${c.candidateType === 'pasangan' ? 'pasangan calon' : 'calon'}, dipilih <b>${r.seats}</b>. Pemilih (DPT): <b>${v}</b>.</p>`
      + `<ol>${S.candidates.map((x) => `<li>${esc(x.label)}</li>`).join('')}</ol></div>`
      + '<p>Setelah ini: coba dulu di <b>Mode Latihan</b> (ada tombol simulasi), cek tampilan <b>Layar LCD</b>, lalu pindah ke <b>Data resmi</b> saat penghitungan sebenarnya. Semua isian bisa diubah di tab <b>Pengaturan</b>.</p>';
  }
  $('#wzBack').onclick = () => { if (wz && wz.step > 0) wzGo(wz.step - 1); };
  $('#wzNext').onclick = async () => {
    if (!wz) return;
    const ui = wz.ui;
    const btn = $('#wzNext');
    btn.disabled = true;
    $('#wzErr').textContent = '';
    try {
      if (wz.step === 0) await ui.identity.save();
      if (wz.step === 1) await ui.cands.save();
      if (wz.step === 2) { ui.rules.validate(); await ui.rules.save(); }
      if (wz.step === 3) await ui.officials.save();
      if (wz.step === 4) {
        await act('finish_setup', { voters: ui.rules.voters() || S.state.stats.voters });
        toast('Pengaturan selesai. Selamat bekerja!', 'ok');
        refreshForms();
        return;
      }
      wzGo(wz.step + 1);
    } catch (e) {
      $('#wzErr').textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  };
  $('#btnSwitchMode').onclick = () => {
    const to = S.mode === 'resmi' ? 'latihan' : 'resmi';
    modal({
      title: to === 'resmi' ? 'Pindah ke DATA RESMI?' : 'Pindah ke mode latihan?',
      body: to === 'resmi'
        ? 'Data latihan tetap tersimpan terpisah. Penghitungan berikutnya tercatat sebagai <b>data resmi</b> dan label MODE LATIHAN hilang dari layar LCD.'
        : 'Data resmi tetap tersimpan dan tidak berubah. Anda bisa kembali ke data resmi kapan saja.',
      fields: [{ name: 'pin', type: 'password', label: 'PIN operator' }],
      confirmText: 'Pindah',
      onSubmit: (v) => act('set_mode', { pin: v.pin, mode: to }),
    }).then((r) => { if (r) toast(`Sekarang memakai ${to === 'resmi' ? 'DATA RESMI' : 'data latihan'}`, 'ok'); });
  };
  $('#btnReset').onclick = () => {
    if (S.mode === 'latihan') {
      modal({
        title: 'Reset data latihan?',
        body: 'Semua input latihan dikosongkan. File lama diarsipkan, tidak dihapus.',
        confirmText: 'Reset data latihan', danger: true,
        onSubmit: () => act('reset', { reason: 'Reset latihan' }),
      }).then((r) => { if (r) toast('Data latihan direset', 'ok'); });
      return;
    }
    modal({
      title: 'Reset DATA RESMI?',
      body: '<p class="note">Seluruh hasil penghitungan resmi akan dikosongkan dari layar dan laporan. File lama diarsipkan di folder data (tidak dihapus).</p>',
      fields: [
        { name: 'reason', label: 'Alasan (wajib)' },
        { name: 'confirm', label: 'Ketik RESET untuk konfirmasi' },
        { name: 'pin', type: 'password', label: 'PIN operator' },
      ],
      confirmText: 'Reset data resmi', danger: true,
      onSubmit: (v) => act('reset', { pin: v.pin, confirm: v.confirm, reason: v.reason }),
    }).then((r) => { if (r) toast('Data resmi direset', 'ok'); });
  };
  $('#simStart').onclick = () => act('simulate', { count: Number($('#simCount').value), interval: Number($('#simSpeed').value) }).then(() => toast('Simulasi dimulai', 'ok')).catch((e) => toast(e.message, 'err'));
  $('#simStop').onclick = () => act('simulate_stop').then(() => toast('Simulasi dihentikan')).catch((e) => toast(e.message, 'err'));
  $('#btnVoters').onclick = () => modal({
    title: 'Ubah jumlah pemilih (DPT)',
    fields: [
      { name: 'value', type: 'number', label: 'Jumlah pemilih', value: S.state.stats.voters },
      { name: 'reason', label: 'Alasan (wajib)' },
      { name: 'pin', type: 'password', label: 'PIN operator' },
    ],
    confirmText: 'Simpan',
    onSubmit: (v) => act('set_voters', { pin: v.pin, value: Number(v.value), reason: v.reason }),
  }).then((r) => { if (r) toast('Jumlah pemilih diubah', 'ok'); });
  $('#btnPin').onclick = () => modal({
    title: 'Ganti PIN operator',
    fields: [
      { name: 'oldPin', type: 'password', label: 'PIN lama' },
      { name: 'newPin', type: 'password', label: 'PIN baru (4–6 angka)' },
      { name: 'newPin2', type: 'password', label: 'Ulangi PIN baru' },
    ],
    confirmText: 'Ganti PIN',
    onSubmit: (v) => {
      if (v.newPin !== v.newPin2) throw new Error('PIN baru tidak sama.');
      return act('change_pin', { oldPin: v.oldPin, newPin: v.newPin });
    },
  }).then((r) => { if (r) toast('PIN diganti', 'ok'); });

  boot();
}());
