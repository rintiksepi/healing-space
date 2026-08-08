/**
 * ============================================================
 * kontemplasi.js
 * Ruang Hening by Rintik Sepi — Halaman Kontemplasi
 * Mind Upgrader Audio Therapy
 *
 * Fitur:
 * - Protected audio loading via Fetch + Blob + ObjectURL
 * - Custom audio player (tanpa browser controls)
 * - Live reflection synced dengan progress audio
 * - Session progress bar
 * - Dark mode toggle
 * - Audio cleanup saat halaman ditutup
 * - Keyboard shortcut (Space = play/pause)
 * - Proteksi: disable right-click, text select, dev tools shortcuts
 * ============================================================
 */

'use strict';

/* ============================================================
   AUDIO PROTECTION — Browser-level
   ============================================================ */

/** Disable right-click context menu */
document.addEventListener('contextmenu', function (e) {
  e.preventDefault();
});

/** Disable text selection (kecuali di elemen interaktif) */
document.addEventListener('selectstart', function (e) {
  const tag = e.target.tagName;
  if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(tag)) return;
  e.preventDefault();
});

/** Disable drag */
document.addEventListener('dragstart', function (e) {
  e.preventDefault();
});

/** Disable keyboard shortcuts yang bisa membuka source / dev tools */
document.addEventListener('keydown', function (e) {
  // F12
  if (e.key === 'F12') {
    e.preventDefault();
    return false;
  }
  // Ctrl+U (View Source), Ctrl+S (Save), Ctrl+Shift+I, Ctrl+Shift+J
  if (e.ctrlKey) {
    if (
      e.key === 'u' || e.key === 'U' ||
      e.key === 's' || e.key === 'S'
    ) {
      e.preventDefault();
      return false;
    }
    if (e.shiftKey) {
      if (
        e.key === 'i' || e.key === 'I' ||
        e.key === 'j' || e.key === 'J'
      ) {
        e.preventDefault();
        return false;
      }
    }
  }
});

/* ============================================================
   STATE
   ============================================================ */

/** @type {HTMLAudioElement|null} */
let audioEl = null;

/** @type {string|null} URL object URL untuk blob audio */
let audioBlobUrl = null;

/** @type {boolean} Apakah audio sedang diputar */
let isPlaying = false;

/** @type {boolean} Apakah user sedang drag progress bar */
let isSeeking = false;

/** @type {string} Kalimat refleksi saat ini */
let currentReflection = '';

/** Path relatif ke file audio (dari root index.html) */
const AUDIO_PATH = 'audio/kontemplasi-mind-upgrader-audio-therapy.mp3';

/**
 * Kalimat refleksi live — berubah sesuai progress (%)
 * @type {Array<{threshold: number, text: string}>}
 */
const REFLECTIONS = [
  { threshold: 0,   text: 'Tarik napas perlahan.' },
  { threshold: 20,  text: 'Tidak apa jika pikiranmu masih berisik.' },
  { threshold: 40,  text: 'Biarkan semua emosi hadir tanpa dilawan.' },
  { threshold: 60,  text: 'Perhatikan bagian tubuhmu yang masih terasa tegang.' },
  { threshold: 80,  text: 'Apa satu hal yang ingin kamu lepaskan hari ini?' },
  { threshold: 100, text: 'Terima kasih sudah memberi ruang untuk dirimu sendiri.' },
];

/* ============================================================
   DOM REFS
   ============================================================ */
const elLoading       = document.getElementById('player-loading');
const elError         = document.getElementById('player-error');
const elControls      = document.getElementById('player-controls');
const elBtnPlayPause  = document.getElementById('btn-play-pause');
const elIconPlay      = document.getElementById('icon-play');
const elIconPause     = document.getElementById('icon-pause');
const elTimeCurrent   = document.getElementById('time-current');
const elTimeTotal     = document.getElementById('time-total');
const elPlayerStatus  = document.getElementById('player-status');
const elProgressFill  = document.getElementById('player-progress-fill');
const elProgressThumb = document.getElementById('player-progress-thumb');
const elProgressTrack = document.getElementById('player-progress-track');
const elSessionFill   = document.getElementById('session-bar-fill');
const elSessionPct    = document.getElementById('session-progress-pct');
const elReflText      = document.getElementById('live-reflection-text');
const elCompleteCard  = document.getElementById('session-complete-card');
const elThemeToggle   = document.getElementById('theme-toggle');

/* ============================================================
   INIT
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  checkAccess();       // Cek dulu apakah user sudah punya kode akses
  initTheme();
  setupThemeToggle();
  setupProgressBarInteraction();
  setupKeyboardShortcuts();
  setupGateEnterKey();
  // loadAudio() dipanggil dari unlockPage() setelah gate dibuka
});

/* ============================================================
   THEME
   ============================================================ */

/** Inisialisasi tema dari localStorage */
function initTheme() {
  const saved = localStorage.getItem('ruangHeningTheme');
  if (saved === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    elThemeToggle.textContent = '☀️';
  } else {
    document.documentElement.setAttribute('data-theme', '');
    elThemeToggle.textContent = '🌙';
  }
}

/** Setup event listener untuk tombol toggle tema */
function setupThemeToggle() {
  elThemeToggle.addEventListener('click', () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (isDark) {
      document.documentElement.setAttribute('data-theme', '');
      elThemeToggle.textContent = '🌙';
      localStorage.setItem('ruangHeningTheme', 'light');
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
      elThemeToggle.textContent = '☀️';
      localStorage.setItem('ruangHeningTheme', 'dark');
    }
  });
}

/* ============================================================
   AUDIO — LOAD & PROTECT
   ============================================================ */

/**
 * Memuat audio melalui fetch() → blob → ObjectURL.
 * File audio TIDAK pernah langsung disematkan ke src HTML.
 */
async function loadAudio() {
  // Reset semua state UI ke kondisi awal sebelum load
  showLoading(true);
  showError(false);
  showControls(false);

  try {
    const blob = await fetchAudioAsBlob(AUDIO_PATH);
    audioBlobUrl = URL.createObjectURL(blob);
    audioEl = createProtectedAudio(audioBlobUrl);
  } catch (err) {
    console.warn('[Kontemplasi] Audio gagal dimuat:', err.message || err);
    showLoading(false);
    showError(true);
  }
}

/**
 * Mengambil file audio dari server sebagai Blob.
 * Tidak pernah mengekspos URL asli ke DOM.
 * @param {string} path - path relatif ke file audio
 * @returns {Promise<Blob>}
 */
async function fetchAudioAsBlob(path) {
  // ── Strategi: HTTP Range Request (chunked download) ──────────────────
  // Single fetch() untuk file besar (29MB+) bisa gagal dengan "Failed to fetch"
  // di beberapa environment (npx serve, GitHub Pages CDN, dll).
  // Solusi: unduh file dalam potongan 4MB menggunakan Range requests,
  // lalu gabungkan semua chunk menjadi satu Blob.

  // 1. Fetch pertama untuk mendapatkan total ukuran file dari content-length
  let totalSize = 0;
  try {
    const headRes = await fetch(path);
    if (headRes.ok) {
      const cl = headRes.headers.get('content-length');
      totalSize = cl ? parseInt(cl, 10) : 0;
      // Jika ukuran kecil atau server tidak support Range, gunakan blob langsung
      if (!isNaN(totalSize) && totalSize > 0 && totalSize < 4 * 1024 * 1024) {
        const blob = await headRes.blob();
        if (blob && blob.size > 0) return blob;
      }
    }
  } catch (_) { /* lanjut ke chunked */ }

  // 2. Jika content-length tidak tersedia, coba single fetch biasa sebagai fallback
  if (!totalSize || isNaN(totalSize)) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    const blob = await res.blob();
    if (!blob || blob.size === 0) throw new Error('Blob kosong atau tidak valid');
    return blob;
  }

  // 3. Chunked download: 4MB per permintaan
  const CHUNK_SIZE = 4 * 1024 * 1024; // 4MB
  const chunks = [];

  for (let offset = 0; offset < totalSize; offset += CHUNK_SIZE) {
    const end = Math.min(offset + CHUNK_SIZE - 1, totalSize - 1);
    const res = await fetch(path, {
      headers: { 'Range': `bytes=${offset}-${end}` }
    });

    // Status 206 = Partial Content (range request berhasil), 200 = full response
    if (!res.ok && res.status !== 206) {
      throw new Error(`Chunk ${offset}–${end} gagal: HTTP ${res.status}`);
    }

    const chunk = await res.blob();
    chunks.push(chunk);
  }

  // 4. Gabungkan semua chunk menjadi satu Blob audio
  const finalBlob = new Blob(chunks, { type: 'audio/mpeg' });
  if (!finalBlob || finalBlob.size === 0) {
    throw new Error('Blob gabungan kosong atau tidak valid');
  }

  return finalBlob;
}


/**
 * Membuat elemen Audio dari ObjectURL.
 * Tidak menambahkan controls browser, tidak menampilkan di DOM.
 * @param {string} blobUrl - URL.createObjectURL() result
 * @returns {HTMLAudioElement}
 */
function createProtectedAudio(blobUrl) {
  const audio = new Audio();
  audio.preload  = 'auto';
  audio.controls = false; // tidak ada browser controls
  // TIDAK disematkan ke DOM — hanya di memori JS

  audio.addEventListener('loadedmetadata', onAudioMetadataLoaded);
  audio.addEventListener('timeupdate',     onAudioTimeUpdate);
  audio.addEventListener('ended',          onAudioEnded);
  audio.addEventListener('error',          onAudioError);
  audio.addEventListener('waiting',        () => setStatus('Memuat...'));
  audio.addEventListener('playing',        () => {
    // Sync isPlaying dari native audio event (lebih reliable dari flag manual)
    isPlaying = true;
    updatePlayPauseUI(true);
    setStatus('Sedang diputar');
  });
  audio.addEventListener('pause', () => {
    if (!audio.ended) {
      // Sync isPlaying saat browser auto-pause (tab background, dsb)
      isPlaying = false;
      updatePlayPauseUI(false);
      setStatus('Dijeda');
    }
  });

  audio.src = blobUrl;
  audio.load();

  return audio;
}

/**
 * Handler: metadata audio selesai dimuat.
 * Tampilkan controls dan total durasi.
 */
function onAudioMetadataLoaded() {
  showLoading(false);
  showError(false);
  showControls(true);

  elTimeTotal.textContent = formatTime(audioEl.duration);
  elProgressTrack.setAttribute('aria-valuemax', '100');
  setStatus('Siap dimulai');
}

/**
 * Handler: posisi waktu audio berubah (timeupdate).
 * Update semua UI yang sinkron dengan audio.
 */
function onAudioTimeUpdate() {
  if (!audioEl || isSeeking) return;
  updateProgress();
  updateReflection();
}

/**
 * Handler: audio selesai diputar.
 */
function onAudioEnded() {
  isPlaying = false;
  updatePlayPauseUI(false);
  setStatus('Sesi selesai');
  finishSession();
}

/**
 * Handler: terjadi error saat memuat atau memutar audio.
 */
function onAudioError(e) {
  console.warn('[Kontemplasi] Audio error:', e);
  showLoading(false);
  showControls(false);
  showError(true);
}

/* ============================================================
   PLAYBACK CONTROLS
   ============================================================ */

/**
 * Toggle antara play dan pause.
 * Dipanggil oleh tombol Play/Pause.
 */
function togglePlayPause() {
  if (!audioEl) return;

  if (isPlaying) {
    pauseAudio();
  } else {
    playAudio();
  }
}

/**
 * Memulai pemutaran audio.
 */
function playAudio() {
  if (!audioEl) return;
  audioEl.play().then(() => {
    isPlaying = true;
    updatePlayPauseUI(true);
    setStatus('Sedang diputar');
  }).catch((err) => {
    console.warn('[Kontemplasi] Gagal memutar audio:', err);
    setStatus('Gagal diputar');
  });
}

/**
 * Menjeda pemutaran audio.
 */
function pauseAudio() {
  if (!audioEl) return;
  audioEl.pause();
  isPlaying = false;
  updatePlayPauseUI(false);
  setStatus('Dijeda');
}

/**
 * Seek relatif dari posisi saat ini.
 * @param {number} seconds - jumlah detik (positif = maju, negatif = mundur)
 */
function seekRelative(seconds) {
  if (!audioEl) return;
  const newTime = Math.max(0, Math.min(audioEl.duration, audioEl.currentTime + seconds));
  audioEl.currentTime = newTime;
}

/* ============================================================
   PROGRESS UPDATE
   ============================================================ */

/**
 * Update semua elemen progress UI sesuai posisi audio saat ini.
 * Dipanggil setiap timeupdate event.
 */
function updateProgress() {
  const current  = audioEl.currentTime;
  const duration = audioEl.duration || 1;
  const pct      = (current / duration) * 100;

  // Player progress bar
  elProgressFill.style.width  = `${pct}%`;
  elProgressThumb.style.left  = `${pct}%`;

  // Session progress bar
  elSessionFill.style.width   = `${pct}%`;
  elSessionPct.textContent    = `${Math.round(pct)}%`;

  // ARIA
  elProgressTrack.setAttribute('aria-valuenow', Math.round(pct).toString());

  // Time display
  elTimeCurrent.textContent = formatTime(current);
}

/**
 * Update teks refleksi live sesuai progress audio.
 * Teks berubah dengan animasi fade jika berbeda dari sebelumnya.
 */
function updateReflection() {
  if (!audioEl) return;
  const duration = audioEl.duration || 1;
  const pct = (audioEl.currentTime / duration) * 100;

  // Cari teks yang sesuai (ambil threshold tertinggi yang terpenuhi)
  let text = REFLECTIONS[0].text;
  for (const r of REFLECTIONS) {
    if (pct >= r.threshold) {
      text = r.text;
    }
  }

  if (text !== currentReflection) {
    currentReflection = text;
    fadeReflectionText(text);
  }
}

/**
 * Ganti teks refleksi dengan animasi fade.
 * @param {string} newText - teks baru
 */
function fadeReflectionText(newText) {
  elReflText.classList.add('reflection-fade-out');

  setTimeout(() => {
    elReflText.textContent = newText;
    elReflText.classList.remove('reflection-fade-out');
    elReflText.classList.add('reflection-fade-in');

    setTimeout(() => {
      elReflText.classList.remove('reflection-fade-in');
    }, 700);
  }, 350);
}

/* ============================================================
   SESSION COMPLETE
   ============================================================ */

/**
 * Dipanggil saat audio selesai diputar.
 * Munculkan card sesi selesai dengan animasi fade in.
 */
function finishSession() {
  elCompleteCard.classList.remove('hidden');

  // Trigger reflow agar animasi berjalan
  void elCompleteCard.offsetWidth;
  elCompleteCard.classList.add('session-complete-visible');

  // Scroll ke card selesai
  setTimeout(() => {
    elCompleteCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 300);
}

/* ============================================================
   PROGRESS BAR INTERACTION (SEEK)
   ============================================================ */

/** Setup interaksi klik dan drag pada progress bar player */
function setupProgressBarInteraction() {
  const track = elProgressTrack;

  function seekToPosition(e) {
    if (!audioEl || !audioEl.duration) return;
    const rect = track.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    audioEl.currentTime = pct * audioEl.duration;
    updateProgress();
  }

  track.addEventListener('mousedown', (e) => {
    isSeeking = true;
    seekToPosition(e);
  });

  document.addEventListener('mousemove', (e) => {
    if (isSeeking) seekToPosition(e);
  });

  document.addEventListener('mouseup', () => {
    isSeeking = false;
  });

  // Touch support
  track.addEventListener('touchstart', (e) => {
    isSeeking = true;
    seekToPosition(e);
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (isSeeking) seekToPosition(e);
  }, { passive: true });

  document.addEventListener('touchend', () => {
    isSeeking = false;
  });

  // Keyboard: panah kiri/kanan pada slider
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { seekRelative(5); e.preventDefault(); }
    if (e.key === 'ArrowLeft')  { seekRelative(-5); e.preventDefault(); }
  });
}

/* ============================================================
   KEYBOARD SHORTCUTS
   ============================================================ */

/** Setup shortcut keyboard global */
function setupKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    // Space = play/pause (kecuali jika fokus di input)
    if (
      e.code === 'Space' &&
      !['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT'].includes(document.activeElement.tagName)
    ) {
      e.preventDefault();
      togglePlayPause();
    }
  });
}

/* ============================================================
   RETRY
   ============================================================ */

/**
 * Coba muat ulang audio setelah gagal.
 * Dipanggil oleh tombol "Coba Lagi".
 */
function retryLoad() {
  cleanupAudio();
  loadAudio();
}

/* ============================================================
   UI HELPERS
   ============================================================ */

/** Tampilkan atau sembunyikan state loading */
function showLoading(show) {
  elLoading.classList.toggle('hidden', !show);
}

/** Tampilkan atau sembunyikan state error */
function showError(show) {
  elError.classList.toggle('hidden', !show);
}

/** Tampilkan atau sembunyikan player controls */
function showControls(show) {
  elControls.classList.toggle('hidden', !show);
}

/**
 * Update UI tombol play/pause beserta status ARIA.
 * @param {boolean} playing
 */
function updatePlayPauseUI(playing) {
  elBtnPlayPause.setAttribute('aria-pressed', playing.toString());
  elBtnPlayPause.setAttribute('aria-label', playing ? 'Jeda audio' : 'Putar audio');

  if (playing) {
    elIconPlay.classList.add('hidden');
    elIconPause.classList.remove('hidden');
  } else {
    elIconPlay.classList.remove('hidden');
    elIconPause.classList.add('hidden');
  }

  // Toggle animasi soundwave
  const soundwave = document.querySelector('.soundwave-svg');
  if (soundwave) {
    soundwave.classList.toggle('playing', playing);
  }

  // Toggle animasi player cover
  const cover = document.querySelector('.player-cover-visual');
  if (cover) {
    cover.classList.toggle('audio-active', playing);
  }
}

/**
 * Set teks status player.
 * @param {string} text
 */
function setStatus(text) {
  elPlayerStatus.textContent = text;
}

/* ============================================================
   CLEANUP
   ============================================================ */

/**
 * Bersihkan audio dari memori browser.
 * Revoke ObjectURL agar tidak ada reference ke blob audio.
 */
function cleanupAudio() {
  if (audioEl) {
    audioEl.pause();
    audioEl.src = '';
    audioEl.removeEventListener('loadedmetadata', onAudioMetadataLoaded);
    audioEl.removeEventListener('timeupdate',     onAudioTimeUpdate);
    audioEl.removeEventListener('ended',          onAudioEnded);
    audioEl.removeEventListener('error',          onAudioError);
    audioEl = null;
  }

  if (audioBlobUrl) {
    URL.revokeObjectURL(audioBlobUrl);
    audioBlobUrl = null;
  }

  isPlaying = false;
}

/** Revoke blob saat user menutup / meninggalkan halaman */
window.addEventListener('beforeunload', cleanupAudio);
window.addEventListener('pagehide',     cleanupAudio);

/* ============================================================
   ACTIONS — TOMBOL
   ============================================================ */

/* ============================================================
   ACCESS GATE
   ============================================================ */

const ACCESS_KEY  = 'ruangHeningAccess';
const ACCESS_CODE = 'RUANGHENING24';

/**
 * Cek apakah user sudah pernah memasukkan kode akses yang benar.
 * Jika sudah, langsung tampilkan konten. Jika belum, tampilkan gate.
 */
function checkAccess() {
  const unlocked = localStorage.getItem(ACCESS_KEY);
  if (unlocked === 'true') {
    unlockPage(false); // langsung buka, tanpa animasi gate
  }
  // Jika belum, gate tetap tampil (default)
}

/**
 * Validasi kode yang dimasukkan user.
 * Dipanggil oleh tombol submit dan Enter key.
 */
function submitAccessCode() {
  const input    = document.getElementById('access-code-input');
  const elError  = document.getElementById('gate-error');
  const code     = input.value.trim().toUpperCase();

  if (code === ACCESS_CODE) {
    // Benar — simpan ke localStorage dan buka halaman
    localStorage.setItem(ACCESS_KEY, 'true');
    elError.classList.add('hidden');
    unlockPage(true);
  } else {
    // Salah — tampilkan pesan error + shake input
    elError.classList.remove('hidden');
    input.classList.add('gate-input-shake');
    input.value = '';
    input.focus();
    setTimeout(() => input.classList.remove('gate-input-shake'), 500);
  }
}

/**
 * Tampilkan / sembunyikan konten halaman setelah kode benar.
 * @param {boolean} animated - apakah dengan animasi fade-out gate
 */
function unlockPage(animated) {
  const gate = document.getElementById('access-gate');
  document.body.classList.remove('page-locked');

  if (animated) {
    gate.classList.add('gate-exit');
    setTimeout(() => {
      gate.style.display = 'none';
      loadAudio(); // mulai load audio setelah gate hilang
    }, 500);
  } else {
    gate.style.display = 'none';
    loadAudio();
  }
}

/**
 * Toggle visibilitas input kode (show / hide password).
 */
function toggleCodeVisibility() {
  const input     = document.getElementById('access-code-input');
  const iconEye   = document.getElementById('icon-eye');
  const iconOff   = document.getElementById('icon-eye-off');
  const isHidden  = input.type === 'password';

  input.type      = isHidden ? 'text' : 'password';
  iconEye.classList.toggle('hidden',  isHidden);
  iconOff.classList.toggle('hidden', !isHidden);
}

/**
 * Setup Enter key pada input kode akses.
 */
function setupGateEnterKey() {
  const input = document.getElementById('access-code-input');
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitAccessCode();
  });
}

/* ============================================================
   FORMAT HELPERS
   ============================================================ */

/**
 * Format detik menjadi string MM:SS.
 * @param {number} seconds
 * @returns {string}
 */
function formatTime(seconds) {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
