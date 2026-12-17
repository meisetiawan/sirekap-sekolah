// Layar LCD: hanya-lihat, menerima data realtime lewat Server-Sent Events.
(function () {
  const { $, esc } = U;
  // ?preview=1 dipakai pratinjau kecil di halaman Operator: tanpa suara.
  const PREVIEW = new URLSearchParams(location.search).has('preview');
  if (PREVIEW) window.Sfx = { available: false, running: false, unlock: () => Promise.resolve(), play: () => {} };
  const W = 1920;
  const H = 1080;
  // Tata letak kartu menyesuaikan jumlah calon: 1 kolom (≤3), 2 kolom (≤8), 3 kolom (9–12).
  const AREA_W = 1404;
  const AREA_H = 816;
  const COL_GAP = 24;
  let L = { cols: 2, rows: 4, w: 690, h: 190, gap: 18 };
  function layoutFor(n) {
    const cols = n <= 3 ? 1 : n <= 8 ? 2 : 3;
    const rows = Math.ceil(n / cols);
    const gap = 18;
    const h = Math.min(cols === 1 ? 250 : 200, Math.floor((AREA_H - gap * (rows - 1)) / rows));
    return { cols, rows, gap, h, w: Math.floor((AREA_W - COL_GAP * (cols - 1)) / cols) };
  }

  // Tally gerbang lima (ukuran alami; diperkecil otomatis bila lebih dari 2 baris)
  const G_W = 34; // lebar satu kelompok
  const G_GAP = 12;
  const ROW_H = 28;
  const ROW_GAP_T = 8;
  const PER_ROW = 7;
  const TALLY_W = PER_ROW * (G_W + G_GAP) - G_GAP;
  const TALLY_BOX_H = 64;

  const stage = $('#stage');
  function fit() {
    const s = Math.min(window.innerWidth / W, window.innerHeight / H);
    stage.style.transform = `translate(${(window.innerWidth - W * s) / 2}px, ${(window.innerHeight - H * s) / 2}px) scale(${s})`;
  }
  window.addEventListener('resize', fit);
  fit();

  let prev = null;
  const cards = {}; // no -> { el, votes, shownVotes }
  let builtFor = '';

  function tallySvg(n, prevN) {
    const groups = Math.ceil(n / 5);
    const rows = Math.max(1, Math.ceil(groups / PER_ROW));
    const h = rows * ROW_H + (rows - 1) * ROW_GAP_T;
    const scale = Math.min(1, TALLY_BOX_H / h);
    let out = `<svg width="${Math.round(TALLY_W * scale)}" height="${Math.round(h * scale)}" viewBox="-2 -1 ${TALLY_W + 4} ${h + 2}">`;
    for (let i = 0; i < n; i += 1) {
      const g = Math.floor(i / 5);
      const k = i % 5;
      const x0 = (g % PER_ROW) * (G_W + G_GAP);
      const y0 = Math.floor(g / PER_ROW) * (ROW_H + ROW_GAP_T);
      const cls = i >= prevN ? ' class="new"' : '';
      if (k < 4) {
        const x = x0 + 4 + k * 8.5;
        out += `<line${cls ? ' class="new"' : ''} pathLength="1" x1="${x}" y1="${y0 + 1}" x2="${x}" y2="${y0 + ROW_H - 1}"/>`;
      } else {
        out += `<line class="slash${cls ? ' new' : ''}" pathLength="1" x1="${x0 - 1}" y1="${y0 + ROW_H - 3}" x2="${x0 + G_W + 1}" y2="${y0 + 3}"/>`;
      }
    }
    return `${out}</svg>`;
  }

  function animateCount(c, to) {
    const from = c.shownVotes;
    if (from === to) return;
    const start = performance.now();
    const dur = Math.min(700, 180 + Math.abs(to - from) * 40);
    cancelAnimationFrame(c.raf);
    const step = (t) => {
      const p = Math.min(1, (t - start) / dur);
      const v = Math.round(from + (to - from) * (1 - (1 - p) ** 3));
      c.countEl.textContent = v;
      c.shownVotes = v;
      if (p < 1) c.raf = requestAnimationFrame(step);
    };
    c.raf = requestAnimationFrame(step);
  }

  function buildCards(cands) {
    const key = cands.map((c) => `${c.no}|${c.name}|${c.name2}|${c.photo}|${c.photo2}`).join(';');
    if (key === builtFor) return;
    builtFor = key;
    L = layoutFor(cands.length);
    stage.style.setProperty('--card-w', `${L.w}px`);
    stage.style.setProperty('--card-h', `${L.h}px`);
    stage.dataset.cols = L.cols;
    stage.classList.toggle('pairs', cands.some((c) => c.name2));
    for (const k of Object.keys(cards)) if (!cands.some((c) => c.no === k)) delete cards[k];
    const area = $('#cardArea');
    area.innerHTML = '';
    cands.forEach((c, i) => {
      const el = document.createElement('div');
      el.className = 'card';
      const ph = U.photoSet(c, 'photo');
      ph.insertAdjacentHTML('beforeend', `<div class="rank">–</div><div class="nourut">NO. ${esc(c.no)}</div>`);
      el.appendChild(ph);
      const len = c.name.length + (c.name2 ? c.name2.length : 0);
      el.insertAdjacentHTML('beforeend', `
        <div class="mid">
          <div class="name${len > 38 ? ' long' : ''}${len > 52 ? ' xlong' : ''}" title="${esc(c.label || c.name)}">${U.nameHtml(c)}</div>
          <div class="tally"></div>
          <div class="bar"><i></i></div>
        </div>
        <div class="count">0</div>
        <span class="tag tag-seri">SERI</span>
        <span class="tag tag-elected">TERPILIH</span>`);
      area.appendChild(el);
      const old = cards[c.no];
      cards[c.no] = {
        el, countEl: el.querySelector('.count'), rankEl: el.querySelector('.rank'), tallyEl: el.querySelector('.tally'),
        barEl: el.querySelector('.bar i'), votes: 0, shownVotes: 0, raf: 0,
      };
      if (old) { cards[c.no].votes = old.votes; cards[c.no].shownVotes = old.votes; cards[c.no].countEl.textContent = old.votes; cards[c.no].tallyEl.innerHTML = tallySvg(old.votes, old.votes); }
      place(cards[c.no], i);
    });
    // Tirai: daftar calon tanpa angka.
    const roster = $('#roster');
    roster.innerHTML = '';
    cands.forEach((c) => {
      const p = document.createElement('div');
      p.className = 'person';
      p.appendChild(U.photoSet(c, 'photo'));
      p.insertAdjacentHTML('beforeend', `<div class="pno">${esc(c.no)}</div><div class="pname">${U.nameHtml(c)}</div>`);
      roster.appendChild(p);
    });
    const per = cands.length <= 8 ? cands.length : Math.ceil(cands.length / 2);
    roster.style.setProperty('--per', per);
    roster.classList.toggle('small', cands.length > 8 || (cands.some((c) => c.name2) && cands.length > 4));
    // Judul kolom: rentang peringkat tiap kolom.
    const heads = $('#colHeads');
    heads.innerHTML = Array.from({ length: L.cols }, (_, k) => {
      const a = k * L.rows + 1;
      const b = Math.min(cands.length, (k + 1) * L.rows);
      return `<div class="colhead${k === 0 ? ' colhead-left' : ''}" style="left:${k * (L.w + COL_GAP)}px;width:${L.w}px"><span>Peringkat ${a}${b > a ? ` – ${b}` : ''}</span>${k === 0 ? '<em id="zoneLabel"></em>' : ''}</div>`;
    }).join('');
  }

  function place(c, idx) {
    const col = Math.floor(idx / L.rows);
    const row = idx % L.rows;
    c.el.style.transform = `translate(${col * (L.w + COL_GAP)}px, ${row * (L.h + L.gap)}px)`;
  }

  function setText(sel, v) { const e = $(sel); if (e && e.textContent !== String(v)) e.textContent = v; }

  function rulesText(s) {
    const r = s.rules;
    const sub = s.header.office ? ` sebagai ${esc(s.header.office)}` : '';
    const what = r.candidateType === 'pasangan' ? 'pasangan calon' : 'calon';
    const pick = r.minPick === r.maxPick ? (r.maxPick === 1 ? `<b>1</b> ${what}` : `tepat <b>${r.maxPick}</b> ${what}`)
      : r.minPick > 1 ? `<b>${r.minPick}–${r.maxPick}</b> ${what}` : `<b>maksimal ${r.maxPick}</b> ${what}`;
    const lines = [`Tiap pemilih memilih ${pick}.`, `Dipilih <b>${r.seats}</b> suara terbanyak${sub}.`];
    const bad = [];
    if (r.minPick > 1) bad.push(`kurang dari ${r.minPick}`);
    bad.push(`lebih dari ${r.maxPick}`);
    lines.push(`Coblosan ${bad.join(' atau ')} = <b>tidak sah</b>.`);
    lines.push(r.blankValid ? 'Tanpa coblosan = <b>blanko</b> (tetap sah).' : 'Tanpa coblosan = <b>tidak sah</b>.');
    return lines.join('<br>');
  }

  function renderHeader(s) {
    const h = s.header;
    const rt = rulesText(s);
    const ru = $('.rules');
    if (ru.innerHTML !== rt) ru.innerHTML = rt;
    stage.classList.toggle('no-blanko', !s.rules.blankValid);
    const bg = h.latar ? `url("${h.latar}")` : 'none';
    if (stage.dataset.bg !== bg) { stage.dataset.bg = bg; stage.style.setProperty('--latar', bg); }
    document.title = `Layar Rekap – ${h.titleMain}`;
    setText('#tEyebrow', h.eyebrow);
    setText('#tMain', h.titleMain);
    const tl = (h.titleMain || '').length;
    $('#tMain').className = tl > 62 ? 'xlong' : tl > 46 ? 'long' : '';
    setText('#tSub', h.titleSub);
    setText('#tMeta', `${h.dayDate} · ${h.place}`);
    const ls = $('#logoSekolah');
    const lp = $('#logoPanitia');
    if (h.logoSekolah && ls.getAttribute('src') !== h.logoSekolah) ls.src = h.logoSekolah;
    if (h.logoPanitia && lp.getAttribute('src') !== h.logoPanitia) lp.src = h.logoPanitia;
    ls.parentElement.hidden = !h.logoSekolah;
    lp.parentElement.hidden = !h.logoPanitia;
    $('#modePill').hidden = h.mode !== 'latihan';
    const sp = $('#statePill');
    sp.hidden = s.screen !== 'live';
    if (s.screen !== 'live') { sp.className = 'pill'; sp.textContent = ''; }
    else if (s.final) { sp.className = 'pill pill-final'; sp.textContent = 'Hasil akhir'; }
    else { sp.className = 'pill pill-live'; sp.textContent = 'Live'; }
  }

  function renderLive(s) {
    const Lv = s.live;
    const st = Lv.stats;
    const showTie = Lv.tie;
    stage.classList.toggle('hide-tally', !s.showTally);
    Lv.ranking.forEach((no, idx) => {
      const c = cards[no];
      if (!c) return;
      const d = Lv.votes[no];
      const isTie = showTie && d.zone === 'tie';
      c.el.classList.toggle('zone-top', idx < s.seats && !isTie);
      c.el.classList.toggle('is-tie', isTie);
      c.el.classList.toggle('is-elected', s.final && d.zone === 'in');
      c.rankEl.textContent = d.rank;
      if (d.votes !== c.votes) {
        const grew = d.votes > c.votes;
        c.tallyEl.innerHTML = tallySvg(d.votes, grew ? c.votes : d.votes);
        if (grew && prev && prev.live) {
          c.el.classList.remove('bump');
          void c.el.offsetWidth; // mulai ulang animasi
          c.el.classList.add('bump');
        }
        c.votes = d.votes;
        animateCount(c, d.votes);
      } else if (!c.tallyEl.firstChild) {
        c.tallyEl.innerHTML = tallySvg(d.votes, d.votes);
      }
      c.barEl.style.width = `${Math.min(100, (d.votes / Math.max(1, st.voters)) * 100)}%`;
      place(c, idx);
    });

    setText('#zoneLabel', showTie ? `Seri kursi ke-${s.seats}` : `Zona ${s.seats} terpilih`);
    setText('#sCounted', st.counted);
    setText('#sVoters', st.voters);
    setText('#sRemaining', st.remaining);
    setText('#sPct', `${Math.round((st.counted / Math.max(1, st.voters)) * 100)}%`);
    $('#sProgress').style.width = `${Math.min(100, (st.counted / Math.max(1, st.voters)) * 100)}%`;
    setText('#sSah', st.sah);
    setText('#sBlanko', st.blanko);
    setText('#sTs', st.tidakSah);
    setText('#sVotes', st.totalVotes);
    setText('#sUpdated', U.time(st.lastTs));

    const ls = Lv.lastSheet;
    const box = $('#lastSheet');
    let html = '–';
    if (ls && ls.kind === 'lembar') {
      html = `<span class="no">#${ls.no}</span>${ls.picks.length && ls.status !== 'tidak_sah' ? ls.picks.map((p) => `<span class="chip">${esc(p)}</span>`).join('') : ''}<span class="st st-${ls.status}">${U.STATUS[ls.status]}</span>`;
    } else if (ls) {
      html = `<span class="no">Surat</span><span class="st st-${ls.status}">${U.STATUS[ls.status]}</span>`;
    }
    if (box.innerHTML !== html) {
      box.innerHTML = html;
      box.classList.remove('flash');
      void box.offsetWidth;
      box.classList.add('flash');
    }

    // Hasil akhir
    $('#lastBox').hidden = s.final;
    $('.rules').hidden = s.final;
    $('#resultBox').hidden = !s.final;
    if (s.final) {
      const nameOf = (no) => (s.candidates.find((c) => c.no === no) || {}).label || no;
      const elected = Lv.ranking.filter((no) => Lv.votes[no].zone === 'in');
      const what = s.rules.candidateType === 'pasangan' ? 'pasangan calon' : 'calon';
      let txt = elected.length
        ? `<b>${elected.length === 1 && s.seats === 1 ? `${what[0].toUpperCase()}${what.slice(1)} terpilih` : `${elected.length} ${what} terpilih`}</b>: ${elected.map((no) => `${esc(no)} ${esc(nameOf(no))}`).join('; ')}`
        : '';
      if (txt && !txt.endsWith('.')) txt += '.';
      if (Lv.tie) {
        txt += `${txt ? '<br>' : ''}<span class="seri">SERI untuk ${Lv.seatsContested} kursi</span> antara ${Lv.tieCandidates.map((no) => `${esc(no)} ${esc(nameOf(no))}`).join('; ')} — ${esc(s.rules.tieText)}.`;
      }
      $('#resultText').innerHTML = txt;
      const tn = $('#tieNote');
      tn.hidden = !Lv.tieNote;
      tn.textContent = Lv.tieNote ? `Keputusan: ${Lv.tieNote}` : '';
    }
  }

  function playFx(s) {
    if (!prev || !s.sound || s.screen !== 'live' || prev.screen !== 'live') return;
    if (s.lastFx && (!prev.lastFx || s.lastFx.seq > prev.lastFx.seq)) Sfx.play(s.lastFx.fx, s.volume);
  }

  // ---------- Pop-up per surat suara (3 detik) ----------
  // Saat pop-up tampil, angka di papan ditahan dulu; begitu pop-up hilang, angka naik
  // sehingga hadirin melihat perubahan. Bila surat berikutnya masuk sebelum pop-up
  // selesai, papan langsung menyusul surat sebelumnya lalu pop-up berganti.
  const POP_MS = 3000;
  const popEl = $('#pop');
  const popBox = $('#popBox');
  let popSeq = null; // seq pop-up terakhir yang sudah diketahui
  let popTimer = 0;
  let deferred = null; // state terbaru yang belum digambar ke papan

  const chipList = (picks) => (picks && picks.length ? picks.map((p) => `<span class="chip">${esc(p)}</span>`).join('') : '<span>tanpa coblosan</span>');
  function candTiles(s, picks, cls) {
    const wrap = document.createElement('div');
    const pair = s.candidates.some((x) => x.name2);
    wrap.className = `pop-cands${picks.length > 4 || (pair && picks.length > 2) ? ' many' : ''}${picks.length > 6 ? ' lots' : ''}${pair ? ' pairs' : ''}${cls ? ` ${cls}` : ''}`;
    picks.forEach((no) => {
      const c = s.candidates.find((x) => x.no === no) || { no, name: no };
      const d = document.createElement('div');
      d.className = 'pop-cand';
      d.appendChild(U.photoSet(c, 'photo'));
      d.insertAdjacentHTML('beforeend', `<div class="pno">${esc(c.no)}</div><div class="pname">${U.nameHtml(c)}</div>`);
      wrap.appendChild(d);
    });
    return wrap;
  }
  function popBody(s, p) {
    const st = p.status;
    const badge = `<span class="pop-badge st-${st}">${U.STATUS[st]}</span>`;
    const frag = document.createDocumentFragment();
    const add = (html) => { const t = document.createElement('div'); t.innerHTML = html; while (t.firstChild) frag.appendChild(t.firstChild); };
    let boxCls = `ps-${st}`;
    if (p.kind === 'void') {
      boxCls = 'koreksi';
      add('<div class="pop-eyebrow">Koreksi</div>');
      add(`<div class="pop-head"><div class="pop-title">Surat suara ke-<b>${p.no}</b></div><span class="pop-badge void">DIBATALKAN</span></div>`);
      add('<div class="pop-sub">Surat ini tidak lagi dihitung. Isi sebelumnya:</div>');
      if (p.picks.length) frag.appendChild(candTiles(s, p.picks, 'gone'));
      else add(`<div class="pop-blank">Tanpa coblosan (${s.rules.blankValid ? 'blanko' : 'tidak sah'})</div>`);
    } else {
      if (p.kind === 'edit') {
        boxCls += ' koreksi';
        add('<div class="pop-eyebrow">Koreksi</div>');
      }
      add(`<div class="pop-head"><div class="pop-title">Surat suara ke-<b>${p.no}</b></div>${badge}</div>`);
      if (p.kind === 'edit') add(`<div class="pop-before">Sebelumnya: ${chipList(p.fromPicks)}<span class="st st-${p.fromStatus}">${U.STATUS[p.fromStatus]}</span></div>`);
      if (st === 'blanko') {
        add('<div class="pop-blank">Tidak ada calon yang dicoblos — tetap sah</div>');
      } else if (st === 'tidak_sah' && !p.picks.length) {
        add('<div class="pop-blank bad">Tidak ada calon yang dicoblos — tidak sah</div>');
      } else if (st === 'tidak_sah') {
        const r = s.rules;
        const why = p.picks.length > r.maxPick ? `lebih dari ${r.maxPick}` : `kurang dari ${r.minPick}`;
        add(`<div class="pop-sub warn">${p.picks.length} coblosan (${why}) — tidak dihitung</div>`);
        frag.appendChild(candTiles(s, p.picks, 'bad'));
      } else {
        add(`<div class="pop-sub">Memilih nomor ${p.picks.map(esc).join(', ').replace(/, ([^,]*)$/, ' dan $1')}</div>`);
        frag.appendChild(candTiles(s, p.picks));
      }
    }
    if ((p.kind === 'edit' || p.kind === 'void') && p.reason) add(`<div class="pop-reason">Alasan: ${esc(p.reason)}</div>`);
    add('<div class="pop-timer"></div>');
    return { frag, boxCls };
  }
  function flushBoard() {
    if (deferred) { const d = deferred; deferred = null; if (d.screen === 'live' && d.live) renderLive(d); }
  }
  function closePop(immediate) {
    clearTimeout(popTimer);
    popTimer = 0;
    if (popEl.hidden) return;
    if (immediate) { popEl.hidden = true; popEl.classList.remove('out'); return; }
    popEl.classList.add('out');
    setTimeout(() => { if (!popTimer) { popEl.hidden = true; popEl.classList.remove('out'); } }, 350);
  }
  function showPop(s, p) {
    const { frag, boxCls } = popBody(s, p);
    popBox.className = `pop-box ${boxCls}`;
    popBox.replaceChildren(frag);
    popEl.classList.remove('out');
    popEl.hidden = false;
    // mulai ulang animasi masuk
    popBox.style.animation = 'none'; void popBox.offsetWidth; popBox.style.animation = '';
    popBox.querySelector('.pop-timer').style.animation = `popTimer ${POP_MS}ms linear forwards`;
    clearTimeout(popTimer);
    popTimer = setTimeout(() => { closePop(false); popTimer = 0; flushBoard(); }, POP_MS);
  }

  function render(s) {
    renderHeader(s);
    buildCards(s.candidates);
    const live = s.screen === 'live' && s.live;
    $('#board').hidden = !live;
    $('#curtain').hidden = !!live;
    const p = live ? s.live.pop : null;
    // Pop-up hanya untuk input baru saat layar sudah live (bukan saat halaman baru dibuka / baru ditampilkan).
    const isNewPop = !!(p && prev && prev.screen === 'live' && p.seq > popSeq);
    if (popSeq === null) popSeq = s.lastFx ? s.lastFx.seq : 0;
    if (p) popSeq = Math.max(popSeq, p.seq);
    if (!live) {
      deferred = null;
      closePop(true);
    } else if (isNewPop) {
      flushBoard(); // papan menyusul surat sebelumnya
      deferred = s; // angka surat ini ditampilkan setelah pop-up
      showPop(s, p);
    } else if (popTimer) {
      deferred = s; // pop-up masih tampil: simpan state terbaru
    } else {
      if (s.final || !s.popup) closePop(true);
      renderLive(s);
    }
    playFx(s);
    prev = s;
  }

  // ---------- Koneksi realtime ----------
  function connect() {
    const es = new EventSource('/api/public/stream');
    es.onmessage = (e) => { $('#conn').hidden = true; render(JSON.parse(e.data)); };
    es.addEventListener('fx', (e) => {
      const d = JSON.parse(e.data);
      Sfx.play(d.fx, prev ? prev.volume : 0.8);
      if (!Sfx.running) $('#soundBtn').hidden = false;
    });
    es.onerror = () => { $('#conn').hidden = false; };
  }
  connect();

  // ---------- Suara: browser mewajibkan satu klik ----------
  const soundBtn = $('#soundBtn');
  function checkSound() { soundBtn.hidden = !Sfx.available || Sfx.running; }
  document.addEventListener('pointerdown', () => { Sfx.unlock().then(checkSound); });
  soundBtn.addEventListener('click', () => { Sfx.unlock().then(() => { checkSound(); Sfx.play('test', prev ? prev.volume : 0.8); }); });
  Sfx.unlock().catch(() => {}).then(checkSound);
  setTimeout(checkSound, 500);

  // ---------- Layar tetap menyala, kursor disembunyikan, layar penuh ----------
  let wakeLock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* tidak didukung */ }
  }
  document.addEventListener('visibilitychange', keepAwake);
  keepAwake();
  let idleT = 0;
  const wake = () => { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add('idle'), 2500); };
  document.addEventListener('mousemove', wake);
  wake();
  document.addEventListener('dblclick', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen();
  });
}());
