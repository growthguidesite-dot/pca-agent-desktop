# PC Control Loop Fix — 2026-12-13

User hukum: "to kar theek" (hamara control Stonic jaisa kyun nahi).
Stage: **sirf local code + tests. Push/deploy/release nahi hua** —
woh user ke bundled approval par hoga. Phase A ke exact-reason fixes
(mobile Stop, desktop history) bundle mein barqarar hain.

## Asal mein kya toota tha (saboot ke saath)

1. **Vision model purana tha, 404 wala masla asal tha.**
   Worker vision `gemini-2.5-flash` istemal kar raha tha, jabke usi
   file ke comment (worker/src/index.js:3683) mein likha hai ke live
   check mein ye model naye users ke liye 404 deta hai. Search ka
   model `gemini-3.5-flash-lite` par badal diya gaya tha, vision ka
   nahi. Yani screenshot verify asal mein girta tha.
2. **Observe wala hissa phenk diya jata tha.**
   `pc_agent.do_step` har action ke baad nayi UI list
   `result["screen"]` mein deta tha (backend/pc_agent.py:796), lekin
   bridge usay kahin parhta hi nahi tha. Click khaali jagah par lage
   tab bhi step "done" ban jata tha.
3. **Verify fail-open tha.**
   Vision na chale ya pakki tasdeeq na de to loop ruk jata aur plan
   ka dawa ("ho gaya") hi jawab ban jata tha. Wajah sirf event mein
   thi, jawab mein nahi.
4. **Vision hadd bohat kam thi:** ek job mein 4 tasveerein, rozana
   200. Replan ke 3 chakkar + locate mil kar hadd khatam kar dete
   thay, phir verify khamoshi se reh jata tha.
5. `use_existing_app` / `focus_app` / `open_vscode_folder` ke baad
   screen list wapas hi nahi aati thi (exclusion list mein thay).

Jo pehle se asal code mein tha (prompt nahi): element-first
click_text exact/word-boundary match, element na mile to UI dobara
parh kar retry, phir vision locate click, hassas label par approval,
replan hadd 3, Stop/takeover par foran rukna, password screen par
vision band.

## Kya theek kiya (local)

- **Worker vision model chain** (worker/src/index.js:4414): default
  `gemini-3.5-flash-lite` (wohi jo search par chalta hai), 404 par
  agla model, sab 404 hon to asal wajah ke saath Roman Urdu fail.
  Rozana hadd 200 → 600.
- **Har GUI step ke baad observe** (`_observe_after_gui`,
  backend/bridge.py:728): step ki wapas aayi screen parhi jati hai,
  na ho to `read_ui_list` se dobara; items, error jaisi cheez, ya
  "screen parhi nahi gayi" observation mein record aur event mein
  dikhta hai. Retry aur vision-click ke baad bhi observe hota hai.
- **Replan ko asal screen milti hai:** har step ke baad ki screen
  observation replan ke observation text mein jati hai, brain andaza
  nahi lagata.
- **Fail-open band:** GUI kaam ke baad vision tasdeeq na ho to jawab
  saaf kehta hai "steps chal gaye lekin tasdeeq nahi ho saki:
  <wajah>, 'ho gaya' nahi keh sakta" aur checkpoint clear nahi hota.
- Vision hadd ek job mein 4 → 16.
- `use_existing_app`/`focus_app`/`open_vscode_folder` ke baad bhi
  screen list wapas aati hai.

## Tests

- Backend **249/249 pass** (pehle 241; naye 8 behavior tests
  tests/test_control_loop.py mein: observe, re-read, unreadable
  screen, click-fail → retry → vision locate, Stop darmiyan mein,
  vision na chale to jhoota dawa nahi, vision done par verified,
  replan observation mein step screens).
- Worker **68/68 pass** (pehle 67; naya test: vision 404 par agla
  model, purana 2.5 default nahi, sab 404 par asal wajah).
- Purani regression coverage barqarar: VS Code reuse doosri copy
  nahi (test_vscode_folder), "Sen" se Send nahi, Pay bounds approval
  (test_phase0_security), existing app reuse (test_existing_app_control).

## Paid Computer Use (alag, paisa kharch nahi kiya)

Gemini Computer Use paid API hai, free tier nahi. Bina paisay wala
loop (element-first + vision verify) ab mukammal bandha hai. Paid
wala hissa tab lagega jab user approve kare: element/vision fail ho
to Computer Use fallback, pehle ek task ki asal cost nap kar.

## Abhi confirm nahi (user ke PC ka live test baqi)

- Asal Windows par click ki jagah, vision coordinates ki durustgi,
  multi-monitor/DPI — yahan test nahi ho sakta.
- Naya vision model Worker par deploy honay ke baad hi asal
  screenshot par chalega; abhi sirf code + mock tests hain.
- "Fixed" tab kaha jayega jab release ke baad user ke PC par
  checklist pass ho: VS Code reuse, folder, click fail recovery,
  gold/search, call par kaam, Stop/takeover.
