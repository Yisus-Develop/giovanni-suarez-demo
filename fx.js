/* Motion — spring physics for the buttons (self-hosted, no React) */
(function () {
  'use strict';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const M = window.Motion;
  if (!M || typeof M.animate !== 'function') return;
  const animate = M.animate;
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (fine) {
    document.querySelectorAll('.btn').forEach((el) => {
      let last = 0;
      el.addEventListener('pointermove', (e) => {
        const now = performance.now();
        if (now - last < 50) return;
        last = now;
        const r = el.getBoundingClientRect();
        animate(el, { x: (e.clientX - (r.left + r.width / 2)) * 0.2, y: (e.clientY - (r.top + r.height / 2)) * 0.25 }, { type: 'spring', stiffness: 300, damping: 20, mass: 0.4 });
      });
      el.addEventListener('pointerleave', () => animate(el, { x: 0, y: 0 }, { type: 'spring', stiffness: 320, damping: 22 }));
      el.addEventListener('pointerdown', () => animate(el, { scale: 0.96 }, { duration: 0.08 }));
      el.addEventListener('pointerup', () => animate(el, { scale: 1 }, { type: 'spring', stiffness: 400, damping: 14 }));
    });
  }
  const copy = document.getElementById('copyMail');
  if (copy) {
    copy.addEventListener('pointerdown', () => animate(copy, { scale: 0.92 }, { duration: 0.08 }));
    copy.addEventListener('pointerup', () => animate(copy, { scale: 1 }, { type: 'spring', stiffness: 420, damping: 12 }));
  }
})();
