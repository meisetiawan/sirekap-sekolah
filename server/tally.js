'use strict';
// Logika penghitungan: semua angka dihitung ulang dari daftar peristiwa (event).

// Status surat menurut aturan pemilihan:
// 0 coblosan → BLANKO (sah) atau TIDAK SAH (sesuai pengaturan);
// kurang dari minimal / lebih dari maksimal → TIDAK SAH; selain itu SAH.
function sheetStatus(picks, rules) {
  const n = picks.length;
  const r = typeof rules === 'number' ? { maxPick: rules, minPick: 1, blankValid: true } : rules;
  if (n === 0) return r.blankValid === false ? 'tidak_sah' : 'blanko';
  if (n > r.maxPick || n < (r.minPick || 1)) return 'tidak_sah';
  return 'sah';
}

// Peringkat kompetisi (1, 2, 2, 4) + zona: in (terpilih), tie (SERI di batas kursi), out.
function rankCandidates(cands, seats) {
  const sorted = [...cands].sort((a, b) => b.votes - a.votes || a.no.localeCompare(b.no));
  let prevVotes = null;
  let prevRank = 0;
  sorted.forEach((c, i) => {
    c.rank = c.votes === prevVotes ? prevRank : i + 1;
    prevVotes = c.votes;
    prevRank = c.rank;
  });
  const cutVotes = sorted.length >= seats ? sorted[seats - 1].votes : 0;
  const nextVotes = sorted.length > seats ? sorted[seats].votes : -1;
  const tie = nextVotes === cutVotes;
  sorted.forEach((c) => {
    if (!tie) c.zone = c.votes >= cutVotes && c.rank <= seats ? 'in' : 'out';
    else c.zone = c.votes > cutVotes ? 'in' : c.votes === cutVotes ? 'tie' : 'out';
  });
  const tieCandidates = sorted.filter((c) => c.zone === 'tie').map((c) => c.no);
  const seatsClear = sorted.filter((c) => c.zone === 'in').length;
  return { sorted, tie, cutVotes, tieCandidates, seatsContested: tie ? seats - seatsClear : 0 };
}

function compute(events, cfg) {
  const maxPick = cfg.maxPick;
  const rules = { maxPick, minPick: cfg.minPick || 1, blankValid: cfg.blankValid !== false };
  const seats = cfg.seats;
  const cands = cfg.candidates.map((c) => ({ no: c.no, name: c.name, votes: 0 }));
  const byNo = Object.fromEntries(cands.map((c) => [c.no, c]));

  const entries = [];
  const byId = new Map();
  const st = {
    final: false,
    finalTs: null,
    screen: 'hidden',
    sound: true,
    volume: 0.8,
    showTally: true,
    popup: true,
    tieNote: '',
    voters: cfg.voters,
  };
  let corrections = 0;
  let lastFx = null;
  let lastPop = null; // pop-up per surat di layar LCD (lembar baru / koreksi)
  let lastSeq = 0;
  let lembarNo = 0;

  for (const e of events) {
    lastSeq = e.seq;
    switch (e.type) {
      case 'lembar_add': {
        lembarNo += 1;
        const en = {
          id: e.id, kind: 'lembar', no: lembarNo, picks: e.picks,
          status: sheetStatus(e.picks, rules), ts: e.ts, voided: false, history: [],
        };
        entries.push(en);
        byId.set(en.id, en);
        lastFx = { seq: e.seq, fx: en.status };
        lastPop = { seq: e.seq, kind: 'add', no: en.no, picks: en.picks, status: en.status };
        break;
      }
      case 'lembar_edit': {
        const en = byId.get(e.target);
        if (en && en.kind === 'lembar') {
          lastPop = { seq: e.seq, kind: 'edit', no: en.no, fromPicks: en.picks, fromStatus: en.status, reason: e.reason || '' };
          en.history.push({ picks: en.picks, status: en.status, ts: e.ts, reason: e.reason });
          en.picks = e.picks;
          en.status = sheetStatus(e.picks, rules);
          corrections += 1;
          lastPop.picks = en.picks;
          lastPop.status = en.status;
          lastFx = { seq: e.seq, fx: 'edit' };
        }
        break;
      }
      case 'tally_vote': {
        const en = { id: e.id, kind: 'vote', cand: e.cand, ts: e.ts, voided: false };
        entries.push(en);
        byId.set(en.id, en);
        lastFx = { seq: e.seq, fx: 'vote' };
        break;
      }
      case 'tally_sheet': {
        const en = { id: e.id, kind: 'sheet', sheet: e.sheet, ts: e.ts, voided: false };
        entries.push(en);
        byId.set(en.id, en);
        lastFx = { seq: e.seq, fx: e.sheet };
        break;
      }
      case 'void': {
        const en = byId.get(e.target);
        if (en && !en.voided) {
          en.voided = true;
          en.voidReason = e.reason;
          en.voidTs = e.ts;
          corrections += 1;
          lastFx = { seq: e.seq, fx: 'void' };
          if (en.kind === 'lembar') lastPop = { seq: e.seq, kind: 'void', no: en.no, picks: en.picks, status: en.status, reason: e.reason || '' };
        }
        break;
      }
      case 'display':
        for (const k of ['screen', 'sound', 'volume', 'showTally', 'popup']) if (k in e) st[k] = e[k];
        break;
      case 'finalize':
        st.final = true;
        st.finalTs = e.ts;
        lastFx = { seq: e.seq, fx: 'final' };
        break;
      case 'unlock':
        st.final = false;
        st.finalTs = null;
        break;
      case 'tie_note':
        st.tieNote = e.text;
        break;
      case 'setting':
        if (e.key === 'voters') st.voters = e.value;
        break;
      default:
        break;
    }
  }

  let sah = 0;
  let blanko = 0;
  let tidakSah = 0;
  let firstTs = null;
  let lastTs = null;
  let lastSheet = null;
  for (const en of entries) {
    if (en.voided) continue;
    if (!firstTs) firstTs = en.ts;
    lastTs = en.ts;
    if (en.kind === 'lembar') {
      if (en.status === 'sah') { sah += 1; en.picks.forEach((p) => { if (byNo[p]) byNo[p].votes += 1; }); }
      else if (en.status === 'blanko') blanko += 1;
      else tidakSah += 1;
      lastSheet = { kind: 'lembar', no: en.no, picks: en.picks, status: en.status, ts: en.ts };
    } else if (en.kind === 'vote') {
      if (byNo[en.cand]) byNo[en.cand].votes += 1;
    } else if (en.kind === 'sheet') {
      if (en.sheet === 'sah') sah += 1;
      else if (en.sheet === 'blanko') blanko += 1;
      else tidakSah += 1;
      lastSheet = { kind: 'sheet', status: en.sheet, ts: en.ts };
    }
  }

  const counted = sah + blanko + tidakSah;
  const totalVotes = cands.reduce((s, c) => s + c.votes, 0);
  const rk = rankCandidates(cands, seats);

  const warnings = [];
  if (counted > st.voters) warnings.push(`Surat dihitung (${counted}) melebihi jumlah pemilih (${st.voters}).`);
  for (const c of cands) {
    if (c.votes > sah) warnings.push(`Suara calon ${c.no} (${c.votes}) lebih banyak dari jumlah surat sah berisi (${sah}). Periksa input tally.`);
  }
  if (totalVotes > maxPick * sah) warnings.push(`Total coblosan (${totalVotes}) melebihi ${maxPick} × surat sah berisi (${maxPick * sah}). Periksa input tally.`);

  return {
    lastSeq,
    final: st.final,
    finalTs: st.finalTs,
    screen: st.screen,
    sound: st.sound,
    volume: st.volume,
    showTally: st.showTally,
    popup: st.popup,
    tieNote: st.tieNote,
    lastFx,
    lastPop,
    candidates: cands.map((c) => ({ ...c })),
    ranking: rk.sorted.map((c) => c.no),
    tie: rk.tie && rk.cutVotes > 0,
    tieRaw: rk.tie,
    tieCandidates: rk.tieCandidates,
    seatsContested: rk.seatsContested,
    stats: {
      voters: st.voters, counted, sah, blanko, tidakSah,
      remaining: Math.max(0, st.voters - counted), totalVotes,
      corrections, firstTs, lastTs, nextLembarNo: lembarNo + 1,
    },
    lastSheet,
    warnings,
    entries,
  };
}

module.exports = { compute, sheetStatus, rankCandidates };
