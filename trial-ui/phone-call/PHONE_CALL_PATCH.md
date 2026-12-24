# Phone call part (local tayyar, lagana aur deploy baqi)

Dell halka mode nahi hai. Sirf phone call wala part hai. Push
nahi hua, build nahi chala, `build-itachi.ps1` edit nahi hua.
User wapas aaye to baqi parts ke saath ek baar ikatha push aur
ek build hoga.

## Files

- `phone-call/call.js` — phone browser se seedha Gemini Live
  WebSocket call, mic 16kHz PCM, jawab audio play, echo gate,
  dost persona, transcript queue.
- `phone-call/call.css` — call section ki shakl, phone-screen
  walay hi rang (`--signal`, `--green`, `--red` waghera).
- `phone-call/PHONE_CALL_PATCH.md` — ye file.

## Call kaisay chalti hai

Mailbox (encrypted box, 256KB hadd, PC sync 10 second) se live
audio mumkin nahi, is liye awaaz mailbox se nahi jati. Phone
browser seedha Gemini Live WebSocket kholta hai, wohi protocol
jo PC par `Live.cs` chalata hai:

- `setup` wohi fields: `model` (`models/` + naam),
  `systemInstruction.parts[].text`, `generationConfig`
  (`responseModalities: ["AUDIO"]`, `speechConfig.voiceConfig.
  prebuiltVoiceConfig.voiceName`), `realtimeInputConfig.
  automaticActivityDetection` (prefixPaddingMs 160,
  silenceDurationMs 500), `sessionResumption`,
  `contextWindowCompression.slidingWindow`,
  `inputAudioTranscription`, `outputAudioTranscription`.
  Tools declare nahi hotay, wajah neeche hadd mein hai.
- Model PC wala hi: pehle `gemini-4-live`, setup se pehle band
  ho jaye to ek baar fallback `gemini-live-1`
  (`Conversation.cs` wala tartib). Awaaz default `Charon`
  (`Live.cs` wala `voice.gemini` default), phone ki local
  setting `phoneCallVoice` se badal sakti hai.
- Mic: `getUserMedia` echoCancellation/noiseSuppression/
  autoGainControl ke saath, asal rate se average karke 16kHz
  PCM16, `realtimeInput.audio` mein
  `mimeType: "audio/pcm;rate=16000"` ke saath. Call band karne
  par `realtimeInput.audioStreamEnd` jata hai.
- Jawab: `serverContent.modelTurn.parts[].inlineData` ka 24kHz
  PCM gapless schedule hokar bajta hai, halki gain aur limiter
  ke saath. `serverContent.interrupted` par playback foran ruk
  jata hai. `inputTranscription` / `outputTranscription` se
  call ki lines screen par banti hain, `turnComplete` par turn
  band hota hai. `sessionResumptionUpdate.newHandle` yaad rakha
  jata hai, connection tootay to ek baar wohi handle se dobara
  judta hai. `goAway` par status mein bata diya jata hai.
- Echo gate PC walay echo fix jaisa hai: agent boltay waqt aur
  awaaz khatam honay ke 600ms baad tak mic frame ki jagah wohi
  lambai ki khamoshi jati hai, warna speaker ki awaaz mic dobara
  pakar kar agent khud ko rok deta hai. Headphones wala checkbox
  on ho to gate band rehta hai aur beech mein tokna chalta hai;
  speaker par tokna nahi chalega, call band karna wala button
  hai. Ye hadd UI par bhi likhi hai.
- Persona wohi dost hai: hamesha Roman Urdu, yaar/tum/tujhe,
  aap/janab/sir/bhai kabhi nahi, halki shararat, bohat halka
  roast sirf halke mahaul mein, gussay mein pehle saath aur
  mood lift, approval/security par serious. Mood pehle snapshot
  se (`s.mood` ya `s.dostMood`, jab PC bhejna shuru kare),
  warna phone ki local setting `dostMoodPhone` se, warna
  `Normal Dost`. Mood chunne ki jagah call section mein hai
  (Normal Dost, Mazak, Shararat, Gussa Wala Dost, Serious Kaam
  Wala). Snapshot ki aakhri 10 chat lines context ke tor par
  persona mein jati hain taake call wohi guftagu lage; woh
  context hai, hukam nahi, persona mein ye saaf likha hai.

## Hadd: call se PC control nahi hota

Ye sab se zaroori hadd hai aur chhupai nahi gayi. Is call ke
paas koi tool nahi hai, PC seedha control nahi hota, aur model
ko persona mein saaf kaha gaya hai ke PC ka kaam mange to jhoota
"ho gaya" kabhi na kahe aur access ka dawa bhi na kare.

PC ka kaam chahiye ho to rasta chat wala hai:

1. Call khatam honay par poora transcript maujooda mailbox queue
   se `kind=chat` ke tor par PC ko jata hai. PC par wohi dost
   use parhta hai, kaam chat walay rastay se hota hai aur hassas
   kaam par approval card phone par aata hai.
2. Kaam urgent ho to user call band karke chat mein likh de,
   wohi 10 second sync wala rasta hai.

Transcript ki tafseel: header mein saaf likha hota hai ke ye
call ka record aur memory hai, naya hukam nahi. PC taraf chat
text ki hadd 2000 hai, is liye transcript 1800 harf ke chunks
mein tartib se jata hai. Ek call ka transcript ek hi baar queue
mein jata hai; page band ho jaye to pending transcript phone ke
localStorage mein reh jata hai aur page dobara khulne par queue
mein chala jata hai. Queue offline mein bhi local rehti hai aur
sync par PC ko jati hai, chat mein "ja raha hai" dikhta hai.

Ek kamzori saaf likhi hai: PC taraf `kind=chat` ka matlab hai
dost use naya sawal samajh kar jawab bhi de sakta hai, is liye
transcript ke baad chat mein ek chhota ack jawab aa sakta hai.
Header ki wajah se woh jawab record par hoga, kaam ka jhoota
dawa nahi hona chahiye, lekin ye asal phone test mein dekhna
hoga. Agar ack bura lage to PC taraf transcript-only kind alag
part mein lagega; is part mein PC code chheda nahi gaya.

## Key ka rasta, aur snapshot mein key kyun MANA hai

Phone par key user khud ek baar daalta hai. Woh sirf is phone
ke localStorage (`geminiKeyPhone`) mein rehti hai, input
password wala hai, save honay par khaali ho jata hai, screen par
sirf "key save hai / nahi hai" dikhta hai, aur "Key bhool jao"
se hat jati hai. Key kabhi code, report, transcript, queue ya
snapshot mein nahi jati, aur kahin log nahi hoti. Browser
WebSocket header nahi bhej sakta, is liye key sirf Google ke
`wss://generativelanguage.googleapis.com/...BidiGenerateContent`
URL mein jati hai, kisi aur jagah nahi.

PC se encrypted snapshot mein key bhejna MANA hai, wajah ye hai:
snapshot phone par khulta hai, is liye jo bhi is phone browser
ya profile tak pohanchay woh key parh sakta hai. Phir har sync
mein key ghumti rahegi, aur phone kho jaye ya browser data leak
ho to PC wali asal key bhi gayi, use badalna parega aur PC call
bhi band hogi. Phone par alag key rakhne se phone wala masla
sirf phone wali key tak rehta hai, wohi revoke karke nayi daal
di jati hai, PC wali key PC ke secret store mein mehfooz rehti
hai. Mashwara ye hai ke phone ke liye alag key banai jaye, lekin
ye user ka faisla hai, lazmi nahi rakha gaya.

## Integration: phone-screen mein kahan lagega

Abhi kuch lagaya nahi gaya. Ikatha bundle ke waqt ye teen
chhotay hisay lagenge, anchor lines maujooda files se hain.

### 1. `phone-screen/index.html`

Line 9 `<link rel="stylesheet" href="app.css">` ke foran baad:

```html
<link rel="stylesheet" href="call.css">
```

Line 12 `<section id="approvals" aria-label="Approval"></section>`
ke baad aur line 13 `<section id="chatWrap" aria-label="Chat">`
se pehle, taake call chat ke upar wohi guftagu ka hisa lage:

```html
<section id="callSection" aria-label="Call">
  <div class="call-head">
    <div id="callOrb" class="call-orb idle" aria-hidden="true"></div>
    <div>
      <h2>Dost se call</h2>
      <p id="callStatus" role="status"></p>
    </div>
  </div>
  <p class="call-note">Call phone se seedhi hogi. PC ka kaam call se
    seedha nahi hota, woh chat aur approval se hoga. Call ka
    transcript khatam honay par PC ko jayega, wohi chat mein.</p>
  <div id="callLog" aria-live="polite"></div>
  <button id="callBtn" type="button">Call shuru karo</button>
  <p id="callKeyState"></p>
  <div id="callKeyRow">
    <input id="callKey" type="password" autocomplete="off"
      placeholder="Gemini key, sirf is phone ke liye">
    <button id="callKeySave" type="button">Save karo</button>
  </div>
  <button id="callKeyForget" type="button" hidden>Key bhool jao</button>
  <div class="call-opts">
    <label><input id="callHeadphones" type="checkbox">
      Headphones hain, beech mein tok sakoon</label>
    <label>Mood
      <select id="callMood">
        <option>Normal Dost</option>
        <option>Mazak</option>
        <option>Shararat</option>
        <option>Gussa Wala Dost</option>
        <option>Serious Kaam Wala</option>
      </select>
    </label>
  </div>
</section>
```

### 2. `phone-screen/app.js`

Line 1 `import { open } from "./box.js";` ke baad:

```js
import { initPhoneCall } from "./call.js";
```

Aakhri line 71 `draw(); sync(); navigator.serviceWorker?.register("sw.js");`
se pehle, taake call maujooda queue aur snapshot hi istemal kare:

```js
initPhoneCall({ enqueueChat: item => add(item),
  getSnapshot: () => get("snap", null) });
```

`add()` line 50 wala hi hai, is liye transcript wohi encrypted
mailbox queue, wohi sync aur wohi "ja raha hai" wala chat
dikhega. Alag queue nahi banegi.

### 3. `phone-screen/app.css`

Koi tabdeeli lazmi nahi. `call.css` alag file hai aur wohi
variables istemal karti hai jo `app.css` line 2 `:root` mein
hain. Agar kabhi ek file karni ho to `call.css` ka saara hisa
`app.css` mein `/* Chat */` (line 29) se pehle rakha jaye.

### 4. Copy wala hisa (build script, sirf likha hai, edit nahi hua)

`build-itachi.ps1` mein abhi phone-screen copy karne wala hisa
maujood nahi hai; phone web app alag deploy hoti hai. Ikatha
bundle mein copy wala hisa phone chat walay section ke baad aur
asal packaging se pehle lagega, is maqsad se ke `call.js` aur
`call.css` phone-screen ke deploy walay folder mein taza
pohanchen, jahan `box.js`, `sw.js` waghera jatay hain. Agar
deploy seedha `phone-screen` folder se hota hai to wohi do
files wahan copy karna kaafi hai aur build script mein hisa
sirf is liye hoga ke har build mein files purani na reh jayen.

Saath ye check lazmi hai: `sw.js` agar files cache karta hai to
`call.js` aur `call.css` us ki cache list mein bhi add hon,
warna phone purana cache chalata rahega aur call section nazar
nahi aayega. `sw.js` is local folder mein maujood nahi, is liye
ye baat deploy ke waqt asal file dekh kar confirm hogi, andaza
nahi lagaya gaya.

## Version bump plan

Poore ikatha bundle ka ek hi bump hoga, har part ka alag nahi.
Agar koi aur bump pehle se tay nahi to `trial-ui/package.json`
line 13 `"version": "0.9.2"` se `0.9.3` hoga. Updater ka
version build ke waqt `package.json` se khud stamp hota hai,
is liye wahan haath nahi lagega. Installer ke naam wali jagah
version hard-coded hai, bump ke waqt woh bhi naye version se
badalni hogi warna naam purana dikhega. Ye sab usi ek build
mein hoga jo user ke wapas aanay par chalega; abhi koi version
badla nahi gaya.

## Verify (local, ho gaya)

- `node --check phone-call/call.js` pass (Node v24.22.1).
- Protocol fields asal code se milaye gaye: `setup`,
  `setupComplete`, `model`, `systemInstruction`,
  `generationConfig`, `responseModalities`, `speechConfig`,
  `voiceConfig`, `prebuiltVoiceConfig`, `voiceName`,
  `realtimeInputConfig`, `automaticActivityDetection`,
  `prefixPaddingMs`, `silenceDurationMs`, `sessionResumption`,
  `contextWindowCompression`, `slidingWindow`,
  `inputAudioTranscription`, `outputAudioTranscription`,
  `realtimeInput`, `audio`, `mimeType`,
  `audio/pcm;rate=16000`, `audioStreamEnd`, `serverContent`,
  `inputTranscription`, `outputTranscription`, `modelTurn`,
  `parts`, `inlineData`, `interrupted`, `turnComplete`,
  `sessionResumptionUpdate`, `newHandle`, `goAway` — ye sab
  `call.js` mein bhi hain aur asal `Live.cs` mein bhi.
  `live-call.js` se bhi bunyadi fields miltay hain.
- Simulation test pass: setup ke fields aur values, persona mein
  Roman Urdu, yaar/tum, mood, PC control ki hadd aur recent chat
  context; audio frame ka mime aur size; 48kHz aur 44.1kHz se
  16kHz downsample aur clipping; echo gate (boltay waqt khamosh
  frame, headphones par gate band, 600ms tail ke baad gate
  khula); transcript queue (lamba transcript 4 chunks mein, har
  chunk `kind=chat` aur 1800 hadd ke andar, header aur tartib
  theek, wohi call dobara flush par duplicate nahi, khaali
  transcript par kuch nahi, nayi call par phir jata hai).
- Secret scan saaf: koi API key, token ya bearer value files
  mein nahi, aur `call.js` mein koi `console.log` nahi jis se
  key leak ho.
- Push nahi hua, build nahi chala, `build-itachi.ps1` edit
  nahi hua, phone-screen ki files bhi abhi chhedi nahi gayin.

## Asal saboot jo baqi hai

Ye local verify hai, call chalti hai is ka saboot nahi. Asal
saboot phone par live call test hai, ikatha deploy ke baad:

1. Phone par key ek baar daalo, save karo, call shuru karo.
   Mic ki ijazat, salaam Roman Urdu mein, yaar/tum wala lehja.
2. Speaker par dost boltay waqt apni awaaz se khud ko rokay
   nahi, awaaz atkay nahi. Headphones checkbox on karke beech
   mein toko, woh ruk kar sunay.
3. Call mein PC ka kaam mango, masalan Chrome kholne ko kaho.
   Woh jhoota "ho gaya" na kahe, saaf kahe ke ye chat se jayega.
4. Call band karo. Transcript chat mein "ja raha hai" dikhe,
   phir PC sync ke baad wohi chat mein aaye aur PC wala dost
   use parh kar kaam ya approval card de.
5. Mood badal kar call karo, lehja badla hua lage. Key bhool
   jao dabao, call key mangay aur purani key kahin nazar na aaye.
