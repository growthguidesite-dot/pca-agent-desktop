# Avatar model slot — `dost.vrm` (abhi khaali hai)

User faisla 2026-12-15: anime style dost, VRoid raasta.

## Chuna gaya model

**Sakurada Fumiriya** (VRoid Project ka male sample).
Official VRoid FAQ ke mutabiq is model ka licence **CC0** hai:
"To the extent possible under law, pixiv Inc. has waived all copyright and
related or neighboring rights to this model."
Source: https://vroid.pixiv.help/hc/en-us/articles/360014788554-Sakurada-Fumiriya
CC0 list (base models, HairSample_Male/Female, β AvatarSample_1-4):
https://vroid.pixiv.help/hc/en-us/articles/4402614652569-Do-VRoid-Studio-s-sample-models-come-with-conditions-of-use

## Download kyun nahi hua (2026-12-15 ko check kiya)

Official VRoid Hub page:
https://hub.vroid.com/characters/6912965120285194650/models/2261505926203110716
Model `is_downloadable: true` hai, format VRM 0.0, lekin official download
endpoint (`POST /api/download_licenses`) baghair login ke
`401 signed in required` deta hai. Is liye file yahan nahi rakhi gayi aur
kisi third-party mirror se nahi uthayi gayi.

## File milne par

1. VRoid Hub par login karke upar wale official page se VRM download karo.
2. File ko is folder mein `dost.vrm` naam se rakho.
3. `tests/test_avatar_phase2.py` chalao — model ka size, triangles,
   expressions aur licence metadata report hoga.
4. Windows par live test: avatar dikhe, blink/idle natural, Low profile par
   fallback, call ke dauran app slow na ho.

Model remote UI bundle mein nahi jayega; installer ke saath bundled hoga.
File na ho ya load fail ho to Phase 1 fallback orb chalega, wajah stage par
saaf likhi ayegi.
