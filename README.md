# Clone boot-up / mind transfer — real-time prototype

A WebGL2 rebuild of `videos/clone bootup/clone_bootup_edit` (10.625 s). It uses the same form-constant
formula field as [keeper_initiation](https://github.com/scifiplanes/keeper_initiation) (`applyFormula`).

## Run
```bash
python3 serve.py
```
Open http://localhost:8642. Use `serve.py` rather than plain `http.server`: it supports HTTP Range requests, which the browser needs to seek the reference video.

## Deploy
The site is static: `index.html` plus `assets/`. On Vercel, import the repo with the framework preset set to Other, no build command and the output directory left at the root. `serve.py` is only for local use.

## Controls
| Key | |
|---|---|
| Space | play / pause |
| D or ` | debug panel (scrub, beat jumps, looks, sliders, reference overlay) |
| L | Look A (video, with a subtle global dither: settings under GLOBAL DITHER in the debug panel) → B (keeper dither) → split |
| O | reference edit overlay: off → overlay → difference → PIP |
| R | replay |
| ← / → | step one frame, or 1 s with Shift |

URL params: `?t=5.2` (open paused at a time), `?play`, `?debug`, `?look=b|split`.

Every play and replay is a slightly different take: the points, the web's orientation and tightness, its ring proportions, weave (share of counter-wound points) and arm count (5 to 7), the sparks and the flash's shafts vary; beats, brightness and timing do not. `take variance ×` in the debug panel scales the shape differences (0 = every take alike, 1 = default, up to 3). `?seed=N` pins a take (as does unticking `randomise seed every replay` in the debug panel, which holds the current one), and `?seed=0` is the canonical one the parity harness measures.

## Where to tune
- **Timing**: the `TRACKS` table at the top of the script in `index.html`. Every beat is a keyframe list, and all visuals are a pure function of t.
- **Glow model**: the `bg`, `halo`, `seed` and `core` tracks are fitted to the edit's measured radial brightness, so change them with the harness below open.
- **Form constant**: keeper's formula, one dot per point: six arms sweeping out into one ring. The `FP` object sets arms, sweep, wobble and the mirrored share, or tune them live in the debug panel. Use COPY PARAMS JSON to save a tuned set.
- **Audio**: `assets/clone_bootup_audio.wav` is the mix (`Clone Death Acid_02.wav`, 12 s: it hard-cuts at ~10.37 s with the white-out, then a tail to ~11 s). The timeline locks to it. To swap it, replace the file, or drop an `.m4a`/`.mp3` with the same name. Without one, the timeline runs on its own clock.

## Checking parity with the edit
`dev/compare.js` samples the reference video and the live render at the same times and reports the differences. In the page's console:
```js
await fetch('dev/boot.js').then(r => r.text()).then(s => (0, eval)(s))
await CMP.curves(0, 10.5, 0.25)        // mean, background, core, grain and motion: reference/render per time
await CMP.profiles([5, 7, 9])          // radial brightness profiles
await CMP.sheet([3.5, 6.5, 9, 10.125], 2)   // side-by-side frames (click to dismiss)
await CMP.sheetCrop([5.25, 8.5], 0, 0, 0.14) // zoomed crops round a point, in H-units
await CMP.flow([4, 6, 8], 0.03, 0.14)       // rotation (deg/s) and outward flow (%/s) in a radial band; noisy once grain is heavy
```

## Files
- `dev/compare.js`, `dev/boot.js`: the parity harness
- `index.html`: the whole prototype (shaders inline)
- `assets/fonts.css`: Disket Mono and Frontier Exclave, copied from keeper_initiation
- `assets/reference.mp4`: the AE edit, used only for the debug overlay
