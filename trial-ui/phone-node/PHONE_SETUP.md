# Phone setup — 0.9.3 ke baad (2026-12-24)

## Ho gaya (Muse ne kar diya)

- Naya alag Cloudflare node deploy ho gaya:
  https://dost-phone-node.pcagent-qudoos-4827.workers.dev
- Purana `pc-agent-office` Worker bilkul nahi chheda, woh
  abhi bhi chal raha hai (health 200).
- Nayi alag database `dost-phone` ban gayi, table tayyar hain.
- Phone wali screen (chat, approval card, Stop), call aur
  screen tasveer walay hisay node par live hain.
- Asal node ki do kamzoriyan theek keen: mic band tha
  (`microphone=()`), ab `microphone=(self)` hai; Gemini call
  ka rasta band tha (`connect-src 'self'`), ab
  `wss://generativelanguage.googleapis.com` khula hai.
- Data encrypted rehta hai: node par sirf band box jata hai,
  chaabi sirf PC aur phone par hai, server kuch nahi parh
  sakta. Node par sirf do fingerprints (PC_HASH/PHONE_HASH)
  lagenge, asal chaabi kabhi nahi.
- Abhi node par aarzi khaali fingerprints hain, is liye
  pairing se pehle koi andar nahi ja sakta (API 401 deta hai).

## User ko karna hai (simple steps)

1. PC par pehle 0.9.3 update/install kar lo, app kholo.
2. Ctrl+Alt+Space dabao, `settings` likh kar Enter dabao.
3. Left side se **Connections** kholo, phir **Phone** wala
   hisa dekho.
4. "Address of your node" wali jagah ye address likho aur
   Enter dabao:
   https://dost-phone-node.pcagent-qudoos-4827.workers.dev
5. Screen par do values aayengi: **PC_HASH** aur
   **PHONE_HASH**, saath QR code. Ye dono values Muse ko
   chat mein bhej do — ye sirf fingerprints hain, asal
   chaabi nahi, in se koi andar nahi ja sakta. QR code
   kisi ko mat bhejna, wohi asal chaabi hai.
6. Muse dono fingerprints node par laga dega aur bata dega.
7. Phir phone ke camera se PC screen wala QR code scan karo,
   page khulega, "Add to Home screen" kar lo.
8. Phone par alag Gemini key nahi lagani. Ek hi key PC par
   lagi hai, wohi encrypted snapshot mein sirf paired phone
   ko khud mil jati hai. Server band box nahi parh sakta,
   phone par key save nahi hoti, sirf yaad mein rehti hai.

## Test (pairing ke baad)

- Phone se chat mein "Chrome kholo" bhejo, jawab aaye.
- Approval wala kaam mango, card phone par aaye,
  Approve/Reject chale.
- Stop dabao, kaam rukay.
- "Screen dikhao" dabao, 10-20 second mein tasveer aaye
  (live video nahi hai).
- Call shuru karo, mic ki ijazat do, dost Roman Urdu mein
  bolay, speaker par awaaz atkay nahi.

## Hadd

- Pairing aur asal PC+phone test ke baghair phone wala hisa
  chalta hai ye nahi kaha ja sakta.
- Call se PC seedha control nahi hota, woh chat/approval se
  hoga. Call ka transcript khatam honay par chat mein aayega.
- Node ki files: isi folder mein `worker.js` aur
  `wrangler.toml` hain. Dobara deploy karna ho to yehi
  files istemal hongi.
