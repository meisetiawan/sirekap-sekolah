// Suara efek sintetis (Web Audio). Tidak memakai file audio, berjalan tanpa internet.
(function () {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = AC ? new AC() : null;

  function tone(freq, at, dur, type, gain, vol) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    const peak = Math.max(0.0002, gain * vol);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  const FX = {
    // Lembar sah: "ding" hangat dengan harmonik.
    sah: (v) => { tone(1046.5, 0, 0.7, 'sine', 0.32, v); tone(2093, 0, 0.35, 'sine', 0.08, v); tone(1568, 0.005, 0.45, 'sine', 0.1, v); },
    // Blanko: ding lebih lembut dan rendah.
    blanko: (v) => { tone(784, 0, 0.55, 'sine', 0.22, v); },
    // Tidak sah: dua nada rendah "tut-tut".
    tidak_sah: (v) => { tone(233, 0, 0.17, 'square', 0.1, v); tone(185, 0.22, 0.24, 'square', 0.1, v); },
    // Tally per suara: ketukan pendek.
    vote: (v) => { tone(1318.5, 0, 0.16, 'triangle', 0.25, v); },
    // Pembatalan / perubahan: nada turun.
    void: (v) => { tone(659, 0, 0.2, 'sine', 0.2, v); tone(494, 0.17, 0.32, 'sine', 0.2, v); },
    edit: (v) => { tone(659, 0, 0.2, 'sine', 0.18, v); tone(784, 0.17, 0.3, 'sine', 0.18, v); },
    // Finalisasi: fanfare singkat.
    final: (v) => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.14, 0.32, 'triangle', 0.22, v));
      [523.25, 659.25, 783.99, 1046.5].forEach((f) => tone(f, 0.62, 1.6, 'triangle', 0.13, v));
      tone(261.63, 0.62, 1.6, 'sine', 0.18, v);
    },
  };
  FX.test = FX.sah;

  window.Sfx = {
    available: !!ctx,
    get running() { return !!ctx && ctx.state === 'running'; },
    unlock() { if (ctx && ctx.state !== 'running') return ctx.resume(); return Promise.resolve(); },
    play(name, volume = 0.8) {
      if (!ctx || ctx.state !== 'running' || !FX[name]) return;
      FX[name](Math.max(0, Math.min(1, volume)));
    },
  };
}());
