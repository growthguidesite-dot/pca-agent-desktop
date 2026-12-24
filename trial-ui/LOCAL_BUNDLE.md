# Local bundle — user wapas aaye to ek hi push, ek hi build

User hukm (2026-12-24 shaam): sab local, push nahi, pehle verify.
Wapas aanay par sara verified kaam ek baar ikatha push karke ek
build mein ho jaye. Dell halka mode nahi hai.

## Tayyar parts (sab local, verify pass)

1. Phone screen — `phone-screen/{index.html,app.js,app.css}`
   Chat (snapshot s.chat), approval card (asal summary,
   Approve/Reject exact id), Stop, task/note, sync 10 second.
   Verify: node --check pass, 16 HTML id JS se match, nakli
   snapshot simulation pass.
2. Phone call — `phone-call/{call.js,call.css,PHONE_CALL_PATCH.md}`
   Phone browser se seedha Gemini Live, dost persona Roman Urdu,
   echo gate 600ms, transcript mailbox queue se kind=chat PC ko.
   Key phone par ek baar user khud daale ga, sirf phone
   localStorage mein. Verify: node --check, protocol 34 fields
   asal Live.cs se match, simulation pass.
3. Screen — `phone-screen-view/{screen.js,screen.css,SCREEN_PATCH.md}`
   Phone se mangne par PC screen ki ek tasveer (smooth live video
   nahi), encrypted snapshot mein, size cap JPEG 90KB, privacy
   guard, purani tasveer ka nishan. Verify: node --check,
   simulation 29/29, anchors ek ek dafa.
4. Memory khud seekhna — `memory-learn/{MEMORY_PATCH.md,
   memory-learn.cs.txt,verify_memory.py}`
   Mood/pasand/aadat/routine/project/log/waqt khud save,
   certainty usool, secret check mazboot (PIN/card/token rukta
   hai, ledger mein bhi nahi jata). Verify: 29/29 pass,
   13 anchors ek ek dafa.

## Ikatha push/build ke waqt (user ki haan ke baad)

1. build-itachi.ps1 mein integration, har part ke PATCH.md ke
   exact anchors par:
   - phone-screen teen files $root\cloud\app mein copy
   - phone-call call.js/call.css cloud\app mein + phone-screen
     index/app.js integration (PHONE_CALL_PATCH.md anchors)
   - screen patch Phone.cs mein (SCREEN_PATCH.md, phone chat
     section mein WriteAllText se pehle) + screen.js/css copy
   - memory patch Tools.cs/Assistant.cs mein
     (memory-learn.cs.txt ke 6 tukray) + Phone.cs note rastay
     par MemoryGuard ek line
   - sw.js cache list mein call/screen files, version itachi-2
2. Version ek hi bump: package.json 0.9.2 -> 0.9.3 aur build
   script ke aakhir mein installer dest naam 0.9.3.
   CurrentVersion stamp package.json se khud hota hai.
3. Push EK hi commit (github push-files), sirf trial-ui/** files.
   Alag commit nahi, warna kai workflow chalenge. Puranay
   workflow chal rahay hon to sirf sab se naya rakho.
4. Build ke baad feed verify: dost-update/pc-agent-update.json
   version 0.9.3 aur installer HTTP 200, tabhi link dena.
5. Cloudflare node deploy + pairing hashes user ke saath honge,
   baghair us ke phone screen/call/screen phone par nahi chalegi.
   Phone call ki key bhi user phone par ek baar daale ga.

## Hadd

- Kuch push nahi hua, build nahi chala, installer nahi bana.
- C# patches compile nahi hue (build mana tha), naam/anchors
  asal code se milaye gaye hain, asal jaanch ek hi build par hogi.
- Asal saboot user ke PC+phone live test par hoga.
