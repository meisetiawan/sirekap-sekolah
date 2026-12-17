// Utilitas bersama halaman Operator, Layar, dan Berita Acara.
(function () {
  const pad = (n) => String(n).padStart(2, '0');
  const U = {
    $: (sel, root = document) => root.querySelector(sel),
    $$: (sel, root = document) => [...root.querySelectorAll(sel)],
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    time: (ts) => { if (!ts) return '–'; const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; },
    dateTime: (ts) => { if (!ts) return '–'; const d = new Date(ts); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; },
    initials: (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(''),
    STATUS: { sah: 'SAH', blanko: 'BLANKO', tidak_sah: 'TIDAK SAH' },
    // Elemen foto calon dengan cadangan inisial bila foto belum ada / gagal dimuat.
    photo(c, cls = 'photo') {
      const wrap = document.createElement('div');
      wrap.className = cls;
      const fallback = () => {
        wrap.innerHTML = '';
        const ph = document.createElement('div');
        ph.className = 'photo-ph';
        ph.textContent = U.initials(c.name);
        wrap.appendChild(ph);
      };
      if (c.photo) {
        const img = new Image();
        img.alt = c.name;
        img.onerror = fallback;
        img.src = c.photo;
        wrap.appendChild(img);
      } else fallback();
      wrap.dataset.src = c.photo || '';
      return wrap;
    },
  };
  // Foto calon perorangan, atau dua foto berdampingan untuk pasangan calon.
  U.photoSet = (c, cls = 'photo') => {
    if (!c.name2) return U.photo(c, cls);
    const duo = document.createElement('div');
    duo.className = `${cls} duo`;
    duo.appendChild(U.photo(c, 'duo-a'));
    duo.appendChild(U.photo({ name: c.name2, photo: c.photo2 }, 'duo-b'));
    return duo;
  };
  U.nameHtml = (c) => (c.name2 ? `${U.esc(c.name)}<small>&amp; ${U.esc(c.name2)}</small>` : U.esc(c.name));
  window.U = U;
}());
