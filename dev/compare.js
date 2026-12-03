/* Parity harness: measures the reference edit and the live render at the same
 * timeline times and reports where they differ. Load from the page console:
 *   fetch('dev/compare.js').then(r=>r.text()).then(s=>(0,eval)(s))
 *   await CMP.curves(0, 10.6, 0.125)   → per-time metrics for both
 *   await CMP.sheet([3,3.5,4,4.5])     → side-by-side contact sheet overlay
 * Uses the page's own render(), seek(), cv and refv. */
window.CMP = (() => {
  const SW = 256, SH = 144, NB = 16, RMAX = 0.9;
  const mk = () => { const c = document.createElement('canvas'); c.width = SW; c.height = SH; return c; };
  const cR = mk(), cG = mk();
  const xR = cR.getContext('2d', { willReadFrequently: true }), xG = cG.getContext('2d', { willReadFrequently: true });

  async function refFrame(t) {
    // sample at the centre of the 24 fps frame so boundary rounding can't pick a neighbour
    const tt = Math.min((Math.floor(Math.max(t, 0) * 24 + 0.01) + 0.5) / 24, refv.duration - 0.02);
    if (refv.readyState < 1) await new Promise(r => refv.addEventListener('loadedmetadata', r, { once: true }));
    if (Math.abs(refv.currentTime - tt) > 1e-4 || refv.readyState < 2) {
      await new Promise(r => { refv.addEventListener('seeked', r, { once: true }); refv.currentTime = tt; });
    }
    // height-fit, centre-crop: both sources share H-units
    const vw = refv.videoWidth, vh = refv.videoHeight, sw = vh * SW / SH;
    xR.drawImage(refv, (vw - sw) / 2, 0, sw, vh, 0, 0, SW, SH);
    return xR.getImageData(0, 0, SW, SH).data;
  }
  function glFrame(t) {
    render(t);
    const sw = cv.height * SW / SH;
    xG.fillStyle = '#000'; xG.fillRect(0, 0, SW, SH);
    xG.drawImage(cv, (cv.width - sw) / 2, 0, sw, cv.height, 0, 0, SW, SH);
    return xG.getImageData(0, 0, SW, SH).data;
  }
  function luma(d) { const L = new Float32Array(SW * SH); for (let i = 0; i < L.length; i++) L[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255; return L; }
  function metrics(d) {
    const L = luma(d);
    let sum = 0, r = 0, g = 0, b = 0, mx = 0, hf = 0, bright = 0;
    const prof = new Float32Array(NB), cnt = new Float32Array(NB);
    for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
      const i = y * SW + x, l = L[i];
      sum += l; r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; if (l > mx) mx = l; if (l > 0.5) bright++;
      const dx = (x + 0.5 - SW / 2) / SH, dy = (y + 0.5 - SH / 2) / SH, rr = Math.hypot(dx, dy);
      const bi = Math.floor(rr / RMAX * NB); if (bi < NB) { prof[bi] += l; cnt[bi]++; }
      if (x > 0 && x < SW - 1 && y > 0 && y < SH - 1) hf += Math.abs(l - (L[i - 1] + L[i + 1] + L[i - SW] + L[i + SW]) / 4);
    }
    const n = SW * SH;
    // corner (background) level: median of the four corner patches
    const cs = []; for (const [x0, y0] of [[4, 4], [SW - 20, 4], [4, SH - 20], [SW - 20, SH - 20]]) { let s = 0; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) s += L[(y0 + y) * SW + x0 + x]; cs.push(s / 256); }
    cs.sort((a, b) => a - b);
    return { mean: sum / n, max: mx, rgb: [r / n / 255, g / n / 255, b / n / 255], hf: hf / n, bright: bright / n, bg: (cs[1] + cs[2]) / 2,
      prof: Array.from(prof, (v, i) => cnt[i] ? v / cnt[i] : 0), L };
  }
  const f3 = v => +v.toFixed(3);
  function pack(m) { return { mean: f3(m.mean), bg: f3(m.bg), c0: f3(m.prof[0]), hf: f3(m.hf * 10), bright: f3(m.bright), rgb: m.rgb.map(f3), prof: m.prof.map(f3) }; }

  async function at(t, withMotion) {
    const R = metrics(await refFrame(t)), G = metrics(glFrame(t));
    const out = { t: f3(t), ref: pack(R), gl: pack(G) };
    if (withMotion) {
      const R2 = metrics(await refFrame(t + 1 / 24)), G2 = metrics(glFrame(t + 1 / 24));
      let a = 0, b = 0; for (let i = 0; i < R.L.length; i++) { a += Math.abs(R2.L[i] - R.L[i]); b += Math.abs(G2.L[i] - G.L[i]); }
      out.ref.motion = f3(a / R.L.length * 100); out.gl.motion = f3(b / R.L.length * 100);
    }
    return out;
  }
  async function curves(t0, t1, dt, keys) {
    keys = keys || ['mean', 'bg', 'c0', 'hf', 'bright'];
    const rows = [];
    for (let i = 0; t0 + i * dt <= t1 + 1e-6; i++) { const a = await at(t0 + i * dt, keys.includes('motion')); rows.push(a); }
    return rows.map(a => a.t.toFixed(3) + ' | ' + keys.map(k => k + ' ' + a.ref[k] + '/' + a.gl[k]).join(' | ')).join('\n');
  }
  async function profiles(times) {
    const out = []; for (const t of times) { const a = await at(t); out.push('t=' + a.t + '\n ref ' + a.ref.prof.join(' ') + '\n gl  ' + a.gl.prof.join(' ') + '\n rgb ' + a.ref.rgb + ' / ' + a.gl.rgb); }
    return out.join('\n');
  }
  // contact sheet: reference (top) vs render (bottom) per time, drawn over the page
  async function sheet(times, cols) {
    cols = cols || times.length;
    const tw = Math.floor(innerWidth / cols), th = Math.round(tw * 9 / 16), rows = Math.ceil(times.length / cols);
    let o = document.getElementById('cmpSheet');
    if (!o) { o = document.createElement('canvas'); o.id = 'cmpSheet'; o.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#000'; document.body.appendChild(o); o.onclick = () => o.remove(); }
    const dpr = 2; o.width = tw * cols * dpr; o.height = th * 2 * rows * dpr; o.style.width = tw * cols + 'px'; o.style.height = th * 2 * rows + 'px';
    const x = o.getContext('2d'); x.scale(dpr, dpr); x.font = '11px monospace';
    for (let i = 0; i < times.length; i++) {
      const t = times[i], cx = (i % cols) * tw, cy = Math.floor(i / cols) * th * 2;
      await refFrame(t);
      const vw = refv.videoWidth, vh = refv.videoHeight, sw = vh * 16 / 9;
      x.drawImage(refv, (vw - sw) / 2, 0, sw, vh, cx, cy, tw, th);
      render(t);
      const gw = cv.height * 16 / 9;
      x.drawImage(cv, (cv.width - gw) / 2, 0, gw, cv.height, cx, cy + th, tw, th);
      x.fillStyle = '#f80'; x.fillText('REF ' + t.toFixed(2), cx + 4, cy + 12); x.fillText('GL', cx + 4, cy + th + 12);
    }
    return 'sheet ' + times.length;
  }
  // zoomed crop pair (H-unit window centred at cx,cy with half-height hh)
  async function crop(t, cx, cy, hh) {
    cx = cx || 0; cy = cy || 0; hh = hh || 0.5;
    return sheetCrop([t], cx, cy, hh);
  }
  async function sheetCrop(times, cx, cy, hh) {
    const cols = times.length, tw = Math.floor(innerWidth / cols), th = Math.min(tw, Math.floor(innerHeight / 2));
    let o = document.getElementById('cmpSheet');
    if (!o) { o = document.createElement('canvas'); o.id = 'cmpSheet'; o.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#000'; document.body.appendChild(o); o.onclick = () => o.remove(); }
    const dpr = 2; o.width = tw * cols * dpr; o.height = th * 2 * dpr; o.style.width = tw * cols + 'px'; o.style.height = th * 2 + 'px';
    const x = o.getContext('2d'); x.scale(dpr, dpr); x.font = '11px monospace';
    const asp = tw / th;
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      await refFrame(t);
      const vh = refv.videoHeight, vw = refv.videoWidth;
      x.drawImage(refv, vw / 2 + (cx - hh * asp) * vh, vh / 2 - (cy + hh) * vh, 2 * hh * asp * vh, 2 * hh * vh, i * tw, 0, tw, th);
      render(t);
      const gh = cv.height, gw = cv.width;
      x.drawImage(cv, gw / 2 + (cx - hh * asp) * gh, gh / 2 - (cy + hh) * gh, 2 * hh * asp * gh, 2 * hh * gh, i * tw, th, tw, th);
      x.fillStyle = '#f80'; x.fillText('REF ' + t.toFixed(2), i * tw + 4, 12); x.fillText('GL', i * tw + 4, th + 12);
    }
    return 'crop ' + times.length;
  }

  // ---- fine centre profile (bins of 0.008 H out to 0.16) + colour samples
  const FS = 160, cF = document.createElement('canvas'); cF.width = cF.height = FS;
  const xF = cF.getContext('2d', { willReadFrequently: true });
  function fineOf(src, sw, sh) {
    const half = 0.16 * sh;
    xF.drawImage(src, sw / 2 - half, sh / 2 - half, 2 * half, 2 * half, 0, 0, FS, FS);
    const d = xF.getImageData(0, 0, FS, FS).data, nb = 20, p = new Float32Array(nb), c = new Float32Array(nb);
    for (let y = 0; y < FS; y++) for (let x = 0; x < FS; x++) {
      const r = Math.hypot(x + 0.5 - FS / 2, y + 0.5 - FS / 2) / FS * 0.32, b = Math.floor(r / 0.008); if (b >= nb) continue;
      const i = (y * FS + x) * 4; p[b] += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255; c[b]++;
    }
    return Array.from(p, (v, i) => +(v / c[i]).toFixed(2));
  }
  // mean RGB of an H-unit box centred at (cx,cy), half-size hs
  function boxOf(src, sw, sh, cx, cy, hs) {
    xF.drawImage(src, sw / 2 + (cx - hs) * sh, sh / 2 - (cy + hs) * sh, 2 * hs * sh, 2 * hs * sh, 0, 0, 16, 16);
    const d = xF.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    return [r, g, b].map(v => +(v / 256 / 255).toFixed(3));
  }
  async function fine(times) {
    const out = [];
    for (const t of times) {
      await refFrame(t); const a = fineOf(refv, refv.videoWidth, refv.videoHeight);
      render(t); const b = fineOf(cv, cv.width, cv.height);
      out.push('t=' + t + '\n ref ' + a.join(' ') + '\n gl  ' + b.join(' '));
    }
    return out.join('\n');
  }
  // colour at fixed spots: corner bg, mid field, halo (r=0.12), inner (r=0.04)
  const SPOTS = [[0.72, 0.4, 0.06], [0.45, -0.3, 0.05], [0.12, 0, 0.02], [0.04, 0, 0.012]];
  async function colours(times) {
    const out = [];
    for (const t of times) {
      await refFrame(t); const a = SPOTS.map(s => boxOf(refv, refv.videoWidth, refv.videoHeight, ...s).join(','));
      render(t); const b = SPOTS.map(s => boxOf(cv, cv.width, cv.height, ...s).join(','));
      out.push(t.toFixed(3) + ' ref ' + a.join(' | ') + '\n      gl  ' + b.join(' | '));
    }
    return out.join('\n');
  }

  // ---- fit the analytic glow model to the reference, in pre-tonemap units.
  // c(r) = bg + E·r² + H·exp(-(r/hs)^p) + S·g/(r+g)·exp(-(r/0.15)²)
  function solve(A, b) { const n = b.length; for (let i = 0; i < n; i++) { let m = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[m][i])) m = j; [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]]; if (Math.abs(A[i][i]) < 1e-12) return null; for (let j = i + 1; j < n; j++) { const f = A[j][i] / A[i][i]; for (let k = i; k < n; k++) A[j][k] -= f * A[i][k]; b[j] -= f * b[i]; } } const x = new Array(n); for (let i = n - 1; i >= 0; i--) { let v = b[i]; for (let k = i + 1; k < n; k++) v -= A[i][k] * x[k]; x[i] = v / A[i][i]; } return x; }
  async function refProfile(t) {
    const d = await refFrame(t), m = metrics(d);
    const vw = refv.videoWidth, vh = refv.videoHeight, half = 0.16 * vh;
    xF.drawImage(refv, vw / 2 - half, vh / 2 - half, 2 * half, 2 * half, 0, 0, FS, FS);
    const q = xF.getImageData(0, 0, FS, FS).data, nb = 20, p = new Float32Array(nb), c = new Float32Array(nb);
    for (let y = 0; y < FS; y++) for (let x = 0; x < FS; x++) { const r = Math.hypot(x + 0.5 - FS / 2, y + 0.5 - FS / 2) / FS * 0.32, b = Math.floor(r / 0.008); if (b >= nb) continue; const i = (y * FS + x) * 4; p[b] += (0.299 * q[i] + 0.587 * q[i + 1] + 0.114 * q[i + 2]) / 255; c[b]++; }
    const pts = [];
    for (let i = 0; i < nb; i++) pts.push([(i + 0.5) * 0.008, p[i] / c[i]]);
    for (let i = 3; i < NB; i++) pts.push([(i + 0.5) * RMAX / NB, m.prof[i]]);
    return pts;
  }
  async function fit(times, g) {
    g = g || 0.0026; const out = [];
    for (const t of times) {
      const pts = (await refProfile(t)).filter(p => p[1] < 0.97).map(p => [p[0], -Math.log(1 - p[1]) / 1.2]);
      let best = null;
      for (const pw of [1, 1.3, 1.6, 2]) for (let hs = 0.08; hs <= 0.6; hs += 0.01) {
        const basis = r => [1, r * r, Math.exp(-Math.pow(r / hs, pw)), g / (r + g) * Math.exp(-Math.pow(r / 0.15, 2))];
        const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], b = [0, 0, 0, 0];
        for (const [r, c] of pts) { const f = basis(r), w = 1 / (c + 0.03); for (let i = 0; i < 4; i++) { b[i] += w * f[i] * c; for (let j = 0; j < 4; j++) A[i][j] += w * f[i] * f[j]; } }
        const x = solve(A, b); if (!x || x[2] < 0 || x[3] < 0 || x[0] < 0) continue;
        let e = 0; for (const [r, c] of pts) { const f = basis(r); const v = x[0] * f[0] + x[1] * f[1] + x[2] * f[2] + x[3] * f[3]; e += Math.pow((v - c) / (c + 0.03), 2); }
        if (!best || e < best.e) best = { e, hs, pw, x };
      }
      out.push(best ? t.toFixed(2) + ' bg ' + best.x[0].toFixed(3) + ' E ' + best.x[1].toFixed(3) + ' H ' + best.x[2].toFixed(3) + ' hs ' + best.hs.toFixed(2) + ' p ' + best.pw + ' S ' + best.x[3].toFixed(2) + ' err ' + Math.sqrt(best.e / pts.length).toFixed(3) + ' n ' + pts.length : t + ' nofit');
    }
    return out.join('\n');
  }

  // second fit: background pinned to the measured outer field, inner-glow radius g free
  async function fit2(times) {
    const out = [];
    for (const t of times) {
      const raw = await refProfile(t);
      const pts = raw.filter(p => p[1] < 0.97).map(p => [p[0], -Math.log(1 - p[1]) / 1.2]);
      const outer = pts.filter(p => p[0] > 0.5).map(p => p[1]); const bg = Math.min(...outer);
      const sat = raw.filter(p => p[1] >= 0.97).length ? Math.max(...raw.filter(p => p[1] >= 0.97).map(p => p[0])) : 0;
      let best = null;
      for (const g of [0.0026, 0.005, 0.01, 0.02, 0.035, 0.06]) for (const pw of [1, 1.5, 2]) for (let hs = 0.08; hs <= 0.5; hs += 0.01) {
        const basis = r => [Math.exp(-Math.pow(r / hs, pw)), g / (r + g) * Math.exp(-Math.pow(r / (0.15 + 2 * g), 2)), r * r];
        const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
        for (const [r, c] of pts) { const f = basis(r), w = 1 / (c + 0.03); for (let i = 0; i < 3; i++) { b[i] += w * f[i] * (c - bg); for (let j = 0; j < 3; j++) A[i][j] += w * f[i] * f[j]; } }
        const x = solve(A, b); if (!x || x[0] < 0 || x[1] < 0 || x[2] < -0.001) continue;
        let e = 0; for (const [r, c] of pts) { const f = basis(r); const v = bg + x[0] * f[0] + x[1] * f[1] + x[2] * f[2]; e += Math.pow((v - c) / (c + 0.03), 2); }
        if (!best || e < best.e) best = { e, hs, pw, g, x };
      }
      out.push(best ? t.toFixed(2) + ' bg ' + bg.toFixed(3) + ' E ' + best.x[2].toFixed(3) + ' H ' + best.x[0].toFixed(3) + ' hs ' + best.hs.toFixed(2) + ' p ' + best.pw + ' S ' + best.x[1].toFixed(2) + ' g ' + best.g + ' sat ' + sat.toFixed(3) + ' err ' + Math.sqrt(best.e / pts.length).toFixed(3) : t + ' nofit bg ' + bg.toFixed(3));
    }
    return out.join('\n');
  }

  // ---- motion: rotation (deg/s) and radial push-in (%/s) from polar cross-correlation of two frames dt apart
  const PS = 600, cP = document.createElement('canvas'); cP.width = cP.height = PS;
  const xP = cP.getContext('2d', { willReadFrequently: true });
  const NA = 720, NR = 48;
  function polar(src, sw, sh, r0, r1) {
    const half = r1 * sh;
    xP.drawImage(src, sw / 2 - half, sh / 2 - half, 2 * half, 2 * half, 0, 0, PS, PS);
    const d = xP.getImageData(0, 0, PS, PS).data, P = new Float32Array(NA * NR);
    for (let ri = 0; ri < NR; ri++) {
      const r = r0 * Math.pow(r1 * 0.98 / r0, ri / (NR - 1)) / r1 * PS / 2; let m = 0;
      for (let a = 0; a < NA; a++) {
        const th = a / NA * 2 * Math.PI, x = Math.round(PS / 2 + r * Math.cos(th)), y = Math.round(PS / 2 - r * Math.sin(th));
        const i = (Math.min(PS - 1, Math.max(0, y)) * PS + Math.min(PS - 1, Math.max(0, x))) * 4;
        const v = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255; P[ri * NA + a] = v; m += v;
      }
      m /= NA; for (let a = 0; a < NA; a++) { const v = P[ri * NA + a] - m - 0.07; P[ri * NA + a] = v > 0 ? Math.min(v, 0.3) : 0; }
    }
    return P;
  }
  function peak(f, lo, hi) { let b = lo, bv = -1e9; const v = []; for (let s = lo; s <= hi; s++) { const c = f(s); v.push(c); if (c > bv) { bv = c; b = s; } } const srt = v.slice().sort((x, y) => x - y); peak.q = bv / (srt[srt.length >> 1] + 1e-9); const i = b - lo; let off = 0; if (i > 0 && i < v.length - 1) { const den = v[i - 1] - 2 * v[i] + v[i + 1]; if (den < 0) off = 0.5 * (v[i - 1] - v[i + 1]) / den; } return b + off; }
  function flowOf(A, B, r0, r1, dt) {
    const rot = peak(s => { let c = 0; for (let ri = 0; ri < NR; ri++) for (let a = 0; a < NA; a += 2) c += A[ri * NA + a] * B[ri * NA + ((a + s + NA) % NA)]; return c; }, -24, 24);
    const q1 = peak.q;
    const rad = peak(s => { let c = 0; for (let ri = 4; ri < NR - 4; ri++) for (let a = 0; a < NA; a += 2) c += A[ri * NA + a] * B[(ri + s) * NA + a]; return c; }, -4, 4);
    const step = Math.log(r1 * 0.98 / r0) / (NR - 1);
    return [+(rot * 360 / NA / dt).toFixed(1), +((Math.exp(rad * step) - 1) * 100 / dt).toFixed(1), 'q' + q1.toFixed(1) + '/' + peak.q.toFixed(1)];
  }
  // returns per time: ref [rot deg/s, zoom %/s] / gl [...]; band r0..r1 in H-units
  async function flow(times, r0, r1, dt) {
    r0 = r0 || 0.03; r1 = r1 || 0.14; dt = dt || 0.125; const out = [];
    for (const t of times) {
      await refFrame(t); const A = polar(refv, refv.videoWidth, refv.videoHeight, r0, r1);
      await refFrame(t + dt); const B = polar(refv, refv.videoWidth, refv.videoHeight, r0, r1);
      render(t); const C = polar(cv, cv.width, cv.height, r0, r1);
      render(t + dt); const D = polar(cv, cv.width, cv.height, r0, r1);
      out.push(t.toFixed(2) + ' ref ' + flowOf(A, B, r0, r1, dt).join(' / ') + '   gl ' + flowOf(C, D, r0, r1, dt).join(' / '));
    }
    return out.join('\n');
  }
  function clear() { const o = document.getElementById('cmpSheet'); if (o) o.remove(); }
  return { at, curves, profiles, sheet, crop, sheetCrop, fine, colours, fit, fit2, refProfile, flow, clear };
})();
