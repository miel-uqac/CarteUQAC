/* global fetch, DOMParser, Image, URL, Blob, document */
// Exécuté DANS une page de Chrome par scripts/colorier-plans.mjs (pas par Node).
// Expression de fonction asynchrone : (svgUrl, echelle, options) => { png, ... }
// 1. le SVG est dessiné sur un canvas ; les pixels clairs sont "ouverts", les traits sont des murs ;
// 2. l'extérieur est repéré en inondant depuis le bord ; les murs sont éventuellement refermés (dilatation) ;
// 3. chaque région fermée (pièce) reçoit une couleur de la palette, sans réutiliser celle d'une voisine ;
// 4. les couleurs sont étendues de quelques pixels sous les traits, puis l'image est renvoyée en PNG.
(async function colorize(svgUrl, S, opts) {
  const PALETTE = opts.palette.map(h => [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)]);
  const text = await (await fetch(svgUrl)).text();
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  const vbw = root.viewBox.baseVal.width, vbh = root.viewBox.baseVal.height;
  const W = Math.round(vbw * S), H = Math.round(vbh * S);
  const img = new Image(); img.src = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' })); await img.decode();
  const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data; const N = W * H;
  const light = new Uint8Array(N); const white = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const k = i * 4; const m = Math.min(d[k], d[k+1], d[k+2]); light[i] = m > opts.thr ? 1 : 0; white[i] = m > 240 ? 1 : 0; }
  // dilatation carrée de rayon r (séparable) : sert à refermer les trous des murs
  const dilate = (src, r) => { if (r <= 0) return src; const tmp = new Uint8Array(N), out = new Uint8Array(N);
    for (let y = 0; y < H; y++) { let last = -1e9; for (let x = 0; x < W; x++) { if (src[y*W+x]) last = x; if (x - last <= r) tmp[y*W+x] = 1; } last = 1e9; for (let x = W-1; x >= 0; x--) { if (src[y*W+x]) last = x; if (last - x <= r) tmp[y*W+x] = 1; } }
    for (let x = 0; x < W; x++) { let last = -1e9; for (let y = 0; y < H; y++) { if (tmp[y*W+x]) last = y; if (y - last <= r) out[y*W+x] = 1; } last = 1e9; for (let y = H-1; y >= 0; y--) { if (tmp[y*W+x]) last = y; if (last - y <= r) out[y*W+x] = 1; } }
    return out; };
  const wallRaw = new Uint8Array(N); for (let i = 0; i < N; i++) wallRaw[i] = light[i] ? 0 : 1;
  const wallD = dilate(wallRaw, opts.close);
  // extérieur : on inonde depuis le bord. Avec un fond gris (empreinte du bâtiment) on ne traverse que le blanc ;
  // sans fond, on traverse tout ce qui n'est pas mur (refermé par la dilatation)
  const passable = new Uint8Array(N); for (let i = 0; i < N; i++) passable[i] = opts.footprint ? white[i] : (wallD[i] ? 0 : 1);
  const ext = new Uint8Array(N); { const qq = new Int32Array(N); let h = 0, t = 0; const push = p => { if (passable[p] && !ext[p]) { ext[p] = 1; qq[t++] = p; } };
    for (let x = 0; x < W; x++) { push(x); push((H-1)*W+x); } for (let y = 0; y < H; y++) { push(y*W); push(y*W+W-1); }
    while (h < t) { const p = qq[h++]; const x = p % W, y = (p / W) | 0; if (x > 0) push(p-1); if (x < W-1) push(p+1); if (y > 0) push(p-W); if (y < H-1) push(p+W); } }
  const open = new Uint8Array(N); for (let i = 0; i < N; i++) open[i] = (!ext[i] && !wallD[i] && (opts.footprint ? light[i] && !white[i] || (light[i] && white[i] && !ext[i]) : 1)) ? 1 : 0;
  const label = new Int32Array(N); const areas = [0]; const touches = [false]; let n = 0; const q = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (!open[s] || label[s]) continue;
    n++; let head = 0, tail = 0; q[tail++] = s; label[s] = n; let area = 0, border = false;
    while (head < tail) {
      const p = q[head++]; area++; const x = p % W, y = (p / W) | 0;
      if (x === 0 || y === 0 || x === W-1 || y === H-1) border = true;
      if (x > 0 && open[p-1] && !label[p-1]) { label[p-1] = n; q[tail++] = p-1; }
      if (x < W-1 && open[p+1] && !label[p+1]) { label[p+1] = n; q[tail++] = p+1; }
      if (y > 0 && open[p-W] && !label[p-W]) { label[p-W] = n; q[tail++] = p-W; }
      if (y < H-1 && open[p+W] && !label[p+W]) { label[p+W] = n; q[tail++] = p+W; }
    }
    areas.push(area); touches.push(border);
  }
  const keep = new Uint8Array(n + 1); let kept = 0;
  for (let r = 1; r <= n; r++) if (!touches[r] && areas[r] >= opts.minArea && areas[r] <= N * opts.maxFrac) { keep[r] = 1; kept++; }
  // adjacency through thin walls
  const adj = new Map(); const link = (a, b) => { if (a === b || !keep[a] || !keep[b]) return; if (!adj.has(a)) adj.set(a, new Set()); if (!adj.has(b)) adj.set(b, new Set()); adj.get(a).add(b); adj.get(b).add(a); };
  const R = 4;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = label[y*W+x]; if (!a || !keep[a]) continue;
    for (let k = 1; k <= R; k++) {
      if (x+k < W) { const b = label[y*W+x+k]; if (b && b !== a) { link(a, b); break; } if (open[y*W+x+k] ) break; }
    }
    for (let k = 1; k <= R; k++) {
      if (y+k < H) { const b = label[(y+k)*W+x]; if (b && b !== a) { link(a, b); break; } if (open[(y+k)*W+x]) break; }
    }
  }
  const order = []; for (let r = 1; r <= n; r++) if (keep[r]) order.push(r); order.sort((a, b) => areas[b] - areas[a]);
  const color = new Int8Array(n + 1).fill(-1); const use = PALETTE.map(() => 0);
  for (const r of order) {
    const bad = new Set(); (adj.get(r) || []).forEach(m => { if (color[m] >= 0) bad.add(color[m]); });
    let best = -1; PALETTE.forEach((_, i) => { if (!bad.has(i) && (best < 0 || use[i] < use[best])) best = i; });
    if (best < 0) best = (r % PALETTE.length);
    color[r] = best; use[best]++;
  }
  const out = ctx.createImageData(W, H); const od = out.data; const set = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const r = label[i]; if (r && keep[r]) { const p = PALETTE[color[r]]; od[i*4] = p[0]; od[i*4+1] = p[1]; od[i*4+2] = p[2]; od[i*4+3] = 255; set[i] = 1; } }
  // les couleurs passent sous les traits : on dilate de 'grow' pixels dans les pixels non ouverts
  for (let pass = 0; pass < opts.grow; pass++) {
    const add = [];
    for (let y = 1; y < H-1; y++) for (let x = 1; x < W-1; x++) { const i = y*W+x; if (set[i] || open[i] || ext[i]) continue; const nb = set[i-1] ? i-1 : set[i+1] ? i+1 : set[i-W] ? i-W : set[i+W] ? i+W : -1; if (nb >= 0) add.push(i, nb); }
    for (let j = 0; j < add.length; j += 2) { const i = add[j], nb = add[j+1]; od[i*4] = od[nb*4]; od[i*4+1] = od[nb*4+1]; od[i*4+2] = od[nb*4+2]; od[i*4+3] = 255; set[i] = 1; }
  }
  ctx.putImageData(out, 0, 0);
  return { png: c.toDataURL('image/png'), W, H, vbw, vbh, regions: n, kept, uses: use, sizes: order.slice(0, 5).map(r => areas[r]) };
})
