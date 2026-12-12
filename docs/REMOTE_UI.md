# Remote UI — design app website/Worker se fetch kare

User ki khwahish (2026-12-13): dashboard ka design/UI app Worker se fetch
kare, taake sirf UI change par bara Windows build na chalana pare.

## Nateeja pehle

**Ho sakta hai, aur mehfooz tareeqa bhi hai — lekin pehli martaba ek
desktop release lazmi lagegi** (bootstrap). Us ke baad sirf UI/CSS/JS
tabdeeli Worker par publish hogi, app khud naya design le lega. Rust,
Python backend, nayi Tauri command ya installer ki tabdeeli par phir bhi
poora build lagega.

## Maujooda haalat (jo check kiya)

- Tauri v2 + WebView2, `frontendDist: ../src`, UI app ke andar band hai.
- UI files: `index.html` (~133 KB), `bridge.js` (~62 KB),
  `live-call.js`, `perf.js`, `fonts.css` — kul ~228 KB. Fonts ~1.1 MB,
  ye bundled hi rahenge (remote bundle mein nahi jayenge).
- CSP sakht hai: `script-src 'self' 'unsafe-inline'`,
  `connect-src http://127.0.0.1:* wss://generativelanguage.googleapis.com`.
  Yani aaj ki UI Worker se kuch fetch kar hi nahi sakti.
- Bridge token Rust `get_bridge_info` command se UI ko milta hai.
  Jo JS bhi app ke andar chalega, use token mil sakta hai. Is liye
  remote UI = utna hi bharosa jitna bundled UI par hai. **Signature hi
  asal darwaza hai.**
- Updater ke paas pehle se minisign keypair hai: public key
  `tauri.conf.json` mein, private key sirf GitHub secret mein.

## Chuna gaya tareeqa: signed bundle + Rust loader

Remote page ko seedha WebView mein kholna (window URL = Worker) **nahi**
karna: phir Worker compromise ya XSS seedha Tauri commands
(`get_bridge_info`, updater install) tak pohanch sakta hai.

Is ke bajaye:

1. **Publish:** `scripts/ui_bundle.py` `src/` ki UI files ka zip +
   `manifest.json` banata hai (version, har file ka SHA-256, bundle ka
   SHA-256, `min_app_version`, `min_backend_api`). Manifest par
   **minisign signature** lagti hai — wohi key jo updater ki hai,
   private key sirf CI/deploy secret mein, Worker par kabhi nahi.
2. **Host (ho gaya):** Worker endpoints deta hai:
   `GET /ui/manifest.json`, `GET /ui/manifest.json.sig`,
   `GET /ui/<version>/bundle.zip`, aur owner-authenticated
   `POST /ui/publish`. Storage maujooda D1 (`SYSTEM_DB`) ki lazily
   banne wali `ui_bundles` table hai — **naya binding nahi laga**.
   Worker sirf file deta hai, sign nahi kar sakta aur signature
   verify bhi nahi karta; woh app ka kaam hai.
3. **App (Rust):** start par aur har ~6 ghantay mein manifest check.
   Signature public key se verify, version maujooda se bara ho,
   `min_app_version`/`min_backend_api` poora ho — tab bundle download,
   har file ka hash verify, phir app-data cache mein atomic swap:
   `ui/current/`, purana `ui/previous/` mein.
4. **Load:** Rust custom protocol (`pcui://`) se cached files serve
   karta hai. CSP `self` waisi ki waisi rehti hai, Worker ka origin
   CSP mein add **nahi** hota — remote JS internet par kuch bhej hi
   nahi sakta, sirf local backend (127.0.0.1) aur Gemini Live.
5. **Fallback:** net band, manifest ghalat, hash mismatch, ya naya UI
   load par crash — har haal mein pehle `previous/`, warna **bundled
   UI** (jo installer mein hamesha rahegi). App kabhi khaali nahi khulega.
6. **Rollback/kill switch:** manifest mein `disabled: true` ya version
   peeche karne se app bundled/previous par wapas. Lekin rollback
   attack rokne ke liye app sab se bara dekha gaya version yaad rakhta
   hai; us se purana signed bundle bhi qabool nahi hoga (kill switch
   is se alag, woh bhi signed hoga).
7. **Indicator overlay kabhi remote nahi hoga.** Control wapas lene
   wali patti hamesha bundled rahegi.

## Threat model — imaandaar baat

- **Worker compromise ho jaye:** hamla-awar purana signed bundle ya
  kuch bhi nahi de sakta (DoS). Naya nakli UI **nahi** bhej sakta,
  kyunke signature ki private key Worker par hai hi nahi. App fallback
  par chala jayega.
- **Signing key leak ho jaye:** ye sab se bara khatra hai — phir nakli
  UI app ke andar chal sakta hai aur bridge token tak pohanch sakta
  hai. Yehi khatra aaj updater key ke saath bhi hai; key sirf CI
  secret mein rahe, kabhi repo/Worker/chat mein nahi.
- **Remote JS ka bharosa:** signed UI ko bundled UI jitna hi ikhtiyar
  hai (token, approval card, sab). Is liye UI publish bhi utni hi
  ehtiyaat se hoga jitni release hoti hai — tests pehle, phir publish.
- **Privacy:** manifest check se Worker ko sirf app version aur UI
  version pata chalega, koi user data nahi jayega.

## Kya phir bhi full build mangega

- Rust shell, Python backend, nayi Tauri command/permission, CSP
  tabdeeli, fonts, indicator overlay, installer/updater config.
- UI ko naye backend endpoint ki zaroorat ho to pehle backend release,
  phir `min_backend_api` barha kar UI publish.

## Marhalay

1. **Ho gaya:** manifest schema + `scripts/ui_bundle.py`
   (bundle banana, hash verify, mismatch par reject) + tests.
2. **Ho gaya (2026-12-13):** Worker endpoints + publish tooling.
   `POST /ui/publish` maujooda owner auth (`Authorization: Bearer`
   owner token) se bundle+manifest+signature `SYSTEM_DB.ui_bundles`
   mein rakhta hai; GET endpoints public hain. Publish par Worker
   check karta hai: schema, `ui_version` positive integer, bundle
   SHA-256 manifest se match, size ≤ 2 MB, files whitelist exactly
   `index.html, bridge.js, live-call.js, perf.js, fonts.css`
   (manifest mein bhi aur zip ke andar bhi), `indicator.html` mana.
   Saaray version mehfooz rehte hain; manifest sab se naya serve
   hota hai — **disabled (kill switch) bhi**, warna app ko kill
   switch nazar hi nahi aayega. Disabled version ka bundle serve
   nahi hota (404), puranay version ka bundle rollback ke liye apni
   URL par milta rehta hai. Wohi version badlay content ke saath ya
   peeche wala version publish karna 409 hai (bundle URL immutable
   cache hota hai); wohi content dobara publish idempotent hai.
   Manifest/sig `cache-control: no-cache`, bundle
   `public, max-age=31536000, immutable`. Kuch publish na ho to
   teeno GET 404 JSON dete hain.
3. **Bootstrap desktop release (ek martaba, user approval se, baqi):**
   Rust loader + custom protocol + cache/fallback + minisign verify
   (chhoti `minisign-verify` dependency) + download ke liye halki
   HTTP dependency. Windows par asal test lazmi. **Is ke baghair
   publish ki gayi UI app tak nahi pohanchti** — endpoints tayyar
   hain, app abhi bundled UI hi chalata hai.
4. Us ke baad UI change = tests → bundle → sign → publish. Bara build
   nahi.

## Publish ka tareeqa

Signature manifest file ke **exact bytes** par lagti hai; script wohi
bytes `manifest_text` mein bhejta hai aur Worker wohi store/serve
karta hai, taake app ka signature verify byte-for-byte ho sakay.

CI/deploy machine par (secrets sirf env mein, kabhi code/chat mein
nahi):

```
# tareeqa A: signing key env mein hai, script khud sign karta hai
#   env: TAURI_SIGNING_PRIVATE_KEY (+ password env agar hai)
#        PC_AGENT_OWNER_TOKEN
python scripts/ui_bundle.py publish --version <naya bara number>

# tareeqa B: pehle build, phir sign, phir pre-signed publish.
# Build aur publish ke flags (--version/--min-app) ek jaisay hon,
# warna signature manifest se match nahi karegi. Bundle reproducible
# hai, is liye wohi flags = wohi manifest bytes.
python scripts/ui_bundle.py build --version <n>
npx tauri signer sign dist-ui/manifest.json
python scripts/ui_bundle.py publish --version <n> --sig-file dist-ui/manifest.json.sig

# sirf check, Worker par kuch nahi jata:
python scripts/ui_bundle.py publish --version <n> --sig-file <sig> --dry-run

# kill switch (naya bara version, disabled manifest):
python scripts/ui_bundle.py publish --version <n+1> --disabled --sig-file <sig>
```

`--min-app` default `0.2.3` hai. Worker URL default maujooda Worker
hai, `--worker-url` ya env `PC_AGENT_WORKER_URL` se badal sakta hai;
https lazmi hai (localhost test ke ilawa) taake owner token mehfooz
rahe. Token aur signing key kabhi print nahi hotay.

## Aindah UI update ke qadam (bootstrap ke baad)

1. UI change + tests (worker tests, python tests, UI check).
2. `ui_version` pichlay se bara rakho, publish karo (upar wala tareeqa).
3. App agli manifest check (~6 ghantay ya start) par naya UI le lega.
4. Kharabi nikle to foran kill switch publish karo (bara version,
   `--disabled`, signed); app bundled/previous par wapas. Theek UI
   phir us se bhi baray version se publish hogi — version kabhi
   peeche nahi jata.

## Haddain (imaandaar baat)

- Worker signature **verify nahi karta** (public key se verify app
  karega). Ghalat signature publish ho jaye to app us UI ko reject
  kar dega; nuqsan sirf ye ke naya UI nahi milega.
- Bundle D1 row mein base64 text hai. Cap 2 MB hai lekin D1 ki row
  size hadd ki wajah se asal usable size us se kam ho sakta hai;
  maujooda bundle ~58 KB hai, bohat gunjaish hai. Bundle kabhi
  ~750 KB se bara ho to chunking ya R2 lagega.
- Har file ka hash Worker publish par nahi kholta (zip decompress
  nahi karta); bundle hash + zip entry naam check hotay hain, har
  file ka hash app extract par verify karega.

## Rollback ka usool

Naya UI kharab nikle to signed kill-switch manifest publish karo; app
agli check par bundled/previous UI par wapas aa jayega. User ko kuch
install nahi karna parega.
