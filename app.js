(() => {
  'use strict';
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmt = (sec) => { if (!isFinite(sec) || sec < 0) sec = 0; const m = Math.floor(sec / 60), s = Math.floor(sec % 60); return m + ':' + pad2(s); };

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasGsap = typeof window.gsap !== 'undefined' && typeof window.ScrollTrigger !== 'undefined';
  const hasLenis = typeof window.Lenis !== 'undefined';
  const motionOK = hasGsap && !reduced;
  const bh = window.__bh = { bass: 0 };
  let lenis = null;

  /* ── little music engine: piano + guitar strings (Web Audio, no files) ── */
  let musicCtx = null;
  function music() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!musicCtx) musicCtx = new AC();
    if (musicCtx.state === 'suspended') musicCtx.resume().catch(() => {});
    return musicCtx;
  }
  function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function playPianoNote(midi, vel) {
    const ctx = music(); if (!ctx) return;
    vel = vel || 0.3;
    const t = ctx.currentTime, f = midiHz(midi);
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(vel, t + 0.012);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(5200, f * 7), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(320, f * 1.7), t + 0.9);
    const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.004; const g2 = ctx.createGain(); g2.gain.value = 0.26;
    const o3 = ctx.createOscillator(); o3.type = 'sine'; o3.frequency.value = f * 0.5; const g3 = ctx.createGain(); g3.gain.value = 0.15;
    o1.connect(lp); o2.connect(g2); g2.connect(lp); o3.connect(g3); g3.connect(lp);
    lp.connect(out); out.connect(ctx.destination);
    const end = t + 1.6;
    [o1, o2, o3].forEach((o) => { o.start(t); o.stop(end); });
  }
  function playStringNote(midi, vel) {
    const ctx = music(); if (!ctx) return;
    vel = vel || 0.28;
    const t = ctx.currentTime, f = midiHz(midi);
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(vel, t + 0.008);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5000, t);
    lp.frequency.exponentialRampToValueAtTime(650, t + 0.95);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f * 1.004;
    const g = ctx.createGain(); g.gain.value = 0.5;
    o1.connect(g); o2.connect(g); g.connect(lp); lp.connect(out); out.connect(ctx.destination);
    [o1, o2].forEach((o) => { o.start(t); o.stop(t + 1.5); });
  }
  const NOTE_GLYPHS = ['♪', '♫', '♩', '♬'];
  function floatNote(x, y, color) {
    const el = document.createElement('span');
    el.className = 'float-note';
    el.textContent = NOTE_GLYPHS[Math.floor(Math.random() * NOTE_GLYPHS.length)];
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.setProperty('--dx', (Math.random() * 44 - 22).toFixed(0) + 'px');
    el.style.setProperty('--rot', (Math.random() * 36 - 18).toFixed(0) + 'deg');
    if (color) el.style.color = color;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1250);
  }

  /* ── viewport unit (iOS toolbar safe) ── */
  function setViewportVar() {
    document.documentElement.style.setProperty('--vh', window.innerHeight + 'px');
  }

  /* ── toast ── */
  const toastEl = $('#toast');
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-show');
    clearTimeout(toastEl.__t);
    toastEl.__t = setTimeout(() => toastEl.classList.remove('is-show'), 2400);
  }

  /* ── audio + dock (never autoplays) ── */
  const audio = $('#audio'), dock = $('#dock'), dockTitle = $('#dockTitle'), dockSub = $('#dockSub'),
        dockToggle = $('#dockToggle'), dockIcon = $('#dockIcon'), dockFill = $('#dockFill'), dockTime = $('#dockTime');
  let isPlaying = false, dockShown = false;
  let actx = null, analyser = null, freqData = null;

  function initAudioGraph() {
    if (actx || !audio) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      actx = new AC();
      const src = actx.createMediaElementSource(audio);
      analyser = actx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;
      freqData = new Uint8Array(analyser.frequencyBinCount);
      src.connect(analyser);
      analyser.connect(actx.destination);
    } catch (e) { actx = null; analyser = null; }
  }
  function showDock() { if (!dockShown && dock) { dock.classList.add('is-visible'); dockShown = true; const f = $('#fab'); if (f) f.classList.add('has-dock'); } }
  function paintPlayUI() {
    if (dock) dock.classList.toggle('is-playing', isPlaying);
    if (dockIcon) dockIcon.textContent = isPlaying ? '❚❚' : '▶';
    $$('[data-play-audio]').forEach((b) => {
      b.classList.toggle('is-playing', isPlaying);
      const lbl = b.getAttribute(isPlaying ? 'data-label-pause' : 'data-label-play');
      if (lbl) b.textContent = lbl;
    });
  }
  function playAudio(title, meta) {
    if (!audio) return;
    initAudioGraph();
    if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
    if (title) dockTitle.textContent = title;
    if (meta) dockSub.textContent = meta;
    showDock();
    const p = audio.play();
    if (p && p.catch) p.catch(() => toast('Tap play once more to enable sound'));
  }
  function toggleAudio(title, meta) {
    if (!audio) return;
    if (isPlaying) audio.pause();
    else playAudio(title || 'Virgen María', meta || 'Preview · from the archive');
  }
  if (audio) {
    audio.addEventListener('play', () => { isPlaying = true; paintPlayUI(); });
    audio.addEventListener('pause', () => { isPlaying = false; paintPlayUI(); });
    audio.addEventListener('ended', () => { isPlaying = false; paintPlayUI(); });
    audio.addEventListener('timeupdate', () => {
      const d = isFinite(audio.duration) ? audio.duration : 0;
      if (dockFill) dockFill.style.width = (d > 0 ? (audio.currentTime / d) * 100 : 0) + '%';
      if (dockTime) dockTime.textContent = fmt(audio.currentTime) + ' / ' + fmt(d);
    });
    audio.addEventListener('loadedmetadata', () => { if (dockTime) dockTime.textContent = '0:00 / ' + fmt(audio.duration); });
  }
  if (dockToggle) dockToggle.addEventListener('click', () => toggleAudio());
  $$('[data-play-audio]').forEach((b) => {
    b.addEventListener('click', () => toggleAudio('Virgen María', 'Preview · from the archive'));
  });
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat) return;
    if (!leaderDone) return;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A' || tag === 'SELECT') return;
    if (t && t.closest && t.closest('#reel')) return;
    e.preventDefault();
    toggleAudio();
  });

  /* ── cookie consent + settings ── */
  const COOKIE_KEY = 'gs_consent_v1';
  const cookieEl = $('#cookie'), cookieSettings = $('#cookieSettings'), cookieOpen = $('#cookieOpen'),
        ckAnalytics = $('#ckAnalytics'), cookieSave = $('#cookieSave'),
        cookieAccept = $('#cookieAccept'), cookieReject = $('#cookieReject'), cookieMore = $('#cookieMore'),
        cookieSettingsClose = $('#cookieSettingsClose');
  let lastCookieFocus = null;
  function readConsent() {
    try {
      const raw = localStorage.getItem(COOKIE_KEY);
      const c = raw ? JSON.parse(raw) : null;
      return c && typeof c === 'object' ? c : null;
    } catch (e) { return null; }
  }
  function applyConsent(c) {
    window.gsConsent = c;
    document.documentElement.dataset.analytics = c && c.analytics ? 'on' : 'off';
    try { window.dispatchEvent(new CustomEvent('gs:consent', { detail: c })); } catch (e) {}
    // Analytics hook: load any measurement script here, and only here, when c.analytics === true.
  }
  function hideCookie() {
    if (!cookieEl) return;
    cookieEl.classList.remove('is-open');
    cookieEl.setAttribute('aria-hidden', 'true');
    cookieEl.inert = true;
    document.body.classList.remove('cookie-open');
  }
  function saveConsent(analytics) {
    const c = { essential: true, analytics: !!analytics, v: 1, ts: Date.now() };
    try { localStorage.setItem(COOKIE_KEY, JSON.stringify(c)); } catch (e) {}
    applyConsent(c);
    hideCookie();
  }
  function maybeShowCookie() {
    if (!cookieEl || readConsent() || cookieEl.classList.contains('is-open')) return;
    cookieEl.inert = false;
    cookieEl.setAttribute('aria-hidden', 'false');
    cookieEl.classList.add('is-open');
    document.body.classList.add('cookie-open');
  }
  function paintSwitch() {
    if (!ckAnalytics) return;
    const on = ckAnalytics.getAttribute('aria-checked') === 'true';
    const em = ckAnalytics.querySelector('em');
    if (em) em.textContent = on ? 'On' : 'Off';
  }
  function openCookieSettings() {
    if (!cookieSettings) return;
    lastCookieFocus = document.activeElement;
    const c = readConsent();
    const on = !!(c && c.analytics);
    if (ckAnalytics) ckAnalytics.setAttribute('aria-checked', String(on));
    paintSwitch();
    cookieSettings.inert = false;
    cookieSettings.classList.add('is-open');
    cookieSettings.setAttribute('aria-hidden', 'false');
    if (lenis) lenis.stop();
    document.body.style.overflow = 'hidden';
    setTimeout(() => {
      if (cookieSettings && cookieSettings.classList.contains('is-open') && cookieSettingsClose) cookieSettingsClose.focus();
    }, 60);
  }
  function closeCookieSettings(restore) {
    if (!cookieSettings || !cookieSettings.classList.contains('is-open')) return;
    cookieSettings.classList.remove('is-open');
    cookieSettings.setAttribute('aria-hidden', 'true');
    cookieSettings.inert = true;
    document.body.style.overflow = '';
    if (lenis && leaderDone) lenis.start();
    if (restore !== false && lastCookieFocus && lastCookieFocus.focus && document.contains(lastCookieFocus)) lastCookieFocus.focus();
    lastCookieFocus = null;
  }
  const storedConsent = readConsent();
  if (storedConsent) applyConsent(storedConsent);
  if (cookieAccept) cookieAccept.addEventListener('click', () => saveConsent(true));
  if (cookieReject) cookieReject.addEventListener('click', () => saveConsent(false));
  if (cookieMore) cookieMore.addEventListener('click', openCookieSettings);
  if (cookieOpen) cookieOpen.addEventListener('click', openCookieSettings);
  if (ckAnalytics) ckAnalytics.addEventListener('click', () => {
    ckAnalytics.setAttribute('aria-checked', String(ckAnalytics.getAttribute('aria-checked') !== 'true'));
    paintSwitch();
  });
  if (cookieSave) cookieSave.addEventListener('click', () => {
    const fromBanner = !!(lastCookieFocus && cookieEl && cookieEl.contains(lastCookieFocus));
    saveConsent(ckAnalytics && ckAnalytics.getAttribute('aria-checked') === 'true');
    closeCookieSettings(!fromBanner);
    if (fromBanner && cookieOpen) cookieOpen.focus({ preventScroll: true });
  });
  if (cookieSettingsClose) cookieSettingsClose.addEventListener('click', () => closeCookieSettings());
  if (cookieSettings) cookieSettings.addEventListener('click', (e) => { if (e.target === cookieSettings) closeCookieSettings(); });
  if (cookieSettings) cookieSettings.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = $$('button, [href], input', cookieSettings).filter((el) => !el.disabled && el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* ── modal (focus-safe) ── */
  const modal = $('#modal'), modalBody = $('#modalBody'), modalCap = $('#modalCap'), modalX = $('#modalX');
  let lastFocus = null;
  if (modal) modal.inert = true;
  function openModal() {
    if (!modal) return;
    modal.inert = false;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (lenis) lenis.stop();
    if (modalX) modalX.focus();
  }
  function openVideo(id, title) {
    if (!modal || !id) return;
    lastFocus = document.activeElement;
    modalBody.textContent = '';
    const iframe = document.createElement('iframe');
    iframe.setAttribute('src', 'https://www.youtube.com/embed/' + id + '?autoplay=1&rel=0&modestbranding=1');
    iframe.setAttribute('title', title || 'Video');
    iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share');
    iframe.setAttribute('allowfullscreen', '');
    modalBody.appendChild(iframe);
    if (modalCap) modalCap.textContent = title || '';
    openModal();
  }
  function openPhoto(src, cap) {
    if (!modal || !src) return;
    lastFocus = document.activeElement;
    modalBody.textContent = '';
    const img = document.createElement('img');
    img.setAttribute('src', src);
    img.setAttribute('alt', cap || '');
    modalBody.appendChild(img);
    if (modalCap) modalCap.textContent = cap || '';
    openModal();
  }
  function closeModal() {
    if (!modal || !modal.classList.contains('is-open')) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    modal.inert = true;
    setTimeout(() => { if (!modal.classList.contains('is-open')) modalBody.textContent = ''; }, 300);
    document.body.style.overflow = '';
    if (lenis) lenis.start();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    lastFocus = null;
  }
  if (modalX) modalX.addEventListener('click', closeModal);
  if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  if (modal) modal.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = $$('button, iframe, [href]', modal).filter((el) => !el.disabled);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  $$('[data-open-video]').forEach((b) => {
    b.addEventListener('click', () => openVideo(b.getAttribute('data-open-video'), b.getAttribute('data-title')));
  });

  /* ── videos: deferred until the leader is gone, then played only in view ── */
  let videosPrimed = false;
  function primeVideos() {
    if (videosPrimed) return;
    videosPrimed = true;
    $$('video[data-src]').forEach((v) => {
      v.muted = true;
      v.defaultMuted = true;
      v.setAttribute('muted', '');
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('src', v.getAttribute('data-src'));
      try { v.load(); } catch (e) {}
    });
  }

  /* ── FILM: scroll = playhead (lerped) ── */
  const FRAME_COUNT = 76;
  const FILM_SECONDS = 10.87;
  const SOURCE_FPS = 7;
  const frames = new Array(FRAME_COUNT).fill(null);
  let framesLoaded = 0, framesSettled = 0;
  const film = $('.film'), canvas = $('#filmCanvas'), ctx = canvas ? canvas.getContext('2d') : null;
  const leader = $('#leader'), leaderLoad = $('#leaderLoad'), piano = $('#piano'), pianoKeys = $('#pianoKeys'), pianoLabel = $('#pianoLabel');
  const WHITE_KEYS = 21;
  const WHITE_MIDI = [48, 50, 52, 53, 55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83];
  const BLACK_MIDI = [[0, 49], [1, 51], [3, 54], [4, 56], [5, 58], [7, 61], [8, 63], [10, 66], [11, 68], [12, 70], [14, 73], [15, 75], [17, 78], [18, 80], [19, 82]];
  const whiteKeys = [], blackKeys = [];
  function paintKeys(shown, loaded) {
    const lit = Math.floor(clamp(shown, 0, 1) * WHITE_KEYS + 0.0001);
    whiteKeys.forEach((k, i) => k.classList.toggle('is-lit', i < lit));
    blackKeys.forEach((b) => b.el.classList.toggle('is-lit', b.pos < lit));
    if (pianoLabel && !leaderDone) pianoLabel.textContent = loaded ? 'One take' : 'Loading the take';
  }
  function pressKey(el, midi, ev) {
    el.classList.add('is-hit', 'is-pressed');
    playPianoNote(midi, 0.3);
    const r = el.getBoundingClientRect();
    floatNote(r.left + r.width / 2, r.top + r.height * 0.35, 'var(--accent-blue)');
    setTimeout(() => el.classList.remove('is-pressed'), 170);
    /* teclas libres: tocar no es obligatorio para entrar */
  }
  function buildPiano() {
    if (!pianoKeys || pianoKeys.children.length) return;
    WHITE_MIDI.forEach((midi, i) => {
      const k = document.createElement('span');
      k.className = 'pkey';
      k.dataset.midi = midi;
      k.style.setProperty('--i', i);
      k.addEventListener('pointerdown', (e) => { e.preventDefault(); pressKey(k, midi); });
      pianoKeys.appendChild(k);
      whiteKeys.push(k);
    });
    BLACK_MIDI.forEach(([pos, midi]) => {
      const k = document.createElement('span');
      k.className = 'pkey pkey--black';
      k.dataset.midi = midi;
      k.style.setProperty('--i', pos + 0.5);
      k.style.setProperty('--pos', pos);
      k.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); pressKey(k, midi); });
      pianoKeys.appendChild(k);
      blackKeys.push({ el: k, pos });
    });
  }
  buildPiano();
  const filmTitle = $('#filmTitle'), filmLine1 = $('.film__line:not(.film__line--2) > span'), filmLine2 = $('.film__line--2 > span');
  const filmIntro = $('#filmIntro'), filmMain = $('#filmMain'), filmEnd = $('#filmEnd');
  let leaderDone = false, lastFrame = -1, filmShown = 0, filmEndState = false, endTl = null;
  let leaderStart = performance.now(), leaderScheduled = false;

  if (ctx) ctx.imageSmoothingQuality = 'high';

  function pianoGliss() {
    if (!piano) return;
    piano.classList.add('is-ready');
    whiteKeys.forEach((k) => k.classList.add('is-lit'));
    blackKeys.forEach((b) => b.el.classList.add('is-lit'));
    const all = whiteKeys.map((el, i) => ({ el, t: i })).concat(blackKeys.map((b) => ({ el: b.el, t: b.pos + 0.5 }))).sort((a, b) => a.t - b.t);
    all.forEach((k, idx) => {
      setTimeout(() => {
        k.el.classList.add('is-pressed');
        setTimeout(() => k.el.classList.remove('is-pressed'), 140);
      }, idx * 15);
    });
  }
  function loadFrames() {
    return new Promise((resolve) => {
      let settled = 0, resolved = false;
      const finish = () => { if (!resolved) { resolved = true; resolve(); } };
      for (let i = 0; i < FRAME_COUNT; i++) {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => { frames[i] = img; framesLoaded++; framesSettled++; if (i === 0) resizeCanvas(); settled++; if (settled >= FRAME_COUNT) finish(); };
        img.onerror = () => { framesSettled++; settled++; if (settled >= FRAME_COUNT) finish(); };
        img.src = 'assets/film/f' + String(i + 1).padStart(3, '0') + '.jpg';
      }
      setTimeout(() => { framesSettled = FRAME_COUNT; finish(); }, 7000);
    });
  }
  function resizeCanvas() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    drawFilm(lastFrame < 0 ? 0 : lastFrame);
  }
  function drawFilm(idx) {
    if (!ctx) return;
    const img = frames[clamp(idx, 0, FRAME_COUNT - 1)] || frames.find(Boolean);
    if (!img) return;
    const cw = canvas.width, ch = canvas.height;
    const iw = img.naturalWidth || 1024, ih = img.naturalHeight || 576;
    const s = Math.max(cw / iw, ch / ih) * 1.02;
    const dw = iw * s, dh = ih * s;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
  }
  function setupEndInitial() {
    if (!motionOK) return;
    gsap.set('.film__end-t .line > span', { yPercent: 110 });
    gsap.set('.film__end-k, .film__end .btn', { opacity: 0 });
  }
  function toggleEnd(on) {
    if (on === filmEndState) return;
    filmEndState = on;
    film.classList.toggle('is-end', on);
    if (filmEnd) { filmEnd.setAttribute('aria-hidden', String(!on)); filmEnd.inert = !on; }
    if (filmMain) filmMain.inert = on;
    if (!motionOK) return;
    if (on) {
      if (endTl) endTl.kill();
      endTl = gsap.timeline();
      endTl.to('.film__end-k', { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' }, 0.1)
        .to('.film__end-t .line > span', { yPercent: 0, duration: 0.75, stagger: 0.09, ease: 'power3.out' }, 0.16)
        .to('.film__end .btn', { opacity: 1, duration: 0.5, ease: 'power2.out' }, 0.5);
    } else {
      if (endTl) endTl.kill();
      gsap.set('.film__end-t .line > span', { yPercent: 110 });
      gsap.set('.film__end-k, .film__end .btn', { opacity: 0 });
    }
  }
  function updateFilm() {
    if (!film) return;
    const vh = window.innerHeight;
    const rect = film.getBoundingClientRect();
    const total = Math.max(1, film.offsetHeight - vh);
    const target = clamp(-rect.top / total, 0, 1);
    if (reduced) filmShown = target;
    else {
      filmShown += (target - filmShown) * 0.14;
      if (Math.abs(target - filmShown) < 0.0006) filmShown = target;
    }
    const p = filmShown;
    const idx = Math.round(p * (FRAME_COUNT - 1));
    if (idx !== lastFrame) {
      lastFrame = idx;
      drawFilm(idx);
    }
    toggleEnd(target > 0.86);
    film.classList.toggle('is-scrolled', target > 0.025);
    if (!reduced) {
      const drift = clamp(p / 0.8, 0, 1);
      if (filmTitle) filmTitle.style.transform = 'translate3d(0,' + (-drift * 7) + 'vh,0) scale(' + (1 + drift * 0.035) + ')';
      if (filmLine1) filmLine1.style.transform = 'translate3d(' + (-drift * 9) + 'vw,0,0)';
      if (filmLine2) filmLine2.style.transform = 'translate3d(' + (drift * 9) + 'vw,0,0)';
    }
    if (filmIntro) {
      filmIntro.style.opacity = String(clamp(1 - target / 0.3, 0, 1));
      filmIntro.style.pointerEvents = filmMain && filmMain.inert ? 'none' : '';
    }
  }
  function finishLeader() {
    if (leaderDone) return;
    leaderDone = true;
    if (leader) { leader.setAttribute('aria-hidden', 'true'); leader.inert = true; }
    primeVideos();
    if (lenis) lenis.start();
    pianoGliss();
    if (pianoLabel) pianoLabel.textContent = 'One take';
    const bgEls = [$('main'), $('#nav'), $('.skip'), $('#fab'), $('.foot')];
    setTimeout(() => {
      if (leader) leader.classList.add('is-done');
      document.body.classList.remove('is-locked');
      bgEls.forEach((el) => { if (el) el.inert = false; });
      maybeShowCookie();
      if (lenis) lenis.start();
      setTimeout(() => { if (leader) leader.style.display = 'none'; if (motionOK) ScrollTrigger.refresh(); }, 950);
    }, reduced ? 0 : 640);
  }
  if (leader) {
    /* entrada automática: sin botones ni teclas obligatorias */
    if (reduced) {
      leaderDone = true;
      leader.style.display = 'none';
      leader.inert = true;
      document.body.classList.remove('is-locked');
      maybeShowCookie();
      primeVideos();
      loadFrames().then(() => { lastFrame = 24; resizeCanvas(); });
    } else {
      [$('main'), $('#nav'), $('.skip'), $('#fab'), $('.foot')].forEach((el) => { if (el) el.inert = true; });
      setTimeout(() => { if (!leaderDone) finishLeader(); }, 8000);
      loadFrames().then(() => { lastFrame = -1; if (leaderDone) drawFilm(Math.round(filmShown * (FRAME_COUNT - 1))); });
    }
  } else {
    document.body.classList.remove('is-locked');
    maybeShowCookie();
    primeVideos();
    loadFrames().then(() => { lastFrame = -1; updateFilm(); });
  }

  /* ── PULSE: floating words on 8 lanes (readable, never collide) ── */
  const pulse = $('#pulse'), pulseBg = $('#pulseBg');
  const LANES = 8;
  let laneH = 0, laneMaxW = new Array(LANES).fill(0);
  const words = $$('#words .word').map((el) => ({
    el, speed: parseFloat(el.dataset.speed) || 1, lane: parseInt(el.dataset.lane, 10) || 0,
    size: parseFloat(el.dataset.size) || 8, x: parseFloat(el.dataset.x) || 0, rot: parseFloat(el.dataset.rot) || 0,
    depth: Math.min(1.6, Math.abs(parseFloat(el.dataset.speed) || 1)), w: 0, h: 0,
    isChip: el.classList.contains('word--chip')
  }));
  function sizeWords() {
    const W = window.innerWidth, H = window.innerHeight;
    laneH = Math.max(40, (H - 132) / LANES);
    laneMaxW = new Array(LANES).fill(0);
    words.forEach((w) => {
      const fs = Math.min(w.size * W / 100, laneH * (w.isChip ? 0.54 : 0.9));
      w.el.style.fontSize = fs.toFixed(1) + 'px';
      w.w = w.el.offsetWidth;
      w.h = w.el.offsetHeight;
      if (w.w > laneMaxW[w.lane]) laneMaxW[w.lane] = w.w;
    });
    if (reduced) placeWordsStatic();
  }
  function placeWordsStatic() {
    const W = window.innerWidth;
    words.forEach((w) => {
      const ty = w.lane * laneH + (laneH - w.h) / 2;
      const tx = (w.x / 100) * Math.max(1, W - w.w);
      w.el.style.opacity = '1';
      w.el.style.transform = 'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0) rotate(' + w.rot + 'deg)';
    });
  }
  const pointer = { x: 0, y: 0 };
  window.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX / window.innerWidth - 0.5;
    pointer.y = e.clientY / window.innerHeight - 0.5;
  }, { passive: true });

  /* ── guitar-pick cursor on fine pointers ── */
  const pick = $('#pick');
  const pickState = { on: false, x: 0, y: 0, cx: -100, cy: -100, rot: -64, down: false, hot: false };
  if (pick && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    pickState.on = true;
    document.body.classList.add('has-pick');
    window.addEventListener('pointermove', (e) => {
      pickState.x = e.clientX; pickState.y = e.clientY;
      if (pickState.cx < -50) { pickState.cx = e.clientX; pickState.cy = e.clientY; }
      pick.classList.add('is-on');
    }, { passive: true });
    window.addEventListener('pointerdown', () => { pickState.down = true; });
    window.addEventListener('pointerup', () => { pickState.down = false; });
    document.addEventListener('pointerover', (e) => {
      const hot = e.target && e.target.closest ? e.target.closest('a, button, .pkey, .mkey, .cell, .neck__board, input, textarea') : null;
      pickState.hot = !!hot;
      pick.classList.toggle('is-hot', pickState.hot);
    });
    window.addEventListener('mouseout', (e) => { if (!e.relatedTarget) pick.classList.remove('is-on'); });
  }

  /* ── TAKES: pinned horizontal reel with snap + per-panel depth ── */
  const takes = $('#takes'), takesTrack = $('#takesTrack'), takeIdxEl = $('#takeIdx'), takesBar = $('#takesBar');
  const takesHead = $('.takes__head');
  const takePanels = $$('.take', takesTrack);
  function paintTakes(p) {
    const i = clamp(Math.round(p * (takePanels.length - 1)), 0, takePanels.length - 1);
    if (takeIdxEl) takeIdxEl.textContent = pad2(i + 1);
    if (takesBar) takesBar.style.transform = 'scaleX(' + p + ')';
  }
  function initTakes() {
    if (!takes || !takesTrack) return;
    const distance = () => Math.max(1, takesTrack.scrollWidth - window.innerWidth);
    if (motionOK) {
      const panTween = gsap.to(takesTrack, { x: () => -distance(), ease: 'none' });
      const snapPoints = () => {
        const base = takePanels[0].offsetLeft;
        return takePanels.map((p) => clamp((p.offsetLeft - base) / distance(), 0, 1));
      };
      ScrollTrigger.create({
        trigger: takes, start: 'top top', end: () => '+=' + distance(), pin: true, scrub: 1, anticipatePin: 1, invalidateOnRefresh: true,
        animation: panTween,
        snap: {
          snapTo: (value) => {
            const pts = snapPoints();
            let best = pts[0], bd = Infinity;
            pts.forEach((pt) => { const d = Math.abs(pt - value); if (d < bd) { bd = d; best = pt; } });
            return best;
          },
          duration: { min: 0.3, max: 0.6 }, delay: 0.08, ease: 'power2.inOut'
        },
        onUpdate: (self) => paintTakes(self.progress)
      });
      const parallax = $$('.take__media [data-parallax]', takesTrack);
      if (parallax.length) gsap.fromTo(parallax, { xPercent: 7 }, { xPercent: -7, ease: 'none', scrollTrigger: { trigger: takes, start: 'top top', end: () => '+=' + distance(), scrub: 1, invalidateOnRefresh: true } });
      takePanels.forEach((panel) => {
        const art = $('.take__media', panel), info = $('.take__info', panel);
        if (!art || !info) return;
        gsap.timeline({ scrollTrigger: { trigger: panel, containerAnimation: panTween, start: 'left 92%', end: 'left 8%', scrub: true } })
          .fromTo(art, { scale: 1.07 }, { scale: 1, ease: 'none' }, 0)
          .fromTo(info, { yPercent: 9 }, { yPercent: -3, ease: 'none' }, 0);
      });
    } else {
      takes.style.height = 'auto';
      takes.style.overflowX = 'auto';
      takes.style.overflowY = 'hidden';
      takesTrack.style.position = 'static';
      takesHead.style.position = 'static';
      takePanels.forEach((panel) => { panel.style.borderLeft = '0'; });
      paintTakes(0);
    }
  }

  /* ── STORY: year + active step + image crossfade ── */
  const story = $('#story'), storyYear = $('#storyYear'), storyLabel = $('#storyLabel');
  const steps = $$('#storySteps .step');
  const storyImgs = $$('#storyMedia img');
  let activeStep = 0, yearTimer = 0;
  function updateStory() {
    if (!story || !steps.length) return;
    const r = story.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return;
    const mid = window.innerHeight * 0.5;
    let best = 0, bestD = Infinity;
    steps.forEach((s, i) => {
      const sr = s.getBoundingClientRect();
      const d = Math.abs(sr.top + sr.height / 2 - mid);
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best !== activeStep) {
      steps[activeStep].classList.remove('is-active');
      steps[best].classList.add('is-active');
      activeStep = best;
      const year = steps[best].dataset.year || '';
      const label = steps[best].dataset.label || '';
      storyYear.classList.add('is-swap');
      storyLabel.classList.add('is-swap');
      storyImgs.forEach((im) => im.classList.toggle('is-active', Number(im.dataset.step) === best));
      clearTimeout(yearTimer);
      yearTimer = setTimeout(() => {
        storyYear.textContent = year;
        storyLabel.textContent = label;
        storyYear.classList.remove('is-swap');
        storyLabel.classList.remove('is-swap');
      }, 190);
    }
  }

  /* ── ROLLS: drifting film-strip contact sheet ── */
  const reel = $('#reel'), reelTrack = $('#reelTrack'), reelToggle = $('#reelToggle');
  const roadNeck = $('#roadneck'), roadStrings = roadNeck ? $$('.neck__string', roadNeck) : [];
  const roadBoard = roadNeck ? $('.neck__board', roadNeck) : null;
  const roadFrets = roadNeck ? $$('.neck__fret', roadNeck) : [];
  const roadNut = roadNeck ? $('.neck__nut', roadNeck) : null;
  const ROAD_MIDI = [40, 45, 50, 55, 59, 64];
  const strumAmp = new Array(6).fill(0);
  let neckDown = false, neckStr = -1, neckFret = -1, neckClear = 0;
  function neckHit(e, fromDrag) {
    if (!roadBoard) return;
    const rect = roadBoard.getBoundingClientRect();
    const fx = clamp((e.clientX - rect.left) / rect.width, 0, 0.749);
    const fret = clamp(Math.floor(-12 * Math.log2(1 - fx)), 0, 24);
    let best = 0, bd = Infinity;
    roadStrings.forEach((s, i) => {
      const sr = s.getBoundingClientRect();
      const d = Math.abs(sr.top + sr.height / 2 - e.clientY);
      if (d < bd) { bd = d; best = i; }
    });
    if (fret !== neckFret) {
      clearTimeout(neckClear);
      roadFrets.forEach((f) => f.classList.remove('is-on'));
      if (roadNut) roadNut.classList.toggle('is-on', fret === 0);
      if (fret > 0 && roadFrets[fret - 1]) roadFrets[fret - 1].classList.add('is-on');
      neckFret = fret;
    }
    if (best !== neckStr || !fromDrag) {
      neckStr = best;
      const midi = (ROAD_MIDI[best] || 52) + fret;
      strumAmp[best] = 9.5;
      if (best > 0) strumAmp[best - 1] = Math.max(strumAmp[best - 1], 2.2);
      if (best < 5) strumAmp[best + 1] = Math.max(strumAmp[best + 1], 2.2);
      playStringNote(midi, 0.28);
      floatNote(e.clientX, e.clientY - 6, 'var(--paper)');
    }
  }
  if (roadBoard) {
    roadBoard.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      neckDown = true;
      try { roadBoard.setPointerCapture(e.pointerId); } catch (err) {}
      neckHit(e, false);
    });
    roadBoard.addEventListener('pointermove', (e) => {
      const rect = roadBoard.getBoundingClientRect();
      roadBoard.style.setProperty('--mx', (((e.clientX - rect.left) / rect.width) * 100).toFixed(1) + '%');
      if (neckDown) neckHit(e, true);
    });
    const neckUp = () => {
      if (!neckDown) return;
      neckDown = false; neckStr = -1;
      clearTimeout(neckClear);
      neckClear = setTimeout(() => {
        roadFrets.forEach((f) => f.classList.remove('is-on'));
        if (roadNut) roadNut.classList.remove('is-on');
        neckFret = -1;
      }, 280);
    };
    roadBoard.addEventListener('pointerup', neckUp);
    roadBoard.addEventListener('pointercancel', neckUp);
  }

  let reelHalf = 1, reelX = 0, reelSpeed = 36, reelHover = false, reelPaused = reduced;
  function initReel() {
    if (!reelTrack) return;
    $$('.cell', reelTrack).forEach((c) => {
      const k = c.cloneNode(true);
      k.setAttribute('aria-hidden', 'true');
      k.setAttribute('tabindex', '-1');
      reelTrack.appendChild(k);
    });
    measureReel();
    if (reelToggle) {
      reelToggle.textContent = reelPaused ? 'Play drift' : 'Pause drift';
      reelToggle.setAttribute('aria-pressed', String(reelPaused));
      reelToggle.addEventListener('click', () => {
        reelPaused = !reelPaused;
        reelToggle.textContent = reelPaused ? 'Play drift' : 'Pause drift';
        reelToggle.setAttribute('aria-pressed', String(reelPaused));
      });
    }
  }
  function measureReel() {
    if (!reelTrack) return;
    const cells = $$('.cell', reelTrack);
    if (cells.length < 2) return;
    const half = cells.length / 2;
    reelHalf = Math.max(1, cells[half].offsetLeft - cells[0].offsetLeft);
  }
  if (reel) {
    reel.addEventListener('pointerenter', () => { reelHover = true; });
    reel.addEventListener('pointerleave', () => { reelHover = false; });
  }
  document.addEventListener('click', (e) => {
    const cell = e.target && e.target.closest ? e.target.closest('.cell[data-lightbox]') : null;
    if (cell) openPhoto(cell.getAttribute('data-lightbox'), cell.getAttribute('data-cap'));
  });

  /* ── forms + copy ── */
  function bindForm(id, okId, errId) {
    const form = $('#' + id), ok = $('#' + okId), err = $('#' + errId);
    if (!form) return;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      let good = true;
      $$('input, textarea', form).forEach((f) => {
        const bad = !f.value.trim() || (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.value.trim()));
        f.style.borderColor = bad ? 'rgba(241,240,236,.85)' : '';
        f.setAttribute('aria-invalid', bad ? 'true' : 'false');
        if (bad) good = false;
      });
      if (err) err.hidden = good;
      if (!good) { if (ok) ok.hidden = true; return; }
      if (ok) ok.hidden = false;
      form.reset();
      toast(id === 'contactForm' ? 'Message noted' : 'Added to the waitlist');
    });
  }
  bindForm('contactForm', 'formOk', 'formErr');
  bindForm('lessonsForm', 'lessonsOk', 'lessonsErr');
  const copyBtn = $('#copyMail');
  if (copyBtn) {
    const copyTxt = copyBtn.querySelector('.copy-btn__txt');
    copyBtn.addEventListener('click', () => {
      const mail = copyBtn.getAttribute('data-copy') || 'gsmail@me.com';
      const done = () => {
        copyBtn.classList.add('is-copied');
        if (copyTxt) copyTxt.textContent = 'Copied';
        toast('Email copied: ' + mail);
        setTimeout(() => { copyBtn.classList.remove('is-copied'); if (copyTxt) copyTxt.textContent = 'Copy'; }, 2200);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(mail).then(done).catch(done);
      else done();
    });
  }

  /* ── overlay menu ── */
  const menu = $('#menu'), menuBtn = $('#menuBtn'), menuClose = $('#menuClose');
  function setMenu(open) {
    if (!menu) return;
    menu.classList.toggle('is-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    menu.inert = !open;
    if (menuBtn) menuBtn.setAttribute('aria-expanded', String(open));
    if (!leaderDone) return;
    document.body.classList.toggle('is-locked', open);
    if (lenis) { if (open) lenis.stop(); else lenis.start(); }
    if (open && menuClose) menuClose.focus();
    else if (!open && menuBtn) menuBtn.focus();
  }
  if (menuBtn) menuBtn.addEventListener('click', () => setMenu(true));
  if (menuClose) menuClose.addEventListener('click', () => setMenu(false));
  if (menu) $$('a', menu).forEach((a) => a.addEventListener('click', () => setMenu(false)));

  /* ── mini piano + floating actions ── */
  const mini = $('#mini'), miniKeys = $('#miniKeys'), fabPiano = $('#fabPiano'), miniClose = $('#miniClose'),
        fab = $('#fab'), fabTalk = $('#fabTalk'), contactSec = $('#contact');
  let miniNotes = 0;
  const MINI_WHITE = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76];
  const MINI_BLACK = [[0, 61], [1, 63], [3, 66], [4, 68], [5, 70], [7, 73], [8, 75]];
  function buildMini() {
    if (!miniKeys || miniKeys.children.length) return;
    function hit(k, midi, e) {
      e.preventDefault(); e.stopPropagation();
      k.classList.add('is-down');
      playPianoNote(midi, 0.26);
      miniNotes++;
      if (miniNotes >= 7) showNudge();
      const r = k.getBoundingClientRect();
      floatNote(r.left + r.width / 2, r.top, 'var(--paper)');
      setTimeout(() => k.classList.remove('is-down'), 160);
    }
    MINI_WHITE.forEach((midi, i) => {
      const k = document.createElement('button');
      k.type = 'button'; k.className = 'mkey'; k.dataset.midi = midi;
      k.setAttribute('aria-label', 'Piano note ' + (i + 1));
      k.addEventListener('pointerdown', (e) => hit(k, midi, e));
      k.addEventListener('click', (e) => { if (e.detail === 0) hit(k, midi, e); });
      miniKeys.appendChild(k);
    });
    MINI_BLACK.forEach(([pos, midi]) => {
      const k = document.createElement('button');
      k.type = 'button'; k.className = 'mkey mkey--black'; k.dataset.midi = midi;
      k.style.setProperty('--pos', pos);
      k.setAttribute('aria-label', 'Piano sharp ' + midi);
      k.addEventListener('pointerdown', (e) => hit(k, midi, e));
      k.addEventListener('click', (e) => { if (e.detail === 0) hit(k, midi, e); });
      miniKeys.appendChild(k);
    });
  }
  function setMini(open) {
    if (!mini) return;
    mini.classList.toggle('is-open', open);
    mini.setAttribute('aria-hidden', String(!open));
    mini.inert = !open;
    if (fabPiano) fabPiano.setAttribute('aria-expanded', String(open));
  }
  buildMini();
  if (mini) mini.inert = true;
  if (fabPiano) fabPiano.addEventListener('click', () => setMini(!mini.classList.contains('is-open')));
  if (miniClose) miniClose.addEventListener('click', () => setMini(false));

  /* ── soft marketing nudge: after playing a few notes → lessons (capped) ── */
  const nudge = $('#nudge'), nudgeJoin = $('#nudgeJoin'), nudgeLater = $('#nudgeLater'), nudgeClose = $('#nudgeClose');
  function nudgeAllowed() {
    try {
      if (sessionStorage.getItem('gs_nudge')) return false;
      const ts = Number(localStorage.getItem('gs_nudge_ts') || 0);
      if (ts && Date.now() - ts < 20 * 3600 * 1000) return false;
    } catch (e) {}
    return true;
  }
  function showNudge() {
    if (!nudge || nudge.classList.contains('is-open') || !nudgeAllowed()) return;
    nudge.classList.add('is-open');
    nudge.setAttribute('aria-hidden', 'false');
    nudge.inert = false;
    try { sessionStorage.setItem('gs_nudge', '1'); localStorage.setItem('gs_nudge_ts', String(Date.now())); } catch (e) {}
  }
  function hideNudge() {
    if (!nudge || !nudge.classList.contains('is-open')) return;
    nudge.classList.remove('is-open');
    nudge.setAttribute('aria-hidden', 'true');
    nudge.inert = true;
  }
  if (nudge) nudge.inert = true;
  if (nudgeClose) nudgeClose.addEventListener('click', hideNudge);
  if (nudgeLater) nudgeLater.addEventListener('click', hideNudge);
  if (nudgeJoin) nudgeJoin.addEventListener('click', () => {
    hideNudge();
    setMini(false);
    const target = $('#lessons');
    if (target) {
      if (lenis) lenis.scrollTo(target, { offset: 0, duration: 1.2 });
      else target.scrollIntoView();
      setTimeout(() => {
        const inp = $('#lessonsForm input[type=email]');
        if (inp) { try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); } }
      }, 1100);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (cookieSettings && cookieSettings.classList.contains('is-open')) { closeCookieSettings(); return; }
    if (modal && modal.classList.contains('is-open')) { closeModal(); return; }
    if (menu && menu.classList.contains('is-open')) { setMenu(false); return; }
    if (nudge && nudge.classList.contains('is-open')) { hideNudge(); return; }
    if (mini && mini.classList.contains('is-open')) setMini(false);
  });

  /* ── scroll engine: Lenis + GSAP + ScrollTrigger ── */
  const progressBar = $('#progressBar'), nav = $('#nav');
  if (hasLenis && !reduced) {
    lenis = new Lenis({ duration: 1.1, smoothWheel: true });
    window.__lenis = lenis;
    if (hasGsap && window.ScrollTrigger) lenis.on('scroll', ScrollTrigger.update);
    if (!leaderDone) lenis.stop();
    if (hasGsap) gsap.ticker.add((time) => lenis.raf(time * 1000));
    else { const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); }; requestAnimationFrame(raf); }
  }
  $$('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href');
      if (!id || id === '#') return;
      const target = $(id);
      if (!target) return;
      e.preventDefault();
      closeModal();
      const off = id === '#takes' || id === '#watch' || id === '#lessons' ? 0 : -56;
      if (lenis) lenis.scrollTo(target, { offset: off, duration: 1.4 });
      else target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
    });
  });

  /* ── main loop ── */
  let lastY = window.scrollY || 0, velSmooth = 0, lastT = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const y = window.scrollY || 0;
    const vh = window.innerHeight || 1;
    const maxY = Math.max(1, document.documentElement.scrollHeight - vh);
    const vy = y - lastY;
    lastY = y;
    velSmooth = velSmooth * 0.86 + vy * 0.14;

    /* reads first */
    const pulseRect = pulse ? pulse.getBoundingClientRect() : null;
    const reelRect = reel ? reel.getBoundingClientRect() : null;
    const takesRect = takes ? takes.getBoundingClientRect() : null;

    /* writes */
    if (progressBar) progressBar.style.transform = 'scaleX(' + clamp(y / maxY, 0, 1) + ')';
    if (nav) {
      nav.classList.toggle('is-solid', y > vh * 0.55);
      if (y > 140 && vy > 2) nav.classList.add('is-hidden');
      else if (vy < -2 || y < 120) nav.classList.remove('is-hidden');
    }
    if (fab) {
      fab.classList.toggle('is-visible', y > vh * 0.65);
      if (fabTalk && contactSec) {
        const cr = contactSec.getBoundingClientRect();
        fabTalk.classList.toggle('is-hidden', cr.top < vh * 0.8 && cr.bottom > vh * 0.35);
      }
    }

    if (!leaderDone && leader && !reduced) {
      const real = framesSettled / FRAME_COUNT;
      const eased = Math.min(1, Math.max(0, (now - leaderStart) / 1400));
      const shown = real >= 1 ? eased : Math.min(eased, real + 0.08);
      const loaded = real >= 1 && eased >= 1;
      paintKeys(shown, loaded);
      if (loaded && !leaderScheduled) { leaderScheduled = true; finishLeader(); }
    }

    if (leaderDone && film) {
      const fr = film.getBoundingClientRect();
      if (fr.top < vh && fr.bottom > 0) updateFilm();
    }

    /* pulse words: one lane per row, two words per lane, edge fade */
    if (pulse && pulseRect && !reduced && pulseRect.top < vh && pulseRect.bottom > 0) {
      const total = Math.max(1, pulse.offsetHeight - vh);
      const pp = clamp(-pulseRect.top / total, 0, 1);
      const W = window.innerWidth;
      words.forEach((w, i) => {
        if (!w.w) { w.w = w.el.offsetWidth; w.h = w.el.offsetHeight; }
        const maxW = laneMaxW[w.lane] || w.w;
        const range = W + maxW + 80;
        const base = (w.x / 100) * range;
        const travel = pp * range * w.speed * 1.65;
        const s = ((((base + travel) % range) + range) % range);
        const tx = s - maxW - 40 + pointer.x * 26 * w.depth;
        const ty = w.lane * laneH + (laneH - w.h) / 2
          + Math.sin(now * 0.001 + i * 1.3) * 4 * w.depth
          + velSmooth * 0.55 * w.depth
          + pointer.y * 14 * w.depth;
        const rot = w.rot + Math.sin(now * 0.0006 + i * 0.8) * 0.9 + velSmooth * 0.035;
        const skew = clamp(velSmooth * -0.1, -7, 7);
        const sc = 1 + bh.bass * 0.035 * w.depth;
        const fade = W * 0.055;
        const op = clamp((tx + w.w) / fade, 0, 1) * clamp((W - tx) / fade, 0, 1);
        w.el.style.opacity = op.toFixed(2);
        w.el.style.transform = 'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0) rotate(' + rot.toFixed(2) + 'deg) skewX(' + skew.toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ')';
      });
      if (pulseBg) {
        pulseBg.style.transform = 'scale(' + (1.1 + pp * 0.1) + ') translate3d(' + (-pointer.x * 20) + 'px,' + ((pp - 0.5) * -40) + 'px,0)';
        if (pulseBg.readyState >= 1) {
          const dur = isFinite(pulseBg.duration) ? pulseBg.duration : 0;
          if (dur > 0.2) {
            const want = clamp(pp, 0, 1) * (dur - 0.08);
            if (!pulseBg.seeking && Math.abs(pulseBg.currentTime - want) > 0.055) { try { pulseBg.currentTime = want; } catch (e) {} }
          }
        }
      }
    }

    updateStory();

    /* videos: play only while their section is on screen */
    if (videosPrimed && !reduced) {
      const watchVid = (el, on) => {
        if (!el) return;
        if (on && el.paused) { const p = el.play(); if (p && p.catch) p.catch(() => {}); }
        else if (!on && !el.paused) el.pause();
      };
      if (takes && takesRect) {
        const sectionOn = takesRect.top < vh && takesRect.bottom > 0;
        const vw = window.innerWidth;
        takePanels.forEach((panel) => {
          if (!panel.__vid) panel.__vid = panel.querySelector('.take__media video');
          const v = panel.__vid;
          if (!v) return;
          if (!sectionOn) { if (!v.paused) v.pause(); return; }
          const pr = panel.getBoundingClientRect();
          watchVid(v, pr.left < vw * 0.72 && pr.right > vw * 0.28);
        });
      }
    }

    /* guitar neck in Photos hums with scroll velocity */
    if (roadNeck && roadStrings.length) {
      const nr = roadNeck.getBoundingClientRect();
      if (nr.top < vh && nr.bottom > 0) {
        const scrollAmp = clamp(Math.abs(velSmooth) * 0.34 + 0.35, 0, 5.5);
        roadStrings.forEach((s, i) => {
          strumAmp[i] *= 0.955;
          const amp = clamp(scrollAmp + strumAmp[i], 0, 9);
          const y = Math.sin(now * (0.018 + i * 0.0016) + i * 1.1) * amp * (0.55 + i * 0.1);
          s.style.transform = 'translateY(' + y.toFixed(2) + 'px)';
        });
      }
    }

    /* reel drift */
    if (reel && reelTrack && reelRect && !reduced && reelRect.top < vh && reelRect.bottom > 0) {
      const target = (reelPaused || reelHover) ? 0 : 34 + Math.min(140, Math.abs(velSmooth) * 2.2);
      reelSpeed += (target - reelSpeed) * Math.min(1, dt * 4);
      reelX = ((reelX + reelSpeed * dt) % reelHalf + reelHalf) % reelHalf;
      const skew = clamp(velSmooth * -0.05, -3, 3);
      reelTrack.style.transform = 'translate3d(' + (-reelX).toFixed(2) + 'px,0,0) skewX(' + skew.toFixed(2) + 'deg)';
    }

    /* audio bass → reactive words */
    if (isPlaying && analyser && freqData) {
      analyser.getByteFrequencyData(freqData);
      let b = 0;
      const bEnd = Math.max(2, Math.floor(freqData.length * 0.14));
      for (let i = 1; i < bEnd; i++) b += freqData[i];
      bh.bass = clamp((b / ((bEnd - 1) * 255)) * 1.5, 0, 1);
    } else {
      bh.bass *= 0.92;
    }
    if (pickState.on && pick) {
      pickState.cx += (pickState.x - pickState.cx) * 0.34;
      pickState.cy += (pickState.y - pickState.cy) * 0.34;
      const vx = pickState.x - pickState.cx;
      const targetRot = clamp(vx * 1.0, -18, 18) - 64;
      pickState.rot += (targetRot - pickState.rot) * 0.18;
      const sc = pickState.down ? 0.88 : (pickState.hot ? 1.2 : 1);
      pick.style.transform = 'translate3d(' + pickState.cx.toFixed(1) + 'px,' + pickState.cy.toFixed(1) + 'px,0) rotate(' + pickState.rot.toFixed(1) + 'deg) scale(' + sc + ')';
    }
    requestAnimationFrame(frame);
  }

  /* ── boot ── */
  function boot() {
    setViewportVar();
    sizeWords();
    resizeCanvas();
    initTakes();
    initReel();
    setupEndInitial();
    paintPlayUI();
    if (filmEnd) { filmEnd.inert = true; filmEnd.setAttribute('aria-hidden', 'true'); }
    requestAnimationFrame(frame);
    let rt = 0;
    window.addEventListener('resize', () => {
      clearTimeout(rt);
      rt = setTimeout(() => { setViewportVar(); resizeCanvas(); sizeWords(); measureReel(); }, 120);
    });
    window.addEventListener('load', () => { setTimeout(() => { if (motionOK) ScrollTrigger.refresh(); resizeCanvas(); measureReel(); }, 250); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
