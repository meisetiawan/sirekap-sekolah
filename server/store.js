'use strict';
// Penyimpanan: config.json + log peristiwa append-only (events-<mode>.jsonl).
// Tiap peristiwa langsung di-fsync ke disk agar tahan listrik padam.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const defaults = require('./defaults');
const { normalize, migrateV1 } = require('./config');

const BACKUP_EVERY_EVENTS = 10;
const BACKUP_EVERY_MS = 60 * 1000;
const BACKUP_KEEP = 60;

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function writeFileAtomic(file, text) {
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  fs.writeSync(fd, text);
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  fs.renameSync(tmp, file);
}

class Store {
  constructor(dataDir, opts = {}) {
    this.dir = dataDir;
    this.root = opts.root || path.join(__dirname, '..');
    this.backupDir = path.join(dataDir, 'backup');
    this.mediaDir = path.join(dataDir, 'media');
    fs.mkdirSync(this.backupDir, { recursive: true });
    fs.mkdirSync(this.mediaDir, { recursive: true });
    this.cfgFile = path.join(dataDir, 'config.json');
    this.cfg = this.loadConfig();
    this.mode = this.cfg.dataMode === 'resmi' ? 'resmi' : 'latihan';
    this.loadEvents();
    this.sinceBackup = 0;
    this.lastBackupAt = Date.now();
    this.dirty = false;
    setInterval(() => { if (this.dirty) this.backup(); }, BACKUP_EVERY_MS).unref();
  }

  loadConfig() {
    let saved = {};
    if (fs.existsSync(this.cfgFile)) {
      try { saved = JSON.parse(fs.readFileSync(this.cfgFile, 'utf8')); } catch (e) {
        const bad = `${this.cfgFile}.rusak-${stamp()}`;
        fs.copyFileSync(this.cfgFile, bad);
        console.error(`config.json rusak, disalin ke ${bad}; memakai bawaan.`);
      }
    }
    const isNew = !fs.existsSync(this.cfgFile);
    if (!isNew && !saved.schemaVersion && saved.candidates) {
      // Pengaturan versi 1: simpan salinan, lalu pindahkan ke skema baru.
      fs.copyFileSync(this.cfgFile, path.join(this.backupDir, `config-v1-sebelum-migrasi-${stamp()}.json`));
      saved = migrateV1(saved, { root: this.root, mediaDir: this.mediaDir });
      const cfg = normalize(saved);
      writeFileAtomic(this.cfgFile, JSON.stringify(cfg, null, 2));
      console.log('Pengaturan lama dipindahkan ke format baru (salinan lama di data/backup).');
      return cfg;
    }
    return normalize(isNew ? defaults() : saved);
  }

  saveConfig() {
    writeFileAtomic(this.cfgFile, JSON.stringify(this.cfg, null, 2));
  }

  eventsFile(mode = this.mode) {
    return path.join(this.dir, `events-${mode}.jsonl`);
  }

  loadEvents() {
    const file = this.eventsFile();
    this.events = [];
    this.seq = 0;
    if (!fs.existsSync(file)) return;
    let text = fs.readFileSync(file, 'utf8');
    // Perbaiki baris terakhir yang terpotong (mis. listrik padam saat menulis).
    if (text.length && !text.endsWith('\n')) {
      fs.appendFileSync(file, '\n');
      text += '\n';
    }
    let skipped = 0;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const ev = JSON.parse(line);
        this.events.push(ev);
        this.seq = Math.max(this.seq, ev.seq || 0);
      } catch (e) { skipped += 1; }
    }
    if (skipped) console.warn(`${skipped} baris rusak dilewati di ${file}`);
  }

  append(ev) {
    const full = { seq: this.seq + 1, ts: new Date().toISOString(), id: ev.id || crypto.randomUUID(), ...ev };
    full.seq = this.seq + 1;
    const fd = fs.openSync(this.eventsFile(), 'a');
    try {
      fs.writeSync(fd, `${JSON.stringify(full)}\n`);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    this.seq = full.seq;
    this.events.push(full);
    this.dirty = true;
    this.sinceBackup += 1;
    if (this.sinceBackup >= BACKUP_EVERY_EVENTS || Date.now() - this.lastBackupAt > BACKUP_EVERY_MS) this.backup();
    return full;
  }

  // Apakah file peristiwa suatu mode berisi input surat/suara (belum direset)?
  hasCountData(mode) {
    if (mode === this.mode) return this.events.some((e) => /^(lembar_add|tally_vote|tally_sheet)$/.test(e.type));
    const file = this.eventsFile(mode);
    if (!fs.existsSync(file)) return false;
    return /"type":"(lembar_add|tally_vote|tally_sheet)"/.test(fs.readFileSync(file, 'utf8'));
  }

  backup() {
    const file = this.eventsFile();
    this.sinceBackup = 0;
    this.lastBackupAt = Date.now();
    this.dirty = false;
    if (!fs.existsSync(file)) return null;
    const dest = path.join(this.backupDir, `events-${this.mode}-${stamp()}.jsonl`);
    fs.copyFileSync(file, dest);
    try { fs.copyFileSync(this.cfgFile, path.join(this.backupDir, 'config-terakhir.json')); } catch (e) { /* belum ada config */ }
    const mine = fs.readdirSync(this.backupDir).filter((f) => f.startsWith(`events-${this.mode}-`)).sort();
    while (mine.length > BACKUP_KEEP) fs.unlinkSync(path.join(this.backupDir, mine.shift()));
    return dest;
  }

  switchMode(mode) {
    this.backup();
    this.mode = mode;
    this.cfg.dataMode = mode;
    this.saveConfig();
    this.loadEvents();
  }

  // Reset tidak menghapus: file lama diarsipkan dengan nama baru.
  resetMode() {
    this.backup();
    const file = this.eventsFile();
    let archived = null;
    if (fs.existsSync(file)) {
      archived = path.join(this.dir, `arsip-events-${this.mode}-${stamp()}.jsonl`);
      fs.renameSync(file, archived);
    }
    this.loadEvents();
    return archived;
  }
}

module.exports = { Store, stamp };
