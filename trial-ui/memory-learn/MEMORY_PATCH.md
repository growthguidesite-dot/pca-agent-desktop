# Memory khud seekhna (local tayyar, lagana aur build baqi)

Dell halka mode nahi hai. Sirf memory khud seekhne wala part hai:
dost guftagu se khud seekhe — mood, pasand/napasand, aadat, routine,
project, ahem log, waqt kahan lagta hai — baghair poochay, jaisay
asal dost yaad rakhta hai. Push nahi hua, build nahi chala,
`build-itachi.ps1` edit nahi hua, asal `Tools.cs` / `Assistant.cs` /
`Memory.cs` edit nahi hue. User wapas aaye to baqi parts ke saath
ek baar ikatha push aur ek build hoga.

## Files

- `memory-learn/MEMORY_PATCH.md` — ye file.
- `memory-learn/memory-learn.cs.txt` — C# patch ke 6 tukray, har
  tukray par exact anchor. Asal file mein copy-paste se lagega.
- `memory-learn/verify_memory.py` — secret guard aur certainty
  usool ki simulation, nakli misalon par. `python3 verify_memory.py`
  se 29/29 pass (neeche saboot).

## Asal code mein kya maujood hai, kya kamzor hai

Saboot asal ITACHI code se liya gaya hai, andaza nahi lagaya:

- `memory_save` tool (`src/Itachi.Service/Tools.cs:80-84`): model
  save kare to `Certainty.Proposed, .75, Origin.Model`, tainted
  (web/email/screen parha ho) to `Assumed, .4, Origin.External`.
  Persona mein hukm pehle se hai (`build-itachi.ps1:48`): khud save
  karo, poochho mat, secret kabhi nahi. Lekin tool ko ye pata hi
  nahi ke baat user ne khud kahi ya model ne andaza lagaya — dono
  ek hi Proposed mein girte hain, aur koi expiry nahi, andaza
  hamesha ke liye para rehta hai.
- Secret check kamzor hai (`Tools.cs:82`): sirf
  `password|passcode|otp|\bcvv\b|api.?key|secret|\b\d{12,19}\b`,
  woh bhi sirf key+value par. PIN nikal jata hai, spaces/dashes
  wala card nikal jata hai (`4242 4242 ...` mein 12-19 lagataar
  digit nahi), aam token (`sk-...`, `ghp_...`) nikal jata hai.
- Us se bari kamzori: `Act("memory.write", new { w, y, v }, ...)`
  ke args Guardian ledger mein likhe jate hain
  (`Guardian.cs` ka `Log`: `new { args = r.Args, ... }`). Yani
  jo secret check se nikal gaya, woh sirf memory mein nahi,
  ledger mein bhi hamesha ke liye chala gaya. Naya patch args
  se value hi nikal deta hai.
- `Remember()` fast path (`Assistant.cs:313-318`): user "yaad
  rakho mera X hai" kahe to `Confirmed, 1, Origin.Owner` — ye
  sahi rasta hai — lekin yahan secret check hai hi nahi, aur
  jawab value dohra deta hai. "Yaad rakho mera pin ..." seedha
  pakka save ho jata tha.
- Recall (`Assistant.cs:396`, `Context()`): sirf `Origin.Owner`
  wali memory jawab mein jati hai, is liye dost ka khud seekha
  hua Proposed kabhi istemal hi nahi hota — seekhna bekaar tha.
  Aur `CloudMind.Away` ho (cloud dimagh, `cloud.private` ijazat
  nahi) to memory bilkul nahi jati. Ye doosra usool sahi hai aur
  barqarar rahega: memory PC se bahir sirf user ki private
  ijazat se.
- `Memory.Learn` (`src/Itachi.Core/Store/Memory.cs:67-100`):
  contradiction par mazboot fact mehfooz rehta hai
  (`Rank`: Owner 100 + Confirmed 30 / Observed 20 / Proposed 10),
  kamzor nayi baat `held back` ho kar conflict wapas aata hai.
  `Correct` (line 102) owner ki islaah hai, `Forget` (line 105)
  sirf owner kar sakta hai. Ye neev mazboot hai, patch usi par
  khara hai, nayi memory nahi banayi.
- `Memory.Search` (line 120) stale/expire shuda fact bhi wapas
  kar deta hai; `Recall()` (line 322) bhi stale nahi rokta.
  Purani baat "mujhe yaad hai" keh kar aa sakti thi.

## Design

### (a) Guftagu ke baad khud seekhna

Persona wali memory line (neeche exact nayi line) dost ko kehti
hai: har guftagu mein jo lasting baat nikle — mood pattern,
pasand/napasand, aadat, routine, project, ahem log, waqt kahan
lagta hai — `memory_save` se khud save karo, poochho mat, elan
mat karo. Tool mein `kind` (stated/inferred) aur `category`
(mood/pasand/aadat/routine/project/log/waqt/aam) aye hain taake
certainty aur expiry category ke hisaab se lagein. Nayi baat
purani ki jagah: wohi `about+key` dobara save ho to `Learn` purani
ko `replaced_by` ke saath peeche kar deta hai (history rehti hai,
"pehle kya tha" ka jawab milta hai). Contradiction par confirmed
mehfooz: andaza confirmed se takraye to `Learn` use rok kar
conflict deta hai, tool ka jawab dost ko kehta hai ke narmi se
Roman Urdu mein poochhe — "yaar, pehle tum ne X kaha tha, ab Y
lag raha hai, konsa sahi hai?" — jo user kahe woh `Correct` walay
rastay se pakka ho jata hai. Chup chaap confirmed kabhi nahi
badalta.

### (b) Certainty ka saaf usool

| Soorat | Certainty | Confidence | Origin | Expiry |
|---|---|---|---|---|
| User khud kaha, code ne lafz milaye | Confirmed | 1.0 | Owner | nahi |
| Model ka "stated" dawa, lafz na milay | Proposed | .75 | Model | 90 din |
| Model ka andaza (inferred) | Proposed | .6 | Model | 45 din, mood 14 din |
| Tainted (web/email/screen), ghair-owner topic | Assumed | .4 | External | 7 din |
| Tainted, owner ke baray mein | save hi nahi | — | — | — |

"Khud kaha" ka saboot model ka dawa nahi, code hai:
`MemoryGuard.Overlap(value, run.Recent) >= 0.5` — value ke ahem
lafz user ke apnay haaliya lafzon (`Run.Recent`, 45 second) mein
milay to hi Confirmed/Owner. Lafz na milay to Proposed .75.
Andaza waqt ke saath ya pakka hota hai ya khatam: wohi baat
dobara sunai de to `Learn` ke same-value hisse mein confidence
+.1 (zyada se zyada .95) aur expiry aage; dobara na aye to expiry
par stale ho kar recall se bahir. Confirmed sirf owner ke kehnay
ya `Correct` se banta hai, andaza dohrane se nahi. Tainted se
owner fact kabhi nahi: bahir ki parhi baat user ke baray mein
save hi nahi hoti, dost ko kaha jata hai ke user se khud poochhe.

### (c) Secret check mazboot

`MemoryGuard.SecretWhy(about, key, value)` save se pehle, `Act`
se pehle chalta hai — yani Guardian/ledger tak secret pahunchtay
hi nahi. Pakarta hai: PIN/OTP/CVV label ke saath code, spaces ya
dashes wala card (Luhn jaanch ke saath, taake aam lamba number
jhoota na rukay), 12-19 lagataar digit, IBAN, token shaklein
(`sk-`, `ghp_`, `github_pat_`, `AKIA`, `AIza`, `xox?-`, JWT,
private key), password label ke saath asal value, aur lambi
random token jaisi string. Sirf zikr nahi rukta: "password
manager istemal karna chahiye", "code likhna pasand hai",
"Pinterest pasand hai" guzar jate hain (simulation mein saboot).
Radd honay par event `memory.secret_refused` mein sirf wajah ka
code jata hai (`pin`/`card`/`token`...), secret khud kabhi nahi,
aur dost ko hukm hai ke value dobara na bole. `Remember()` fast
path par bhi wohi guard hai. `memory.write` ke args se value
nikal di gayi hai taake ledger mein sirf `w, y, kind` jaye.

Saaf hadd: ye pattern guard hai, jaadu nahi. Bina label ke akela
4-digit PIN ("4821" akele note mein) aam number se alag nahi
pehchana ja sakta; "password hai mera dost" jaisi baat jhooti
ruk sakti hai — rukna, nikal janay se behtar hai. User ke apnay
lafz (trigger) aur turns table mein guftagu pehle se likhi jati
hai, woh is part ka daira nahi; ye patch memory aur ledger ko
secret se bachata hai.

### (d) Recall

Jawab se pehle mutaliqa memory `Context()` se aati hai: ab
Confirmed ke saath pakka Proposed (confidence >= .7) bhi aata
hai, "(andaza hai, pakka nahi — aise hi bolo)" nishan ke saath,
taake dost andazay ko pakki baat keh kar na bole. Stale kabhi
nahi: `Context`, `Recall()` aur `Memory.Search` teeno par expiry
filter. Cloud wala usool barqarar: `cloud.private` ijazat ke
baghair memory PC se bahir nahi jati — is ka matlab hai cloud
dimagh par dost ki yaad tabhi kaam karegi jab user woh ijazat de;
local dimagh par hamesha. Ye user ka faisla hai, patch chupke se
ijazat nahi badalta.

### (e) User control

Koi naya fake button nahi. Maujooda rastay hi hain
(`src/Itachi.Service/Program.cs:52-54`): `memory` (dekhna/search),
`memory.correct` (theek karna), `memory.forget` (bhoolna, sirf
owner). Guftagu mein "ye bhool jao / ye galat hai" par dost inhi
raston tak jaye; bhoolna asal delete hai, purani versions sameet
(`Memory.Forget`).

## Persona line (build ke waqt lagay gi)

`build-itachi.ps1:48` wali memory line ki jagah ye line jayegi
(is part mein ps1 edit nahi hua, line yahan tayyar hai):

> Memory: learn about him like a real dost, automatically and
> without asking or announcing it. After any conversation, save
> lasting facts with memory_save: mood patterns, likes and
> dislikes, habits, routines, projects, important people, and
> where his time goes. Use kind=stated only for what he himself
> just said in his own words, kind=inferred for what you worked
> out. New information replaces old under the same key. If a
> save contradicts a confirmed fact, ask him gently in Roman
> Urdu which is right; never silently change what he confirmed.
> Use what you remember naturally, and say plainly when
> something is only your andaza. Never save passwords, PINs,
> OTPs, card numbers, tokens or keys, and never repeat a secret
> back to him.

## Exact anchors (grep se confirm, har ek ek dafa)

Asal repo `~/workspace/research/itachi-repo-analysis/ITACHI/src`
par gin kar confirm kiya, har anchor bilkul ek dafa mila:

| Anchor | File | Line |
|---|---|---|
| `new("memory_save"` | `Itachi.Service/Tools.cs` | 80 |
| `I don't store secrets` | `Itachi.Service/Tools.cs` | 82 |
| `k.Memory.Learn(x.Id, y, v` | `Itachi.Service/Tools.cs` | 83 |
| `Reply Remember(string fact` | `Itachi.Service/Assistant.cs` | 313 |
| `Reply Recall(string topic` | `Itachi.Service/Assistant.cs` | 322 |
| `string Persona(string lang, bool deep)` | `Itachi.Service/Assistant.cs` | 369 |
| `Origin == Origin.Owner && !x.Fact.Stale(now)` | `Itachi.Service/Assistant.cs` | 396 |
| `public (Fact Fact, Contradiction? Conflict) Learn(` | `Itachi.Core/Store/Memory.cs` | 67 |
| `public Fact Correct(` | `Itachi.Core/Store/Memory.cs` | 102 |
| `public bool Forget(` | `Itachi.Core/Store/Memory.cs` | 105 |
| `public List<(Entity Entity, Fact Fact)> Search(` | `Itachi.Core/Store/Memory.cs` | 120 |
| `k.On("memory",` | `Itachi.Service/Program.cs` | 52 |
| `k.On("memory.forget"` | `Itachi.Service/Program.cs` | 54 |

Patch kahan lagega, tukra-ba-tukra `memory-learn.cs.txt` mein
likha hai: (1) `MemoryGuard` class `Tools.cs` mein `Tools` class
se pehle, (2) `memory_save` entry ki jagah nayi entry,
(3) `Remember()` ke shuru mein guard, (4) `Context()` ki recall
line, (5) `Recall()` mein stale filter, (6) `Memory.Search` SQL
mein expiry aur `Learn` same-value confidence.

## Verify saboot (build/push ke baghair)

`python3 verify_memory.py` — 29/29 pass:

- Rukay (14): PIN key par, "mera pin 4821 hai", spaces wala test
  card, dashes wala card, note ke andar card, OTP, `sk-` token,
  `ghp_` token, "password: ..." , "mera password ... hai",
  bearer token, JWT, IBAN, CVV. Sab nakli misalein hain.
- Guzray (10): chai pasand, routine, "roz 3 ghante", "12 prompts
  wala blog", "code likhna pasand", Pinterest, mood pattern,
  "password manager istemal karna chahiye", "2026 mein 574
  prompts", subah ki aadat. Ek jhooti rukawat mili thi
  ("istemal" ke andar "is") aur pattern sakht karke theek ki,
  phir dobara 29/29.
- Certainty table simulation (5): stated+lafz milay = Confirmed,
  stated baghair saboot = Proposed .75, inferred = Proposed .6,
  tainted owner fact = save nahi, tainted topic = Assumed .4.
- Anchors: upar wali table ke 13 anchors, har ek asal file mein
  bilkul ek dafa (grep count = 1).
- Files mein koi asal secret nahi: sirf mashhoor test card aur
  FAKE likhay token hain.

## Hadd

- Ye local tayyar hai, laga nahi hai. Asal saboot live guftagu
  test par hoga: dost baghair poochay yaad rakhe aur agli
  guftagu mein istemal kare, galat yaad user ke kehnay par theek
  ho aur purani wapas na aye, secret kehne par save na ho aur
  ledger/memory mein kahin na mile, andaza pakki baat keh kar na
  bola jaye.
- C# snippet compile nahi hua (build mana hai); naam asal code se
  milaye hain (`k.Events`, `k.Clock.Now`, `run.Recent`,
  `run.Tainted`, `e.Str`, `Certainty`, `Origin` sab maujood
  hain), lekin asal jaanch ek hi build par hogi.
- Phone note wala rasta (`Connect/Phone.cs:70`, `kind=note`
  seedha Confirmed save) is part mein nahi chhua; wahan bhi
  `MemoryGuard` lagna chahiye, bundle ke waqt ek line ka kaam
  hai, alag se nishan laga diya hai.
- Cloud dimagh par memory `cloud.private` ijazat ke baghair
  nahi jayegi; woh ijazat user ka faisla hai.
