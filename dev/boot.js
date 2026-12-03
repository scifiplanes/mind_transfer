// one-shot setup for the parity harness (see compare.js)
(async () => {
  await fetch('dev/compare.js').then(r => r.text()).then(s => (0, eval)(s));
  refv.preload = 'auto'; if (!refv.getAttribute('src')) refv.src = refv.dataset.src;
  if (refv.readyState < 2) { refv.load(); await new Promise(r => refv.addEventListener('loadeddata', r, { once: true })); }
  if (typeof DA !== 'undefined') DA.on = false;   // measure the undithered picture; set DA.on = true to include it
  resize(); document.getElementById('gate').style.display = 'none'; pause();
  const e = document.getElementById('err');
  window.CMP_READY = e.style.display === 'block' ? e.textContent.slice(0, 800) : 'ok ' + W + 'x' + H;
})();
