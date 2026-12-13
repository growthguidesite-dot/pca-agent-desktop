# Auto-update — PC Agent khud update hoga

Baray apps jaisa system: app khultay hi chup chaap check karta hai ke naya
version aaya hai ya nahi. Aaya ho to neechay corner mein chhota sa notice
aata hai, "Update available: vX — Update karo". Ek click, download hota hai
(percentage dikhta hai), install hota hai, app khud restart ho jata hai.
Installer dobara download karne ki zaroorat nahi.

Settings → General → "App update" mein haath se bhi check kar sakte hain.

## Faisla ho gaya hai: public releases repo, code private

User ne 2026-12-12 ko ye tareeqa chuna hai:

- **Code wala repo private rahega**: `growthguidesite-dot/pca-agent-desktop`
- **Alag public releases repo hoga**: `growthguidesite-dot/pca-agent-releases`
  Wahan sirf installer, us ki signature aur `latest.json` jayenge. Code
  wahan nahi jayega.
- App is address par `latest.json` dekhta hai:
  `https://github.com/growthguidesite-dot/pca-agent-releases/releases/latest/download/latest.json`
- Jo chahe installer download kar sakta hai, lekin app chalanay ke liye
  pairing aur owner ka account phir bhi chahiye, to koi aap ke PC tak
  nahi pohanch sakta.
- Har update par hamari signing key (minisign) ki mohar hoti hai. Public
  key app ke andar hai (`src-tauri/tauri.conf.json`), private key sirf
  GitHub secret mein hai. Signature match na ho to app update install
  nahi karta — yani koi nakli update nahi bhej sakta.
- Pehli martaba updater wala version (0.2.0) haath se install karna hoga.
  Us ke baad har update app ke andar se hoga.

## User ko sirf ye karna hai (ek martaba)

### 1. Public releases repo banayein

GitHub par naya repo banayein:

- Naam: `pca-agent-releases`
- **Public** rakhein
- Khaali rakhein, sirf ek README add kar dein (taake repo khaali na ho)

Ya agent ko ijazat dein, wo bana dega. (Abhi repo banaya nahi gaya, ye
bundled step mein hoga.)

### 2. Do GitHub secrets add karein

Code walay repo (`pca-agent-desktop`) mein:
Settings → Secrets and variables → Actions → New repository secret.

**Secret 1 — update signing key:**

- Naam: `TAURI_SIGNING_PRIVATE_KEY`
- Value: `~/workspace/projects/pca-agent/updater-private-key.txt` file ka
  poora content (ek lambi line hai). Ye file repo mein kabhi commit nahi
  hogi, `.gitignore` mein hai.
- Password wala secret zaroori nahi, key bina password ke bani hai.
  (`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` khaali chor dein.)

⚠️ Ye key gum ho gayi to installed apps ko phir kabhi update nahi bheja
ja sakega. File ko mehfooz jagah backup kar lein, kisi ko bhejein nahi.

**Secret 2 — releases repo mein likhne ka token:**

- Naam: `RELEASES_TOKEN`
- Value: ek fine-grained Personal Access Token (GitHub → Settings →
  Developer settings → Fine-grained tokens → Generate new token):
  - Repository access: **Only select repositories** → sirf
    `pca-agent-releases` chunein
  - Permissions → Repository permissions → **Contents: Read and write**
  - Baaki sab permissions band rakhein
- Ye token sirf releases repo mein release bana sakta hai, code walay
  repo ko haath nahi laga sakta.

### 3. Workflow file update karein

Agent ko `.github/workflows/` mein likhne ki ijazat nahi hai, is liye
`docs/windows-build-workflow.yml.txt` ka naya content haath se
`.github/workflows/windows-build.yml` mein paste karna hoga
(GitHub par file khol kar edit, ya local se commit).

Naye workflow mein: signing secret se build, `latest.json` banana (us ke
links releases repo ki taraf), aur release `pca-agent-releases` repo mein
publish karna `RELEASES_TOKEN` se — sirf haath se chalane par ya `v*` tag
par. Roz ke push par sirf build artifact banta hai, users ko aadha update
nahi jata.

## Naya version nikaalna (har update par)

1. Version barhayein in teen jagah, teeno mein ek jaisa:
   `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `package.json`
2. Push karein, phir tag lagayein, masalan pehli release ke liye:
   `git tag v0.2.0` aur `git push origin v0.2.0`
   (Ya GitHub Actions mein workflow haath se chalayein.)
3. Workflow installer + signature + `latest.json` ke saath
   `pca-agent-releases` mein GitHub Release bana dega.
4. Purani installed app agli martaba khulne par update ka notice degi.
   0.2.0 pehli martaba haath se install karna hoga; 0.2.1 se sab update
   app ke andar se honge.

## Kya abhi test nahi hua

- Updater asal Windows par abhi test nahi hua: pehle 0.2.0 install karke,
  phir 0.2.1 release karke dekhna hoga ke notice, download, install aur
  restart theek chalta hai.
- Releases repo abhi banaya nahi gaya aur secrets abhi add nahi hue, is
  liye endpoint abhi jawab nahi dega. App mein check fail ho to khamoshi
  se reh jata hai, koi error nahi dikhta; Settings mein haath se check
  karne par wajah nazar aati hai.
- Ye Windows code-signing (SmartScreen "unknown publisher") se alag hai.
  Update signature sirf update ki asaliyat sabit karta hai; SmartScreen
  warning pehli install par phir bhi aayegi jab tak code-signing
  certificate na ho.

## Installer lock fix (2026-12-13)

v0.2.3 haath se install karte waqt NSIS ne "Error opening file for
writing: ...\PC Agent\pc-agent-backend.exe" diya tha, kyunke purani
app aur backend sidecar chal rahe thay aur file lock thi. Fix:

- `src-tauri/windows/hooks.nsh` (Tauri `installerHooks`): install aur
  uninstall se pehle sirf "PC Agent.exe" aur "pc-agent-backend.exe"
  band hotay hain — pehle narmi se (window close), phir force, retry
  aur intezar ke saath taake file unlock ho jaye. User data
  (%APPDATA%\PC Agent) ko haath nahi lagta.
- Auto-update (`install_update` Rust mein): package pehle download
  aur verify hota hai, phir backend band hota hai, phir installer
  chalta hai. Pehle backend installer ke baad band hota tha, jo
  Windows par bohat dair thi. Install fail ho to backend dobara
  chala diya jata hai.
- Regression test: `tests/test_installer_hooks.py`.

Ye fix agli desktop release se lagega; tab tak manual install se
pehle PC Agent app band kar lena chahiye.
