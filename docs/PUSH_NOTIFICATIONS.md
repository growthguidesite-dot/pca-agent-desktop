# Push Notifications — setup aur haddain

Kaam ho jaye, fail ho, approval chahiye ho ya agent ki nayi khwahish
bane to phone par Web Push aur PC par Windows notification aata hai.
Notification mein sirf chhota sa fixed Roman Urdu paigham hota hai;
command, reply, password/OTP jaisi hassas maloomat kabhi nahi jati.
Ek kaam par ek hi notification (dedupe), aur band karne ka option
dono jagah hai (phone: Settings → Notification band karo; PC:
Settings → General → Notification switch).

## Deploy ke waqt lazmi: VAPID keys

Web Push ke liye VAPID key pair chahiye. Private key **sirf Worker
secret** mein rahegi, code/repo mein kabhi nahi. Keys ek dafa banti
hain; badal di jayen to purani subscriptions toot jati hain aur phone
par dobara on karna parta hai.

1. Keys banao (apni machine par, Node 18+):

   ```sh
   node -e "const c=require('crypto');const{publicKey,privateKey}=c.generateKeyPairSync('ec',{namedCurve:'P-256'});const pub=publicKey.export({type:'spki',format:'der'}).subarray(-65);const jwk=privateKey.export({format:'jwk'});console.log('VAPID_PUBLIC_KEY='+Buffer.from(pub).toString('base64url'));console.log('VAPID_PRIVATE_KEY='+jwk.d)"
   ```

2. Dono values Worker secrets mein lagao (repo mein mat likho):

   ```sh
   cd worker
   npx wrangler secret put VAPID_PUBLIC_KEY
   npx wrangler secret put VAPID_PRIVATE_KEY
   ```

   (Cloudflare dashboard → Workers → pc-agent-office → Settings →
   Variables and Secrets se bhi lag sakti hain.)

3. Worker deploy karo. Keys na lagi hon to phone par Settings mein
   saaf likha ayega ke keys abhi nahi lagi hain; notification on
   nahi hoga, koi jhoota dawa nahi.

## User ko on karne ke liye kya karna hai

- **Android (Chrome):** remote page kholo → Settings →
  "Notification on karo" → browser permission Allow karo. Ek test
  notification foran ayega.
- **iPhone:** pehle remote page ko Share → **Add to Home Screen**
  karke app ki tarah add karo (iOS 16.4 ya naya), phir Home Screen
  wali app khol kar Settings → "Notification on karo". Aam Safari
  tab mein Apple push nahi deta; wahan page par yehi wajah saaf
  likhi ayegi.
- **PC:** kuch on nahi karna, Settings → General → Notification
  switch pehle se on hai. Pehli dafa Windows permission mange to
  Allow kar do. App saamne khuli ho to notification ki jagah
  screen par hi card/toast dikhta hai; window peeche ho tab Windows
  notification aata hai.

## Haddain (saaf baat)

- Phone band/offline ho to push service notification ko kuch waqt
  (TTL 24 ghantay) rok kar baad mein de deti hai; us se purana
  notification nahi aata.
- Pairing code expire/revoke ho jaye to notification par click karke
  khulne wala remote dobara pair karna parega.
- Browser ki notification permission mana kar di jaye to dobara
  mangna browser nahi deta; site settings se khud Allow karna hota
  hai (page par yehi hidayat dikhti hai).
- Asal phone/PC par ye abhi test nahi hua (local unit tests se
  verify hai); deploy + desktop update ke baad asal test zaroori hai.
