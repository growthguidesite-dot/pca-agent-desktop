# Vendored 3D libraries (Phase 2, 2026-12-15)

CDN nahi: ye files installer ke saath local bundled hain, offline chalti hain.
Remote UI bundle mein ye NAHI jateen (bara signed bundle na bane); purani app
par remote UI aye to avatar3d module fail hoga aur Phase 1 fallback orb
chalega, app crash nahi hogi.

| Library | Version (pinned) | Licence | Source |
|---|---|---|---|
| three | 0.180.0 | MIT (`LICENSE.three.txt`) | npm `three@0.180.0` tarball |
| @pixiv/three-vrm | 3.6.1 | MIT (`LICENSE.three-vrm.txt`) | npm `@pixiv/three-vrm@3.6.1` tarball |

Files: `three.module.min.js`, `three.core.min.js`,
`addons/loaders/GLTFLoader.js`, `addons/utils/BufferGeometryUtils.js`,
`addons/utils/SkeletonUtils.js`, `three-vrm.module.min.js`.
Kul size takreeban 1.1 MB (installer par itna hi izafa, model alag).

Update karna ho to dono versions ek saath pin karke yahan aur
`tests/test_avatar_phase2.py` ke hashes badlo, phir asal model ke saath
Windows par live test karo.
