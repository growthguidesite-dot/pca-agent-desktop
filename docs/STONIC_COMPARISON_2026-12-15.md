# Stonic Architecture Study aur PC Agent Comparison — 2026-12-15

Ye study hai, implementation nahi. Existing interface modify nahi ki gayi.
Approval se pehle kuch implement nahi hoga.

## 1. Stonic asal mein kya hai (official site se verify)

Source: https://stonicai.com/ (15 Dec 2026 ko parha)

- **Central living core:** "Meet the mind you talk to. This is Stonic's living
  core: the character you talk to." Screenshot (v3.1.22) mein center mein
  roshni se bani female character hai, Memory, Skills, Character aur Setting
  us se wired hain, left par "Your world" panel, neeche Visual Hub, right par
  voice chat. Note: official screenshot mein character female hai aur
  particle/light style hai; hamara farq ye hoga ke center mein premium male
  holographic digital human hoga, particle orb nahi.
- **Chaar circuits:** Memory (tumhein yaad rakhta hai), Skills (PC par roz ke
  kaam), Character (assistant/mentor/best friend ya apna banaya hua),
  Settings (sunne, sochne, behave karne ka control).
- **Voice:** natural baat, push-to-talk ek key se har app mein, chhoti bar
  screen ke upar. Male ya female voice.
- **Your World:** roz ek dafa memory parh kar web search se teen picks aur
  summary. Random news nahi.
- **Stonic Remote:** phone se call, wohi character wohi awaaz, PC on ho to.
- **Qeemat:** Lifetime $79 ek dafa (3 PC), Cloud $19/$49 mahina. Mobile app
  ko paid plan chahiye.
- **Khud kehte hain:** ye experience hai, business automation tool nahi,
  long unattended tasks ke liye nahi.

### Jo official homepage par verify NAHI hua

- **Agent Town:** homepage par zikr nahi mila. Ek third-party listing
  (sigpik.com/tools/stonicai) kehti hai chaar resident agents desks, roles
  aur live status ke saath, aur ek Facebook video summary mein pixel-art
  office "AGENT TOWN" dikha. Ye official dawa nahi, is liye comparison mein
  isay "ghair-rasmi saboot" likha hai.
- **World Monitor:** homepage par "Your world" aur Visual Hub hai; 3D globe /
  2D map / hotspots wali tafseel ek third-party review
  (abdulqayyum.me/blog/stonic-ai-windows-ai-assistant) se hai, official page
  se verify nahi hui.

## 2. Hamaray paas kya hai (code se verify)

Backend routes `backend/bridge.py` mein maujood hain: `/api/memory`,
`/api/skills`, `/api/persona`, `/api/mood`, `/api/settings`, `/api/world`,
`/api/wishes`, `/api/conversation`, `/api/history`, `/api/jobs`,
`/api/command`, `/api/live`, `/api/remote`, `/api/system`, `/api/quota`.

| Stonic hissa | PC Agent mein | Halat sachai se |
|---|---|---|
| Central voice core | Gemini Live call, orb/avatar stage | Awaaz asal hai, lekin call tool kabhi kabhi invoke nahi hota tha; fix local hai, user live test baqi |
| Memory circuit | `/api/memory` + history database | Asal feature, auto-save design hai |
| Skills circuit | `/api/skills` | Asal endpoint aur UI hai |
| Character/Soul | `/api/persona` + `/api/mood` (5 dost moods) | Asal hai, dost lehja tay hai |
| Settings circuit | `/api/settings` | Kuch switches pehle fake niklay thay, audit mein darj |
| Your World | `/api/world` Meri Duniya + wishes + research | Asal hai lekin visual kamzor raha, user reject kar chuka |
| Agent Town | Kuch nahi | **Kami hai.** Background kaam hota hai lekin agents ki alag duniya/status board nahi |
| World Monitor | Research/search hai, globe/map nahi | **Kami hai** visual monitor ki surat mein |
| Remote phone | Mobile remote + pairing | Asal hai, mic/voice masail tareekh mein darj |
| PC automation | Python hands, approval, stop | Stonic se zyada gehra hai, lekin reliability user test mein kamzor sabit hui |
| Character look | Nova male model previews | Semi-realistic, photorealistic nahi |

**Dikhawa kya tha:** pichlay previews mein circuits sirf lines/boxes thay jo
asal panels se juray nahi thay. User ne sahi reject kiya. Naya layout mein
har circuit asal feature kholega warna hoga hi nahi.

## 3. Completely new layout proposal (approval ke baad)

Original PC Agent branding, Stonic ka asset/code copy nahi.

- **CENTER — Male AI Core:** premium realistic male holographic digital
  human (particle orb ki jagah). Voice-reactive: listening par tawajjo,
  thinking par halki violet pulse, speaking par asal Gemini Live playback
  analyser se munh. Koi chest rings, equalizer ya decorative lines nahi.
- **CHAAR CIRCUITS (functional):** Memory, Skills, Soul, Settings core ke
  gird chhotay nodes ki surat mein; click par asal panel khulta hai jo
  maujooda `/api/memory`, `/api/skills`, `/api/persona`+`/api/mood`,
  `/api/settings` se chalta hai. Node par asal count/status dikhega
  (maslan yaadon ki tadaad), fake number nahi.
- **LEFT — Agent Town (alag screen):** background kaam karnay walay agents
  ki asal status board: kaun sa kaam chal raha hai, research, wishes check,
  duniya ki khoj. Har agent asal job se juda, `/api/jobs` aur `/api/world`
  se data. Kaam na ho to khaali sach dikhega, nakli busy agents nahi.
- **WORLD MONITOR (alag screen):** Meri Duniya ka naya roop: roz ki teen
  picks, research sources, competitor/Gemini khabar. Globe/map sirf tab jab
  asal data ho, sajawat ke liye nahi.
- **RIGHT — Live conversation:** wohi ek guftagu, PC/Phone labels, approval
  card asal command ke saath, task progress aur Stop.
- **BOTTOM — Voice controls:** mic, call, stop, keyboard input,
  listening/speaking status. Call alag agent nahi, wohi dost usi chat mein.

## 4. Male model preview (alag, bina UI decorations)

- **Model:** VTubeMe Nova, adult male. Source:
  https://vtubeme.com/free-vrm-avatars
- **Licence:** CC BY 4.0, commercial use aur modification allowed, credit
  About mein lazmi. **Qeemat: free, $0.**
- **Asal file inspect:** 5.47 MB, 16,867 triangles, 66 morph targets,
  visemes aa/E/ih/oh/ou/PP/FF/TH/DD/kk/CH/SS/nn/RR, jawOpen, blink, brow,
  smile. Outfit meshes alag hain is liye kapray hide ho sakte hain.
- **Kai kyun nahi:** doosra male candidate Kai (49,799 tris, 118 shape keys,
  CC BY) official page ke mutabiq hair aur clothes body mesh ka hissa hain,
  alag hide nahi ho sakte, is liye kapray khatam karna mumkin nahi. Source:
  https://vtubeme.com/free-vrm-avatars/kai
- **Sach:** ye wohi Nova model hai jo ethereal preview mein tha, naya model
  nahi. Naya ye hai: bina kisi UI/status text ke sirf character, three-quarter
  cinematic framing, tang kandhay wali energy form. Chehra semi-realistic
  hai, photorealistic handsome nahi. Torso smooth energy form hai kyun ke
  free model mein kapron ke neeche asal jism nahi hota. Photorealistic
  chehra aur anatomical torso chahiye to paid ($24–$49 range pehle research)
  ya custom model lagega, purchase approval se hoga.

Preview: `screenshots/core-model-preview.png` (asal model ka software render,
is machine par headless WebGL band hai; animation aur asal awaaz lipsync
Windows live test se sabit hoga).

## 5. Approval ke baad ka step

1. Tum layout aur model direction approve karo.
2. Center core + chaar functional circuits asal endpoints se.
3. Agent Town aur World Monitor asal data ke saath.
4. Gemini Live lipsync wiring, states, Low fallback.
5. Automation/approval/stop regression test, Windows packaging.
6. Bundled release ka faisla alag se tumhara.
