# PC Agent — Real Device Test Checklist

Ye checklist asal phone + asal Windows PC par test karne ke liye hai.
Har step mein **karna kya hai**, **expected result** (sahi ho to kya
nazar aana chahiye), aur **fail ho to kya report karna hai** likha hai.
Koi step fail ho jaye to wahin ruk jao, screenshot/error ka text note
karo, aur aage barhne se pehle report karo. Pairing code ya token
kabhi screenshot mein share na karo.

Shuru se pehle: PC par PC Agent app khuli ho, Task Manager mein
`PC Agent` aur `pc-agent-backend` dono process nazar aa rahe hon,
phone aur PC dono par internet chal raha ho.

## 1. Phone re-pair (Worker deploy ke baad lazmi)

Purani pairing Worker deploy par khatam ho gayi thi, is liye phone ko
ek martaba dobara pair karna hai.

1. PC app mein **Phone remote / Remote Phone** wala hissa kholo,
   naya pairing code/QR generate karo.
   - Expected: 12 characters ka code aur QR nazar aaye, saath mein
     takreeban 10 minute ka timer chal raha ho.
2. Phone camera se QR scan karo.
   - Expected: phone browser mein PC Agent Remote page khul jaye,
     address bar mein code nazar na aaye (code `#` ke baad hota hai
     aur page use address bar se hata deta hai).
3. Phone page par status dekho.
   - Expected: page connected/idle state dikhaye, "link expire" wala
     page na aaye.
- Fail ho to report karo: QR scan par kya page khula, koi error text,
  code generate hua tha ya nahi, aur timer khatam to nahi ho gaya tha.
  Code khud share na karo.

## 2. Remote command round trip (phone se PC)

1. Phone page se ek simple, safe command bhejo, masalan:
   "batao PC par time kya hai" ya "Notepad kholo".
   - Expected: command PC app mein nazar aaye, kuch seconds mein
     phone par jawab/status wapas aaye, aur agar app kholne ko kaha
     tha to woh PC par asal mein khul jaye.
2. Ek aur command bhejo taake confirm ho ke pehli dafa ka ittefaq
   nahi tha.
   - Expected: dusri command bhi utni hi asaani se mukammal ho.
- Fail ho to report karo: command bhejne ke baad phone par kya status
  raha (queued/running/error), kitni dair wait kiya, PC app mein kuch
  nazar aaya ya nahi, aur error ka exact text.

## 3. Approval — approve aur deny dono

Sensitive kaam (masalan file delete, code run) baghair approval ke
nahi hona chahiye.

1. Phone se aisi command bhejo jis par approval lazmi ho, masalan
   kisi test file ko delete karne ko kaho (pehle ek fazool test file
   bana lo).
   - Expected: kaam foran na ho; phone (aur/ya PC) par approval ka
     sawal aaye jismein poora kaam saaf likha ho.
2. Pehli dafa **NO / deny** dabao.
   - Expected: kaam ruk jaye, file delete na ho, status mein
     rejected/stopped nazar aaye.
3. Wahi command dobara bhejo aur is dafa **YES / approve** dabao.
   - Expected: kaam sirf ab ho, file delete ho jaye, completion ka
     status phone par aaye.
4. Approval aane se pehle hi approve karne ki koshish wala purana
   bypass ab kaam nahi karna chahiye — agar approval sawal aaye
   baghair kaam ho jaye to ye **critical fail** hai, foran report karo.
- Fail ho to report karo: approval sawal aaya tha ya nahi, us mein kya
  likha tha, deny ke baad kaam hua ya nahi, approve ke baad hua ya nahi.

## 4. Stop button

1. Ek lamba kaam shuru karo (masalan bari search ya aisi command jo
   kuch dair chale).
2. Kaam chalte hue PC app (ya phone) par **Stop** dabao.
   - Expected: kaam ruk jaye, status mein stopped nazar aaye, aur
     us ke baad koi naya step na chale.
3. Stop ke baad ek chhoti si command bhejo.
   - Expected: nayi command normal tareeqay se chal jaye (app hang
     na ho).
- Fail ho to report karo: Stop dabane ke baad kaam kitni dair aur
  chala, kya woh khud mukammal ho gaya, aur status kya raha.

## 5. Mic / STT (phone se bol kar command)

1. Phone page par mic wala button dabao aur saaf awaaz mein ek chhoti
   command bolo, masalan "Notepad kholo".
   - Expected: tumhari boli hui baat text mein badal kar nazar aaye
     (STT), phir command PC tak jaye aur jawab wapas aaye.
2. Ek dafa Roman Urdu mein bhi bolo.
   - Expected: woh bhi samajh aaye ya kam az kam qareebi text bane.
- Fail ho to report karo: mic permission manga gaya ya nahi, text bana
  ya khaali raha, bana to kya bana, aur koi error aaya to us ka text.
  Phone browser ka naam bhi likho (Chrome waghera).

## 6. TTS voice reply (jawab awaaz mein)

1. Voice replies on karke phone se ek sawal poochho jiska jawab
   chhota ho.
   - Expected: jawab text ke saath-saath awaaz mein bhi sunai de,
     awaaz saaf ho aur beech mein katay nahi.
2. PC par bhi ek command de kar dekho ke wahan awaaz aati hai ya nahi
   (PC ki awaaz Windows SAPI se aati hai).
   - Expected: PC speaker se jawab sunai de.
- Fail ho to report karo: text jawab aaya tha ya nahi, awaaz bilkul
  nahi aayi ya adhoori aayi, aur phone/PC ka volume on tha ya nahi.

## 7. Settings / token persistence (app restart ke baad)

1. App mein koi setting badlo (masalan voice character ya voice
   replies on/off) aur note kar lo ke kya set kiya tha.
2. App band karo. Task Manager mein confirm karo ke `PC Agent` aur
   `pc-agent-backend` dono band ho gaye hain (backend peeche na reh
   jaye).
   - Expected: dono process band; koi orphan backend na chale.
3. App dobara kholo.
   - Expected: setting waisi ki waisi mile, dobara token/pairing na
     mangay, aur phone remote baghair re-pair kiye kaam kare
     (jab tak pairing expire na hui ho).
- Fail ho to report karo: konsi setting reset hui, backend band hua
  tha ya reh gaya, aur dobara kholne par kya manga gaya.

## 8. Uninstall / reinstall — settings preserved

1. Pehle step 7 wali setting note kar lo.
2. Windows Settings → Apps se PC Agent uninstall karo.
   - Expected: app uninstall ho jaye, koi error na aaye.
3. Wahi installer dobara chala kar install karo. SmartScreen
   "unknown publisher" aaye to **Run anyway** dabao (installer abhi
   unsigned hai, ye expected hai).
   - Expected: install mukammal ho, app khul jaye,
     `pc-agent-backend` process chal raha ho.
4. Settings check karo.
   - Expected: purani setting aur token mehfooz milein
     (`%APPDATA%\PC Agent` mein rehte hain, uninstall se delete nahi
     hote), dobara setup na karna pare.
- Fail ho to report karo: uninstall/install mein koi error, setting
  bachi ya nahi, aur app khulne par kya nazar aaya.

## Report ka format

Har fail par ye bhejo: step number, kya kiya, expected kya tha, asal
mein kya hua, error ka exact text ya screenshot (code/token chhupa
kar), aur waqt. Sab steps pass ho jayein to sirf ye kehna kaafi hai:
"checklist ke 8 steps pass", saath mein phone model/browser aur
Windows version.
