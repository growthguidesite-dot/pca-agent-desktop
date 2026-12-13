# Phase A — Exact-Reason Failure Audit (2026-12-13)

Usool: fail ho to khamoshi nahi, exact wajah + kya karna hai. Credits/quota masla nahi hai; verify par bharpoor istemal hoga.

## Is audit mein local fix ho gaya (push/deploy/release NAHI hua)
1. Mobile Stop jhoota dawa: `worker/src/index.js` call Stop (~line 1413) aur chat Stop (~line 2011) — pehle `/remote/stop` fail ho jaye tab bhi "Rok diya" keh deta tha. Ab sirf server `ok` par "Rok diya", warna "PC ka kaam rokna confirm nahi hua yaar: <asal wajah> — dobara Stop dabao ya PC par check karo."
2. Desktop history khamoshi: `src/bridge.js` loadHistory catch (~line 1336) — pehle khaali catch tha, history na aaye to wajah kahin nahi dikhti thi. Ab `#historyStatus` par wajah likhti hai.
Tests: Worker 67/67, backend 241/241 (assertions isi fix ke liye add hue). Ye local code hai, user ke phone/PC par abhi confirm nahi.

## Baqi khamoshi / generic wajah wali jaghain (agla bundle, abhi fix nahi)
### Desktop (src/bridge.js)
- :722 loadSkills fail — khaali catch, skills list khaali dikhegi, wajah nahi.
- :803 loadPersona fail — khaali catch, purana character dikhta rahega.
- :806 loadLive fail — khaali catch, live status purana/ghalat reh sakta hai.
- :812 loadMood fail — khaali catch, mood sync na ho to pata nahi chalega.
- :860 loadWishes fail — khaali catch, khwahishen gayab lag sakti hain.
- :1152 loadWorld fail — khaali catch, Meri Duniya purani haalat par atki rahegi.
- :349 quota fail — purani value rehti hai (maloomat ke liye theek, lekin "purana data" ka ishara nahi).
- :634 settings load fail — preview values reh jati hain, asal settings ka pata nahi.
- :688 memory load fail — purani list rehti hai, wajah nahi.
- :467 job poll fail — transient samajh kar khamoshi; backend mar jaye to system tick OFFLINE batata hai, lekin chal raha kaam atka lagega, wajah job card par nahi.
- Generic English toasts (wajah hai, lekin Roman Urdu nahi): :513 "Could not start", :588 "Microphone unavailable", :602 "Didn't hear anything", :653/:682/:701/:719/:729 "Save/Delete failed", :738 "Pairing failed — check Settings". Backend ka `d.error` aaye to woh dikhta hai, na aaye to ye generic English.
### Mobile remote (worker/src/index.js, remote page)
- :1859 screenshot/image load fail — image khamoshi se remove ho jati hai, wajah nahi.
- :1862 file download fail — khaali catch, tap par kuch nahi hota, wajah nahi.
- :2060 conversation sync fail — khaali catch; sync atke to phone purani guftagu dikhata rahega, ishara nahi.
- :1191 WebSocket message parse fail — khaali catch (zyada tar harmless).
- :1203 ws.onerror — sirf close, wajah status par nahi (reconnect logic alag hai).
### Backend (backend/*.py)
- bridge.py mein kai `except Exception: pass` (masalan :252, :277, :336, :619, :1018, :1109, :1340) — zyada tar cleanup/overlay type hain, lekin kuch user-visible haalat chhupa sakte hain; har ek ko alag jaanch kar "wajah log + status" karna baqi hai.
- pc_agent.py:811 "Worker call failed: {e}" aur :826 raw `str(e)` — asal wajah hai lekin raw English/technical, dost lehje mein tarjuma nahi.
### Pehle se maloom, Phase 2-4 mein hain (is audit mein nahi chhuye)
- Desktop voice boost nahi, mute button fake, kuch Settings switches fake.
- Remote design bundle publish nahi hua (secret nahi), /ui/manifest.json 404 — app built-in design par hai, ye mehfooz haalat hai lekin feature adhoora hai.
- Vision model purana/404 ka shak — asal screen par verify baqi.

## Theek jaghain (wajah pehle se saaf hai, saboot)
- Call mic permission: src/live-call.js:37-61 Roman Urdu wajah + Windows steps.
- Call token fail: live-call.js:56-61 mic se alag wajah.
- Mobile TTS provider 429/400: worker/src/index.js ~1117-1125 exact provider wajah.
- Search chain fail: searchWeb teeno provider fail hon tab hi nakami, gemini_error saath jata hai (~line 3760).
- Approval fail desktop: bridge.js:544-550 wajah ke saath toast.
