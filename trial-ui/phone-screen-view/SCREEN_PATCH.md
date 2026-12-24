# Phone screen part (local tayyar, lagana aur deploy baqi)

Dell halka mode nahi hai. Sirf phone par PC screen ki tasveer
wala part hai. Push nahi hua, build nahi chala,
`build-itachi.ps1` edit nahi hua, asal `Phone.cs` edit nahi
hua. User wapas aaye to baqi parts ke saath ek baar ikatha push
aur ek build hoga.

**Saaf hadd pehle:** ye smooth live video nahi hai. Mailbox
encrypted hai, PC sync 10 second par hai aur snapshot ki hadd
256KB hai, is liye live video is rastay se mumkin nahi. Ye
pehla marhala hai: phone se "Screen dikhao" mango, PC usi waqt
ek tasveer lekar bhej de, phone par taaza waqt ke saath dikhe.
Har nayi tasveer ke liye dobara mangna hoga, 10-20 second lag
sakte hain.

## Files

- `phone-screen-view/screen.js` — tasveer wala section: button,
  mang ki halat, canvas par tasveer, taaza/purani ka nishan,
  hadd se bari ya kharab tasveer par inkaar.
- `phone-screen-view/screen.css` — section ki shakl,
  phone-screen walay hi rang (`--signal`, `--amber`, `--green`
  waghera).
- `phone-screen-view/SCREEN_PATCH.md` — ye file.

## Rasta kaisay chalta hai

1. Phone par "Screen dikhao" dabta hai, maujooda encrypted
   queue se `kind=screen` PC ko jata hai. Alag queue nahi.
2. PC sync (10 second) par mang parhta hai, Guardian ke rastay
   se screenshot leta hai, chhota JPEG bana kar wohi encrypted
   snapshot ke `screen` field mein bhejta hai. Server kuch nahi
   parh sakta, wohi `Seal` box hai jo chat/approval ka hai.
3. Phone aglay sync par tasveer dikhata hai: "Taaza tasveer"
   nishan aur waqt ke saath. 90 second se purani ho to amber
   "Purani tasveer hai" nishan aur tasveer halki dhundli.
   10 minute se purani tasveer dikhayi hi nahi jati.
4. PC taraf tasveer 3 minute baad snapshot se khud hat jati
   hai, taake mailbox mein pari na rahe aur har sync mein
   dobara na jaye. Phone par mang ka jawab 60 second na aaye
   to button dobara khul jata hai.

Screenshot sirf phone ke mangne par banta hai, khud bakhud
kabhi nahi. PC par koi file nahi rakhi jati: aarzi PNG temp
folder mein banti hai aur JPEG bante hi delete ho jati hai.
`Pictures/Screenshots` mein save karna Daily walay screenshot
ka kaam hai, phone screen ka nahi.

## Asal code mein kya maujood hai, kya nahi

Saboot asal ITACHI code se liya gaya hai, andaza nahi lagaya:

- Screenshot ka asal tareeqa `Ocr.Save(path)` hai
  (`src/Itachi.Hands/Eyes.cs`, `public static class Ocr`).
  Ye main screen ki PNG file banata hai, `GetSystemMetrics(0/1)`
  se, yani sirf primary monitor. File `CreateNew` se banti
  hai, purani file kabhi replace nahi hoti. Daily ka
  screenshot case (`src/Itachi.Service/Daily.cs`) yehi chalata
  hai: capability `screen.save`, file
  `Pictures/Screenshots/Screenshot ... .png`, aur kamyabi ki
  jaanch file size 1000 bytes se zyada.
- Guardian mein `screen.save` capability pehle se hai
  (`src/Itachi.Core/Guardian/Guardian.cs`):
  `new("screen.save", Risk.Reversible, "save a screenshot")`.
  `screen.read` bhi hai lekin woh current window parhne ke
  liye hai, tasveer bhejne ke liye `screen.save` hi sahi hai
  kyunke Daily wala screenshot bhi yehi istemal karta hai.
- **Kami, saaf:** repo mein JPEG banane ya tasveer chhota
  karne ka koi tayyar helper nahi hai. `Ocr.Grab` private hai
  aur sirf PNG encoder (`BitmapEncoder.PngEncoderId`) istemal
  hua hai. Neeche wala patch wohi `Windows.Graphics.Imaging`
  khandan istemal karke naya JPEG code likhta hai
  (`JpegEncoderId`, `BitmapTransform` se resize,
  `ImageQuality` property). Ye naya code hai, asal repo ka
  hissa nahi, aur is ka asal saboot Windows build aur live
  test par hoga. Agar build par koi API naam ghalat nikla to
  wohi jagah theek hogi, rasta yehi rahega.
- **Kami, saaf:** protected ya elevated window pehchanne ka
  koi API repo mein nahi hai (display affinity, elevation,
  secure desktop ki jaanch kahin nahi mili). Is liye patch
  pehchan ka jhoota dawa nahi karta. Lock screen, UAC prompt
  ya protected (DRM) window par tasveer kaali/khaali aa sakti
  hai. Is par do hifazatein hain: PNG 1000 bytes ya us se
  chhoti ho to saaf inkaar note jata hai, aur JPEG bohat
  chhota (3000 bytes se kam) ho to tasveer ke saath note jata
  hai ke tasveer khaali/kaali lagti hai, lock ya protected
  screen ho sakti hai. Elevated window aam tor par composited
  desktop mein dikhti hai, lekin ye live test mein confirm
  hoga. Samne wali app ka sirf naam note mein jata hai
  (`Desk.Front()?.App`), window ka title nahi bheja jata.
- Worker ki hadd asal hai: `cloud/worker.js` mein
  `const LIMIT = 256 * 1024`, poori request body is se bari
  ho to radd. Aur usi worker ki CSP mein `img-src 'self'`
  hai, yani data-URI wali `<img>` tasveer phone par block ho
  jayegi. Isi liye `screen.js` tasveer canvas par banata hai
  (Blob se `createImageBitmap`), worker badalna nahi parta.

## Size hisaab (256KB hadd ke andar)

Tasveer do dafa base64 hoti hai, ye sab se zaroori hisaab hai:

1. JPEG bytes JSON ke andar base64: size × 4/3 (+33%).
2. Poora snapshot JSON encrypt hokar box mein base64url:
   dobara × 4/3, saath iv 12 + tag 16 bytes.
3. Upar `{"seq":...,"box":"..."}` ka dhacha, takreeban 30 harf.

Simulation se napay hue number (`snapshotBodySize` function,
`screen.js` mein hai taake dobara nap sakay):

| JPEG | Baqi snapshot JSON | Kul body | 262144 hadd |
|---|---|---|---|
| 60000 | 20000 | 133510 | andar |
| 90000 | 20000 | 186842 | andar |
| 90000 | 60000 | 240174 | andar |
| 90000 | 70000 | 253510 | andar |
| 90000 | 80000 | 266842 | **bahir** |
| 150000 | 0 | 266842 | **bahir** |

Isi liye PC taraf sakht cap hai: **JPEG 90000 bytes se bara
kabhi nahi jata.** Pehle 960px wide quality 60, bari ho to
800px/55, phir 640px/50, phir 480px/45. Aakhri bhi cap se
bari ho to tasveer nahi jati, wajah ka note jata hai. 960px
par aam desktop ka JPEG kitna banta hai ye andaza hai, asal
number Windows par napna hoga; cap aur seedhi (ladder) is
liye hai ke andaza ghalat bhi ho to hadd na tootay.

Ek aur hifazat: chat bohat lamba ho to baqi snapshot hi bara
ho sakta hai (upar wali table ki 80000 wali satar). Snapshot
bhejne se pehle guard hai: kul JSON 190000 harf se bara ho
aur tasveer lagi ho to tasveer hata kar wajah ka note jata
hai. Warna worker poora snapshot radd kar deta aur chat/
approval bhi atak jatay. Tasveer ki qurbani hogi, snapshot
kabhi nahi rukega. Phone taraf bhi doosri jaanch hai:
base64 150000 harf se bari tasveer phone khud radd kar deta
hai, chahe PC se kuch bhi aye.

## Privacy aur Guardian rasta

- Mang paired phone se aati hai, yani owner khud. Patch
  `K.Guardian.Run` chalata hai capability `screen.save`,
  `Origin.Owner`, trigger `"phone"` ke saath, bilkul waisay
  jaisay `Take()` ka maujooda `Do()` helper task/note ke liye
  chalata hai. Har mang Guardian ledger mein record hoti hai.
- Approval card har dafa nahi aayega, aur ye jaan boojh kar
  hai: mangne wala owner khud hai aur `screen.save`
  Reversible hai, asal Guardian design mein owner ki seedhi
  mang hi ijazat hai. Card mangna phone wala faida khatam kar
  deta, PC ke paas jana parta. Agar user har dafa card chahe
  to `Guardian.cs` mein `screen.save` par `Confirm: true`
  lagana hoga, woh alag faisla hai, is patch mein nahi hai.
- User settings mein `screen.save` ka grant `never` kar de
  to Guardian inkaar karega aur wajah ka note phone par
  aayega. Emergency Stop ke baad bhi inkaar hoga, kyunke
  halted halat mein Read ke ilawa sab band hai.
- Spam rok: aakhri tasveer 15 second se kam purani ho to
  nayi nahi banti, wohi rehti hai.
- Tasveer sirf encrypted snapshot mein jati hai, 3 minute
  baad snapshot se hat jati hai, PC par file nahi rehti,
  phone par 10 minute baad dikhayi nahi jati. Phone ke
  localStorage mein snapshot rehta hai, ye maujooda chat wala
  hi tareeqa hai; phone kho jaye to pairing badalna wohi
  purana rasta hai.

## PC patch (exact, abhi lagaya nahi gaya)

Ye `Phone-Replace` satrain `build-itachi.ps1` ke phone chat
section mein, us ki aakhri satron
`[IO.File]::WriteAllText($phoneFile, $script:phoneText)` aur
`Write-Host 'phone chat + approval lag gaya'` se **pehle**
lagengi, taake wohi `$script:phoneText` istemal ho jo chat
patch ke baad wali halat mein hai. Neeche walay saaray anchor
chat patch ke baad wali halat se hain aur simulation mein har
anchor ek ek dafa mila hai (verify wala hisa dekho).
`build-itachi.ps1` abhi edit nahi hua, ye sirf likha hai.

```powershell
# --- Phone screen (tasveer, live video nahi) ---
# Phone se kind=screen aye to Guardian ke rastay se screenshot,
# chhota JPEG (cap 90000 bytes) encrypted snapshot ke screen
# field mein. Tasveer 3 minute baad snapshot se hat jati hai.
Phone-Replace 'using Itachi.Core.Store;' 'using Itachi.Core.Store; using Itachi.Hands; using Windows.Foundation; using Windows.Graphics.Imaging; using Windows.Storage.Streams;' 'screen usings'
Phone-Replace 'string _last = "";' 'string _last = ""; object? _screen; long _screenAt; bool _screenImage;' 'screen fields'
Phone-Replace 'chat, approve and stop from your phone' 'chat, approve, stop and see your PC screen from your phone' 'screen abilities'
$screenCase = 'case "screen": { var o = await K.Guardian.Run(new("screen.save", new { to = "phone" }, Origin.Owner, "phone", "Send a screenshot to the phone"), "Send a screenshot to your phone", async _ => { var has = await CaptureScreen(); return new(true, has ? "Screenshot sent to the phone." : "Screenshot could not be sent.", has); }); if (!o.Ok) { _screen = new { note = o.Message, at = K.Clock.Now.ToUnixTimeMilliseconds() }; _screenAt = K.Clock.Now.ToUnixTimeMilliseconds(); _screenImage = false; } return o.Ok ? "screen" : "screen refused"; } default: throw new ArgumentException("unknown kind");'
Phone-Replace 'case "stop": { K.Assistant.Interrupt(); SaveChat("dost", "Ruk gaya yaar."); return "stopped"; } default: throw new ArgumentException("unknown kind");' ('case "stop": { K.Assistant.Interrupt(); SaveChat("dost", "Ruk gaya yaar."); return "stopped"; } ' + $screenCase) 'screen case'
Phone-Replace 'snap.Lead, snap.Why, snap.LeadId, snap.Next, snap.Issues, snap.Chat, snap.Approvals' 'snap.Lead, snap.Why, snap.LeadId, snap.Next, snap.Issues, snap.Chat, snap.Approvals, snap.Screen' 'screen seal'
Phone-Replace 'sealed record Snap(string Lead, string Why, string? LeadId, object[] Next, object[] Issues, object[] Chat, object[] Approvals);' 'sealed record Snap(string Lead, string Why, string? LeadId, object[] Next, object[] Issues, object[] Chat, object[] Approvals, object? Screen);' 'screen snap record'
Phone-Replace 'Select(i => (object)new { what = i.What, @do = i.Recommend })]), Chat(), Approvals());' 'Select(i => (object)new { what = i.What, @do = i.Recommend })], Chat(), Approvals(), ScreenNow());' 'screen snapshot return'
Phone-Replace 'var now = K.Clock.Now; var snap = Snapshot(); var print = Json.Write(snap);' 'var now = K.Clock.Now; var snap = Snapshot(); var print = Json.Write(snap); if (print.Length > 190000 && _screenImage) { _screen = new { note = "Tasveer snapshot hadd ki wajah se nahi bheji, chat bohat lamba hai. Dobara mango.", at = now.ToUnixTimeMilliseconds() }; _screenAt = now.ToUnixTimeMilliseconds(); _screenImage = false; snap = Snapshot(); print = Json.Write(snap); }' 'screen size guard'
$screenHelpers = @'
object? ScreenNow() { if (_screen != null && K.Clock.Now.ToUnixTimeMilliseconds() - _screenAt > 180000) { _screen = null; _screenImage = false; } return _screen; }
async Task<bool> CaptureScreen()
{
    var now = K.Clock.Now.ToUnixTimeMilliseconds();
    if (_screen != null && now - _screenAt < 15000) return _screenImage;
    var tmp = Path.Combine(Path.GetTempPath(), "dost-screen-" + Guid.NewGuid().ToString("n") + ".png");
    try
    {
        await Ocr.Save(tmp);
        if (new FileInfo(tmp).Length <= 1000) throw new InvalidOperationException("Screenshot khaali aya, PC lock ya protected screen ho sakti hai.");
        byte[]? jpg = null; int w = 0, h = 0;
        foreach (var (width, quality) in new[] { (960, .6f), (800, .55f), (640, .5f), (480, .45f) })
        {
            (jpg, w, h) = await Jpeg(tmp, width, quality);
            if (jpg.Length <= 90000) break;
        }
        if (jpg == null || jpg.Length > 90000)
        {
            _screen = new { note = "Tasveer mailbox hadd se bari thi, nahi bheji. Dobara mango.", at = now };
            _screenAt = now; _screenImage = false; return false;
        }
        var app = Desk.Front()?.App;
        _screen = new { jpeg = Convert.ToBase64String(jpg), at = now, w, h, note = jpg.Length < 3000 ? "Tasveer khaali/kaali lagti hai, PC par lock ya protected screen ho sakti hai." : app is { Length: > 0 } ? "Samne: " + app : null };
        _screenAt = now; _screenImage = true; return true;
    }
    finally { try { File.Delete(tmp); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
}
static async Task<(byte[], int, int)> Jpeg(string png, int width, float quality)
{
    using var file = new FileStream(png, FileMode.Open, FileAccess.Read);
    var decoder = await BitmapDecoder.CreateAsync(file.AsRandomAccessStream());
    var scale = Math.Min(1.0, (double)width / decoder.PixelWidth);
    int w = Math.Max(1, (int)Math.Round(decoder.PixelWidth * scale)), h = Math.Max(1, (int)Math.Round(decoder.PixelHeight * scale));
    using var bmp = await decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore, new BitmapTransform { ScaledWidth = (uint)w, ScaledHeight = (uint)h, InterpolationMode = BitmapInterpolationMode.Fant }, ExifOrientationMode.IgnoreExifOrientation, ColorManagementMode.DoNotColorManage);
    using var stream = new InMemoryRandomAccessStream();
    var options = new BitmapPropertySet { { "ImageQuality", new BitmapTypedValue(quality, PropertyType.Single) } };
    var encoder = await BitmapEncoder.CreateAsync(BitmapEncoder.JpegEncoderId, stream, options);
    encoder.SetSoftwareBitmap(bmp); await encoder.FlushAsync();
    var bytes = new byte[stream.Size]; stream.Seek(0);
    using var reader = new DataReader(stream);
    await reader.LoadAsync((uint)stream.Size); reader.ReadBytes(bytes);
    return (bytes, w, h);
}
async Task<JsonElement> Call
'@
Phone-Replace 'async Task<JsonElement> Call' $screenHelpers 'screen helpers'
Write-Host 'phone screen lag gaya'
```

Note teen cheezon par:

- `using Itachi.Hands;` se `Box` naam ka takrao nahi hona
  chahiye: `Phone.cs` wala `Box` usi `Itachi.Service`
  namespace mein hai aur woh `Itachi.Hands.Box` par tarjeeh
  rakhta hai. Phir bhi ye build par confirm hoga; takrao aye
  to `Ocr`/`Desk` ko poora naam `Itachi.Hands.Ocr` likh kar
  using hata di jayegi, rasta wohi rahega.
- Snapshot JSON mein naam camelCase bantay hain (asal
  `Json.Options` Web defaults), is liye phone ko field
  `screen` milta hai aur andar `jpeg`, `at`, `w`, `h`,
  `note`. `screen` null ho to field ata hi nahi
  (`WhenWritingNull` ignore), phone isay "koi tasveer nahi"
  samajhta hai.
- `Take()` ke upar wala purana comment ("It can't make this
  PC do anything else") chat patch ke baad se hi purana hai;
  is patch mein use chheda nahi gaya.

## Phone integration (exact, abhi lagaya nahi gaya)

### 1. `phone-screen/index.html`

Line 9 `<link rel="stylesheet" href="app.css">` ke foran
baad (call wali `call.css` satar ke saath, tartib mayne nahi
rakhti):

```html
<link rel="stylesheet" href="screen.css">
```

Chat section ke band honay ke baad aur
`<h1 id="lead"></h1>` se pehle, yani anchor
`</section>` + `<h1 id="lead"></h1>` ke darmiyan:

```html
<section id="screenSection" aria-label="PC screen">
  <h2>PC screen</h2>
  <p class="screen-note">Tasveer sirf tumhare mangne par banti
    hai, khud bakhud kabhi nahi. Ye live video nahi hai, har
    tasveer ke liye dobara mangna hoga aur 10-20 second lag
    sakte hain.</p>
  <button id="screenBtn" type="button">Screen dikhao</button>
  <p id="screenStatus" role="status"></p>
  <p id="screenBadge" class="screen-badge" hidden></p>
  <div id="screenWrap" hidden><canvas id="screenCanvas"></canvas></div>
  <p id="screenNote"></p>
  <button id="screenZoom" type="button" hidden>Bari karo</button>
</section>
```

### 2. `phone-screen/app.js`

Line 1 `import { open } from "./box.js";` ke baad (call wali
import satar ke saath):

```js
import { initPhoneScreen } from "./screen.js";
```

`draw()` ke andar, chat walay hisay ke baad aur is satar se
pehle:

```js
  const done = new Set(queue.concat(get("sent", [])).filter(q => q.kind === "done").map(q => q.task));
```

ye satar lagegi:

```js
  phoneScreen.draw();
```

Waiting list ka label bhi badalna lazmi hai, warna
`kind=screen` wali mang waiting mein khaali dikhegi. Anchor
satar mein `: q.kind === "stop" ? "Stop bhej diya" : q.text;`
ko is se badlo:

```js
: q.kind === "stop" ? "Stop bhej diya" : q.kind === "screen" ? "Screen mangi hai" : q.text;
```

Aakhri satar
`draw(); sync(); navigator.serviceWorker?.register("sw.js");`
se pehle (call wali init satar ke saath, dono maujooda queue
aur snapshot hi istemal karte hain, alag queue nahi banti):

```js
const phoneScreen = initPhoneScreen({ enqueue: item => add(item),
  getSnapshot: () => get("snap", null),
  getPending: () => get("queue", []).concat(get("sent", [])) });
```

`add()` wohi hai jo chat/approval/Stop istemal karte hain,
is liye mang wohi encrypted mailbox, wohi sync aur wohi
waiting list mein dikhegi.

### 3. Copy aur `sw.js` cache note

`screen.js` aur `screen.css` phone-screen ke deploy walay
folder mein jayengi, jahan `box.js`, `sw.js` waghera jatay
hain, bilkul `call.js`/`call.css` ki tarah. Asal
`cloud/app/sw.js` ki satar hai:

```js
const V = "itachi-1", FILES = ["./", "app.css", "app.js", "box.js", "anek.ttf", "icon.svg", "manifest.webmanifest"];
```

Ikatha bundle mein is mein `"call.js"`, `"call.css"`,
`"screen.js"`, `"screen.css"` add hongay aur `V` barha kar
`"itachi-2"` hoga, warna offline cache purani files chalata
rahega aur naye section nazar nahi aayenge. Fetch handler
network-first hai, is liye online par nayi files waisay bhi
aa jati hain, lekin cache list aur version dono theek karna
lazmi hai. Worker ki CSP badalni nahi hai, canvas wala rasta
usi liye chuna gaya hai.

### 4. Version bump plan

Poore ikatha bundle ka ek hi bump hoga, har part ka alag
nahi. Phone call walay patch mein likha plan wohi hai:
`trial-ui/package.json` `"version": "0.9.2"` se `0.9.3`,
installer ke naam wali hard-coded jagah bhi usi waqt. Abhi
koi version badla nahi gaya.

## Verify (local, ho gaya)

- `node --check phone-screen-view/screen.js` pass
  (Node v24.22.1).
- Snapshot simulation pass, kul 29 jaanch: taaza tasveer
  (20 second, "taaza" halat), purani tasveer (5 min, "stale"
  halat aur umr ka label), 10 minute se purani chhupi hui,
  note-only inkaar, mang baqi honay par "waiting" (purani
  tasveer ke saath bhi), jawab aa janay par waiting khatam,
  60 second timeout par button dobara khulna, hadd se bari
  tasveer (150000 harf se zyada base64) par phone ka inkaar,
  kharab base64/size/waqt par inkaar, ghari ke farq par umr
  "abhi abhi", base64 bytes roundtrip.
- Size simulation pass: upar wali table ke number usi
  `snapshotBodySize` function se napay gaye hain jo
  `screen.js` mein hai. 90000 cap par 70000 tak baqi
  snapshot andar rehta hai, 80000 par bahir jata hai, is liye
  190000 wala guard lazmi rakha gaya hai aur woh bhi nap kar
  confirm hai (body takreeban 253402, hadd 262144).
- Anchor simulation pass: asal `Phone.cs` par pehle phone
  chat patch ke exact replacements lagaye gaye (8 anchor,
  har ek ek dafa), phir screen patch ke 9 anchor (usings,
  fields, abilities, case, seal, snap record, snapshot
  return, size guard, helpers) har ek ek dafa mila. Phone
  taraf 6 anchor (`index.html` css + section, `app.js`
  import + draw + waiting label + init) har ek ek dafa.
  Asal code ke 9 saboot anchor bhi ek ek dafa: Daily
  `screen.save`/`Ocr.Save`, `Ocr.Save` ki tareef, PNG
  encoder, Guardian `screen.save`/`screen.read`, worker
  limit, worker CSP `img-src 'self'`, `sw.js` FILES satar.
  `build-itachi.ps1` mein
  `[IO.File]::WriteAllText($phoneFile, ...)` ek hi dafa hai,
  is liye lagane ki jagah wazeh hai.
- Secret scan saaf: files mein koi API key, token ya bearer
  value nahi, `screen.js` mein koi `console.log` nahi.
- Push nahi hua, build nahi chala, `build-itachi.ps1` edit
  nahi hua, asal `Phone.cs` edit nahi hua, phone-screen ki
  files bhi abhi chhedi nahi gayin.

## Asal saboot jo baqi hai

Ye local verify hai, tasveer asal mein aati hai is ka saboot
nahi. Asal saboot ikatha build/deploy ke baad phone + PC live
test hai:

1. Phone par "Screen dikhao" dabao. 10-20 second mein PC ki
   tasveer "Taaza tasveer" nishan aur waqt ke saath aye,
   samne wali app ka naam note mein ho. PC par
   `Pictures/Screenshots` mein koi nayi file na bani ho.
2. Tasveer parhni ho to "Bari karo" se zoom karke dekho,
   text parha jaye. 960px par text kitna saaf hai, yehi
   asal faisla karega ke cap/width theek hai ya nahi.
3. 2 minute ruk kar dekho: purani tasveer par amber nishan
   aye aur tasveer dhundli ho. 3 minute baad PC snapshot se
   tasveer hat jaye, 10 minute baad phone par bhi na dikhe.
4. PC lock karke ya UAC prompt par screen mango: kaali
   tasveer ke saath saaf note aye ya inkaar aye, jhooti
   taaza tasveer na dikhe. Elevated app samne rakh kar bhi
   dekho ke dikhti hai ya nahi.
5. Settings mein `screen.save` grant `never` karke mango:
   inkaar ka note phone par aye. Emergency Stop ke baad bhi
   yehi ho. Chat lamba karke mango: snapshot na rukay, chat
   aur approval chaltay rahen, tasveer ki jagah wajah ka
   note aye agar hadd tang ho.
6. Doosra monitor laga ho to confirm karo ke sirf main
   screen aati hai, ye hadd pehle se likhi hai.
