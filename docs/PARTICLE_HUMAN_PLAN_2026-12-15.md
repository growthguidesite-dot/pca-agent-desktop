# Male Particle Digital Human — independent build (2026-12-15)

Status: LOCAL preview only. Main app integration needs user approval.
Approved solid-character local build untouched. Inspiration only from Stonic's
publicly visible particle avatar concept; original implementation, no
proprietary code claimed.

## Model document (inspected actual file)
- Model: VTubeMe Nova, adult male. Source https://vtubeme.com/free-vrm-avatars
- Licence: CC BY 4.0, commercial use/modification/redistribution allowed,
  credit required in About if shipped. Price: free ($0).
- File: `src/assets/avatar/nova.glb`, GLB, 5,467,216 bytes.
- Geometry: 10 meshes, 16,867 triangles total; head 3,190, body 2,232,
  outfit_top 4,629, outfit_bottom 3,358, shoes 2,098 (excluded, below waist).
- Skeleton: 1 skin, 73 joints (Hips/Spine/Neck/Head, shoulders, arms,
  forearms, hands with fingers).
- Blendshapes: head 66 morph targets incl. visemes aa E ih oh ou PP FF TH DD
  kk CH SS nn RR sil, jawOpen, eyeBlink L/R, brow, smile; eyelashes 33;
  teeth-lower 19.
- Textures: 23 embedded images (JPEG/PNG). Hair/beard are texture on the head
  mesh, not separate geometry — particle hair detail is therefore limited.

## Clothing decision
Outfit meshes ARE sampled (shoulders/chest/arms silhouette stays anatomical;
body under clothes is only a stub). Particles carry no clothing colour or
texture, so no T-shirt/sweater is recognizable — only the human silhouette.
outfit_bottom below y=0.86 and shoes are excluded; waist dissolves.

## New files (independent, not wired into main app)
- `src/particle-human.js` — ParticleHuman engine: area-weighted mesh surface
  sampling, region density (head x6, eyes x4, lashes x6, body x1, outfit
  x0.85), attributes position/normal/skinIndex/skinWeight/blinkDelta/
  jawDelta/size/seed/region, GPU BufferGeometry + ShaderMaterial GLSL
  (skinning in vertex shader via bone matrix uniforms, fresnel glow, soft
  circular points, cyan/blue/white/violet palette, waist dissolve),
  states idle/listening/thinking/speaking, blink + jaw morph deltas applied
  to particle positions, dispose().
- `preview/particle-human.html` — animated preview, states cycle, quality
  via ?q=low|balanced|high. Speaking jaw is a preview parameter only.
- `preview/render-particle-human.py` — software renders of previews A/B/C
  using the same sampling algorithm (headless WebGL blocked on this machine).

## Quality targets
Low 20,000 / Balanced 50,000 / High 90,000 particles. NOT benchmarked on the
Dell Latitude 5300 yet — no performance claim until Windows live test.

## Integration steps after approval (exact repo paths)
1. `src/app.html` / `src/app.js`: mount ParticleHuman in center stage as an
   alternative to `src/avatar-holo3d.js`, behind a settings toggle.
2. `src/live-call.js`: feed existing `playAnalyser` amplitude into
   `human.update(t, jaw)` — amplitude-driven approximation, NOT phoneme
   timing; interruption already clears playback so jaw closes.
3. `src/bridge.js` `setAgentState` -> `human.setState(...)`.
4. `src/perf.js`: map High/Balanced/Low to particle counts, Low fallback orb.
5. `scripts/ui_bundle.py`: add `particle-human.js` to UI_FILES + test.
6. Tests + Windows live test (smoothness, mic, lipsync, heat) before release.

## Known limitations (honest)
- Face features (eyes/nose/lips) are present but soft at full upper-body
  framing; beard boundary shows as a brighter oval. Closer framing or a
  higher-detail/paid model would sharpen the face.
- Hair is texture-only on this model, so hairline reads as silhouette.
- Software-rendered previews; real GPU look/smoothness unproven until the
  animated preview runs on the user's Windows PC.
