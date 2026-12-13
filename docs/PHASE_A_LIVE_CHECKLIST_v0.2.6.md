# Phase A Live Checklist — v0.2.6 (tumhare PC par)

Installer: https://github.com/growthguidesite-dot/pca-agent-releases/releases/download/v0.2.6/PC.Agent_0.2.6_x64-setup.exe

Har step par sirf teen cheezain bhejna: **pass / fail**, fail ho to **screenshot + exact error jo screen par likha aaya**. Andaza mat lagana, jo dikha wohi bhejna.

## 1. Purani app khuli rakh kar install
- **Karna hai:** PC Agent purani wali khuli rakho, band mat karo. Upar wala installer chalao, install mukammal honay do.
- **Sahi natija:** Koi "Error opening file for writing" nahi aayega. Install ho jayega, app khud band/khul sakti hai. Version v0.2.6 dikhega (Settings/About mein).
- **Fail ho to bhejna:** Error wali screen ka screenshot, error ka exact text.

## 2. Call par mic
- **Karna hai:** App mein Call dabao, bolo "yaar sun raha hai?"
- **Sahi natija:** "permission denied" nahi aayega. Call isi chat ke andar chalegi, naya panel nahi khulega, dost awaaz mein jawab dega aur baat chat mein likhi bhi jayegi.
- **Fail ho to bhejna:** Screen ka screenshot + jo error/status likha aaya woh exact. Awaaz aayi ya sirf text, ye bhi batao.

## 3. cmd approval mein asal command
- **Karna hai:** Chat mein likho: "cmd khol kar ipconfig type kar ke Enter dabao"
- **Sahi natija:** Approval card aayega aur us par asal command (ipconfig) saaf likhi hogi. Approve dabaye baghair kuch execute nahi hoga. Reject dabao to kaam ruk jayega.
- **Fail ho to bhejna:** Approval card ka screenshot. Agar bina approval command chal gayi to foran batao, ye sab se serious fail hai.

## 4. Phone approval mein asal step
- **Karna hai:** Phone remote se koi hassas kaam do, masalan: "Desktop par test-delete.txt file bana kar phir delete kar do" (delete par approval aayegi).
- **Sahi natija:** Phone par approval mein asal step likha hoga ke kya delete honay wala hai. Andha Approve nahi hoga. Agar step ki tafseel na mile to Approve band hoga, sirf Reject chalega.
- **Fail ho to bhejna:** Phone approval screen ka screenshot.

## 5. Duplicate message nahi
- **Karna hai:** Chat mein "kia kr rhy ho" bhejo. Phir wohi message dobara bhejo.
- **Sahi natija:** Har dafa tumhara message ek dafa, jawab ek dafa. Wohi purana VS Code wala kaam dobara shuru nahi hoga, dost ki tarah jawab aayega.
- **Fail ho to bhejna:** Chat ka screenshot jahan duplicate dikhe.

## 6. Chhoti baat par control bar nahi
- **Karna hai:** Chat mein "tera mood kesa ha" bhejo, screen ko dekho.
- **Sahi natija:** Sirf chat jawab aayega. Upar "Control mujhe do" wali patti/bar nahi aayegi, mouse nahi hilega.
- **Fail ho to bhejna:** Bar aaye to usi waqt screenshot.

## 7. Pairing code reload par zinda
- **Karna hai:** App se phone pairing code/QR lo, phone par remote kholo, phir page reload (refresh) karo.
- **Sahi natija:** Reload ke baad bhi remote juda rahega, dobara code nahi mangega.
- **Fail ho to bhejna:** Reload ke baad jo screen aayi us ka screenshot.

## 8. Gold rate source ke saath
- **Karna hai:** Chat mein poochho: "Pakistan mein aaj sona per tola kitne ka hai, source ke saath batao"
- **Sahi natija:** Rate ke saath tareekh aur source ka naam/link aayega. Sunday ko market band hoti hai, to aakhri market din ka rate tareekh ke saath aana chahiye, aaj ka jhoota dawa nahi.
- **Fail ho to bhejna:** Jawab ka screenshot, exact text. Agar "baad mein check kar loon ga" ya English error aaye to woh bhi screenshot.

## 9. Call par VS Code
- **Karna hai:** Call par bolo: "VS Code kholo" (agar pehle se khula hai to bolo "VS Code mein testing folder kholo").
- **Sahi natija:** "Mere paas system access nahi hai" kabhi nahi kahega. VS Code asal mein khulega (pehle se khula ho to wohi window samne aayegi, doosri nahi khulegi), phir dost bolega ke khul gaya. Na khule to asal wajah bolega.
- **Fail ho to bhejna:** Call transcript/chat ka screenshot + VS Code khula ya nahi, ye batao.

## Natija bhejna
Har number ke samne pass/fail likh kar bhejo, masalan: "1 pass, 2 fail (screenshot), 3 pass..." Jo fail hoga, agla fix wohi hoga — naya feature nahi.
