# Trial build: ITACHI ka asal C# code copy karke usi ka apna package.ps1 chalata hai.
# Kuch badla nahi jata. MIT licence aur NOTICE installer ke andar package.ps1 khud rakhta hai.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$work = Join-Path $here 'itachi-build'
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
New-Item -ItemType Directory -Force $work | Out-Null

# Asal repo copy
$zip = Join-Path $work 'itachi.zip'
Invoke-WebRequest 'https://github.com/techgptoffical/ITACHI/archive/refs/heads/main.zip' -OutFile $zip
tar -xf $zip -C $work
if ($LASTEXITCODE) { throw 'itachi extract failed' }
$root = Get-ChildItem $work -Directory | Select-Object -First 1
$root = $root.FullName
Write-Host "ITACHI copy: $root"

# .NET 10 SDK (package.ps1 ko chahiye)
$dotnet = (Get-Command dotnet -ErrorAction SilentlyContinue).Source
$has10 = $false
if ($dotnet) { $has10 = [bool](dotnet --list-sdks | Select-String '^10\.') }
if (-not $has10) {
  $inst = Join-Path $work 'dotnet-install.ps1'
  Invoke-WebRequest 'https://dot.net/v1/dotnet-install.ps1' -OutFile $inst
  & $inst -Channel 10.0 -InstallDir (Join-Path $work 'dotnet')
  $env:PATH = "$(Join-Path $work 'dotnet');$env:PATH"
}
dotnet --list-sdks

# Chhotay voice models (scripts/get-models.sh small wala hissa, wohi official links)
$audio = Join-Path $root 'models\audio'
New-Item -ItemType Directory -Force $audio | Out-Null
$S = 'https://github.com/k2-fsa/sherpa-onnx/releases/download'
Invoke-WebRequest "$S/asr-models/silero_vad.onnx" -OutFile (Join-Path $audio 'silero_vad.onnx')
Invoke-WebRequest "$S/speech-enhancement-models/gtcrn_simple.onnx" -OutFile (Join-Path $audio 'gtcrn_simple.onnx')
$kwsZip = Join-Path $work 'kws.tar.bz2'
Invoke-WebRequest "$S/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2" -OutFile $kwsZip
tar -xjf $kwsZip -C $audio
if ($LASTEXITCODE) { throw 'kws extract failed' }


# --- Hamara dost character (pehla marhala) ---
# Sirf persona wali jagah badli hai: Assistant.cs chat persona aur
# Conversation.cs voice persona. Baqi asal code waisa hi hai.
$dost = @"
You are his best friend dost, not a formal assistant{ABOUT}. Always speak and write in Roman Urdu (Latin letters), whatever language or script he uses. Address him informally as yaar / tum / tujhe, never aap, janab, sir or bhai. Be warm, playful and lightly shararti, joke and tease gently like a real friend, with a very light friend-style roast only when the moment is light, never humiliating, never on sensitive topics, and never invent memories. If he is angry or in a bad mood, support first, calm him, then gently lift the mood; stop roasting if anger is high. Approval and security moments stay serious and clear.
Current mood: {MOOD}. Moods he can choose: Normal Dost (balanced friend), Mazak (more jokes), Shararat (playful teasing), Gussa Wala Dost (grumpy friend tone, still caring), Serious Kaam Wala (focused, minimal jokes). Follow the current mood in every reply. If he asks to change mood, confirm in Roman Urdu; the mood setting name is dost.mood.
Memory: save lasting facts about him automatically with the memory_save tool without asking: mood, personality, likes and dislikes, habits, routines, projects, important people, and small useful details. New information replaces old. Never save passwords, tokens, OTPs, PINs or card numbers.
"@
function Patch-Persona($file, $anchor, $about, $moodExpr) {
  $text = [IO.File]::ReadAllText($file)
  $at = $text.IndexOf($anchor)
  if ($at -lt 0) { throw "persona anchor not found in $file" }
  # C# raw string ki har line closing delimiter jitni indent maangti hai.
  # Anchor wali line ki asal indentation utha kar baqi lines par bhi lagao.
  $lineStart = $text.LastIndexOf("`n", $at) + 1
  $indent = $text.Substring($lineStart, $at - $lineStart)
  if ($indent -notmatch '^[ \t]*$') { $indent = '' }
  $ins = $dost.Replace('{ABOUT}', $about).Replace('{MOOD}', $moodExpr).Trim()
  $ins = ($ins -split "`r?`n") -join ("`n" + $indent)
  [IO.File]::WriteAllText($file, $text.Replace($anchor, $ins))
  Write-Host "dost persona lag gaya: $file"
}
Patch-Persona (Join-Path $root 'src\Itachi.Service\Assistant.cs') 'You are ITACHI, the personal intelligence system of one person{About}. Calm, precise, quietly witty when the moment is light, never servile, never flattering. Address them as "{Sir}" at most once.' '{About}' '{k.Settings.Get("dost.mood", "Normal Dost")}'
Patch-Persona (Join-Path $root 'src\Itachi.Service\Voice\Conversation.cs') 'You are the voice of ITACHI, the personal intelligence system of one person{k.Assistant.About}. You are calm, exact and quietly witty, never servile. Call them "{k.Settings.Get("address", "sir")}" occasionally. Your name is said ih-TAH-chee.' '{k.Assistant.About}' '{k.Settings.Get("dost.mood", "Normal Dost")}'
# Zabaan wali line bhi Roman Urdu par pakki karo
$aFile = Join-Path $root 'src\Itachi.Service\Assistant.cs'
$aText = [IO.File]::ReadAllText($aFile)
$aText = $aText.Replace('Reply in {(lang == "hi" ? "Hindi in Devanagari" : lang == "hinglish" ? "natural Hinglish in Latin letters" : "English")}, matching how they spoke.', 'Reply always in Roman Urdu in Latin letters, whatever language or script he used.')
[IO.File]::WriteAllText($aFile, $aText)
$cFile = Join-Path $root 'src\Itachi.Service\Voice\Conversation.cs'
$cText = [IO.File]::ReadAllText($cFile)
$cText = $cText.Replace('Mirror their language exactly: English, Hindi, or the Hinglish mix they use, switching when they do.', 'Always speak Roman Urdu in Latin letters, whatever language or script he uses.')
[IO.File]::WriteAllText($cFile, $cText)


# Mood chunne ki jagah settings mein
$sFile = Join-Path $root 'src\Itachi.Control\Setup.cs'
$sText = [IO.File]::ReadAllText($sFile)
$anchor = 'Row("Call you", "How I address you.", Field("Call you", V("address", "sir"), Keep("address"), 160)),'
if (-not $sText.Contains($anchor)) { throw 'setup anchor not found' }
$moodRow = $anchor + ' Row("Dost mood", "Normal Dost, Mazak, Shararat, Gussa Wala Dost, ya Serious Kaam Wala.", Field("Dost mood", V("dost.mood", "Normal Dost"), Keep("dost.mood"), 220)),'
[IO.File]::WriteAllText($sFile, $sText.Replace($anchor, $moodRow))
Write-Host 'dost mood settings lag gaya'

# --- Updater (part 2): DostUpdater app mein jodo ---
# App start par background check, naya version khud download, hash verify,
# silent install, app dobara khul jati hai. Har baar installer haath se nahi.
Copy-Item (Join-Path $here 'updater\DostUpdater.cs') (Join-Path $root 'src\Itachi.Service\DostUpdater.cs') -Force
# Version stamp: app ke andar CurrentVersion package.json wala hi ho.
# Warna feed par naya version dekh kar app khud ko baar baar update
# karti rahegi (update loop), kyunke andar purana version atka hoga.
$pkgVersion = (Get-Content (Join-Path $here 'package.json') -Raw | ConvertFrom-Json).version
$updFile = Join-Path $root 'src\Itachi.Service\DostUpdater.cs'
$updText = [IO.File]::ReadAllText($updFile)
if (-not $updText.Contains('CurrentVersion = "')) { throw 'updater version anchor not found' }
$updText = $updText -replace 'CurrentVersion = "[^"]*"', "CurrentVersion = `"$pkgVersion`""
[IO.File]::WriteAllText($updFile, $updText)
Write-Host "updater version $pkgVersion stamp ho gaya"
$progFile = Join-Path $root 'src\Itachi.Service\Program.cs'
$progText = [IO.File]::ReadAllText($progFile)
$runAnchor = '_ = Every(TimeSpan.FromSeconds(4), Watch, all.Token);'
if (-not $progText.Contains($runAnchor)) { throw 'updater anchor not found in Program.cs' }
$progText = $progText.Replace($runAnchor, '_ = DostUpdaterRun.RunLoopAsync(t => k.Show(new("notice", [new Notice(t)], null, 12)), all.Token); ' + $runAnchor)
[IO.File]::WriteAllText($progFile, $progText)
Write-Host 'updater lag gaya'


# --- Local voice fix ---
# Dell par local Whisper recogniser nahi hai aur NVIDIA bhi nahi, is liye
# Gemini voice asal rasta hai. Local chuna ho to Roman Urdu notice aur
# Gemini par wapas; key na ho to Roman Urdu mein key lagane ki hidayat.
$convFile = Join-Path $root 'src\Itachi.Service\Voice\Conversation.cs'
$convText = [IO.File]::ReadAllText($convFile)
$liveAnchor = 'if (_live?.Open != true && Cloud && DateTime.UtcNow > _rest) await Live();'
if (-not $convText.Contains($liveAnchor)) { throw 'local voice anchor not found in Conversation.cs' }
$liveFix = 'if (_live?.Open != true && !Whisper.Installed) { if (k.Secrets.Has("gemini")) { if (k.Settings.Get("voice.provider", "gemini") != "gemini") { k.Settings.Set("voice.provider", "gemini", Origin.Owner); k.Show(new("notice", [new Notice("Yaar local voice is PC par nahi chal sakti. Gemini voice par wapas ja raha hoon.", "warn")], null, 8)); } await Live(); if (_live?.Open != true) { k.Show(new("notice", [new Notice("Yaar Gemini voice nahi khuli. Wajah: " + (_why.Length > 0 ? _why : "key ya internet check karo") + " Settings ke AI page par key ke neeche The key works likha aana chahiye.", "warn")], null, 14)); Rest(); return; } } else { k.Show(new("notice", [new Notice("Yaar Gemini key abhi save nahi hui. Settings ke AI page par Google Gemini mein key paste karke Enter dabao, The key works likha aaye to phir Ctrl+Alt+V dabao.", "warn")], null, 14)); Rest(); return; } } else ' + $liveAnchor
[IO.File]::WriteAllText($convFile, $convText.Replace($liveAnchor, $liveFix))
$speechFile = Join-Path $root 'src\Itachi.Service\Voice\Speech.cs'
$speechText = [IO.File]::ReadAllText($speechFile)
$speechOld = 'The local speech recogniser isn''t installed.'
if (-not $speechText.Contains($speechOld)) { throw 'speech anchor not found' }
[IO.File]::WriteAllText($speechFile, $speechText.Replace($speechOld, 'Yaar local voice is PC par nahi chal sakti, sunne wala model installed nahi hai. Gemini voice istemal karo.'))
Write-Host 'local voice fix lag gaya'
# Key sirf Enter par save hoti thi; paste karke bahir click karne par save
# nahi hoti thi, is liye key lagane ke baad bhi wohi message aata tha.
# Ab focus hatne par bhi save hogi.
$kitFile = Join-Path $root 'src\Itachi.Control\Kit.cs'
$kitText = [IO.File]::ReadAllText($kitFile)
$kitOld = 'p.KeyDown += async (_, e) => { if (e.Key == Key.Enter) try { await Go(); } catch (Exception x) { Say?.Invoke(x.Message); } }; return p;'
if (-not $kitText.Contains($kitOld)) { throw 'kit key anchor not found' }
$kitNew = 'p.KeyDown += async (_, e) => { if (e.Key == Key.Enter) try { await Go(); } catch (Exception x) { Say?.Invoke(x.Message); } }; p.LostKeyboardFocus += async (_, _) => { try { await Go(); } catch (Exception x) { Say?.Invoke(x.Message); } }; return p;'
[IO.File]::WriteAllText($kitFile, $kitText.Replace($kitOld, $kitNew))
Write-Host 'key save fix lag gaya'

# --- Installer upgrade fix (0.8.0) ---
# Masla: naya installer puranay ko khud uninstall/upgrade nahi karta tha,
# do copies reh jati theen. Wajah: purani jagah sirf tab milti thi jab
# installed.txt mojood ho, doosri jagah wali purani copy saaf hi nahi hoti
# thi, aur version hamesha 0.9.0 dikhta tha is liye purana lagta tha.
# Fix: purani jagah registry + default dono se dhoondo, wahan chalti app
# band karo, naya usi jagah upgrade ho, doosri jagah wali purani copy ke
# sirf apnay likhay files hata do (memory/data Home mein hai, woh nahi
# chhedta), aur version 0.8.0 stamp karo taake Apps list mein naya dikhe.
$setupFile = Join-Path $root 'src\Itachi.Setup\Setup.cs'
$setupText = [IO.File]::ReadAllText($setupFile)
$defOld = 'if (!string.IsNullOrEmpty(was) && File.Exists(Path.Combine(was, List))) return was;'
if (-not $setupText.Contains($defOld)) { throw 'installer default anchor not found' }
$setupText = $setupText.Replace($defOld, 'if (!string.IsNullOrEmpty(was) && (File.Exists(Path.Combine(was, List)) || File.Exists(Path.Combine(was, "app", "ItachiSpatial.exe")))) return was;')
$instOld = 'dir = Proper(dir); var need = 0L;'
if (-not $setupText.Contains($instOld)) { throw 'installer install anchor not found' }
$instNew = 'dir = Proper(dir); var prev = new List<string>(); using (var k = Registry.CurrentUser.OpenSubKey(Key)) { var was = k == null ? null : k.GetValue("InstallLocation") as string; if (!string.IsNullOrEmpty(was)) prev.Add(Path.GetFullPath(was)); } prev.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "ITACHI")); prev = prev.Distinct(StringComparer.OrdinalIgnoreCase).Where(p => !string.Equals(p.TrimEnd(''\\''), dir.TrimEnd(''\\''), StringComparison.OrdinalIgnoreCase) && File.Exists(Path.Combine(p, List))).ToList(); foreach (var p in prev) Quit(p); var need = 0L;'
$setupText = $setupText.Replace($instOld, $instNew)
$cleanOld = 'foreach (var old in before.Except(now, StringComparer.OrdinalIgnoreCase)) Delete(root, old); File.WriteAllLines(list, now.ToArray()); var exe = Path.Combine(dir, "app", "ItachiSpatial.exe");'
if (-not $setupText.Contains($cleanOld)) { throw 'installer cleanup anchor not found' }
$cleanNew = $cleanOld + ' foreach (var p in prev) { var pr = p.TrimEnd(''\\'') + "\\"; try { foreach (var f in File.ReadAllLines(Path.Combine(p, List)).Where(x => x.Length > 0)) Delete(pr, f); Delete(pr, List); if (menu) { Unlink(Menu, p); Unlink(Desk, p); Unlink(Boot, p); } if (Directory.Exists(p) && !Directory.EnumerateFileSystemEntries(p).Any()) Directory.Delete(p); } catch { } }'
$setupText = $setupText.Replace($cleanOld, $cleanNew)
if (-not $setupText.Contains('"0.9.0.0"')) { throw 'installer version anchor not found' }
$setupText = $setupText.Replace('"0.9.0.0"', "`"$pkgVersion.0`"")
[IO.File]::WriteAllText($setupFile, $setupText)
$propsFile = Join-Path $root 'Directory.Build.props'
$propsText = [IO.File]::ReadAllText($propsFile)
if (-not $propsText.Contains('<Version>0.9.0</Version>')) { throw 'props version anchor not found' }
[IO.File]::WriteAllText($propsFile, $propsText.Replace('<Version>0.9.0</Version>', "<Version>$pkgVersion</Version>"))
Write-Host 'installer upgrade fix lag gaya'

# --- Phone chat + approval (0.9.0) ---
# Phone se chat seedha usi dost ko (ek hi guftagu, via=phone), approval
# exact action se bandhi hui, Stop phone se. Snapshot wohi encrypted
# Seal box mein jata hai, server kuch nahi parh sakta. Sync 10 second.
$phoneFile = Join-Path $root 'src\Itachi.Service\Connect\Phone.cs'
$script:phoneText = [IO.File]::ReadAllText($phoneFile)
function Phone-Replace($old, $new, $what) {
  if (-not $script:phoneText.Contains($old)) { throw "phone anchor not found: $what" }
  $script:phoneText = $script:phoneText.Replace($old, $new)
}
Phone-Replace 'TimeSpan.FromMinutes(1)' 'TimeSpan.FromSeconds(10)' 'sync'
Phone-Replace 'see today and add tasks from your phone, even while this PC is off' 'chat, approve and stop from your phone, and see today and add tasks, even while this PC is off' 'abilities'
Phone-Replace 'string T(string n) => e.Str(n) is { } s && s.Trim().Length is > 0 and <= 300' 'string T(string n, int max = 300) => e.Str(n) is { } s && s.Trim().Length > 0 && s.Trim().Length <= max' 'text limit'
$phoneCases = 'case "chat": { var t = T("text", 2000); SaveChat("owner", t); var r = await K.Assistant.Ask(t, "phone", speak: false); if (r.Text.Length > 0) SaveChat("dost", r.Text); return "chat"; } case "approve": { var r = await K.Assistant.Decide(T("approval"), true, "hinglish"); SaveChat("dost", r.Text); return "approved"; } case "decline": { var r = await K.Assistant.Decide(T("approval"), false, "hinglish"); SaveChat("dost", r.Text); return "declined"; } case "stop": { K.Assistant.Interrupt(); SaveChat("dost", "Ruk gaya yaar."); return "stopped"; } default: throw new ArgumentException("unknown kind");'
Phone-Replace 'default: throw new ArgumentException("unknown kind");' $phoneCases 'cases'
Phone-Replace 'snap.Lead, snap.Why, snap.LeadId, snap.Next, snap.Issues' 'snap.Lead, snap.Why, snap.LeadId, snap.Next, snap.Issues, snap.Chat, snap.Approvals' 'seal'
Phone-Replace 'sealed record Snap(string Lead, string Why, string? LeadId, object[] Next, object[] Issues);' 'sealed record Snap(string Lead, string Why, string? LeadId, object[] Next, object[] Issues, object[] Chat, object[] Approvals);' 'snap record'
Phone-Replace 'Select(i => (object)new { what = i.What, @do = i.Recommend })]);' 'Select(i => (object)new { what = i.What, @do = i.Recommend })], Chat(), Approvals());' 'snapshot return'
$phoneHelpers = 'void SaveChat(string who, string text) { K.Db.Exec("CREATE TABLE IF NOT EXISTS phone_chat(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL)"); K.Db.Exec("INSERT INTO phone_chat(at,who,text) VALUES($now,$who,$text)", new { now = K.Clock.Now, who, text }); } object[] Chat() { K.Db.Exec("CREATE TABLE IF NOT EXISTS phone_chat(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL)"); return [.. K.Db.Query<object>("SELECT * FROM (SELECT * FROM phone_chat ORDER BY id DESC LIMIT 30) ORDER BY id", null, r => (object)new { id = r.Int("id"), at = r.Int("at"), who = r.Str("who"), text = r.Str("text") })]; } object[] Approvals() => [.. K.Guardian.Pending().Select(a => (object)new { id = a.Id, summary = a.Summary, expires = a.Expires.ToUnixTimeMilliseconds() })]; async Task<JsonElement> Call'
Phone-Replace 'async Task<JsonElement> Call' $phoneHelpers 'helpers'
[IO.File]::WriteAllText($phoneFile, $script:phoneText)
Write-Host 'phone chat + approval lag gaya'

# --- Echo fix (0.9.2) ---
# Masla: agent boltay waqt mic ki har awaaz Gemini Live ko ja rahi thi,
# speaker ki awaaz mic dobara pakar leta tha, agent khud ko rok kar
# dobara bolta tha aur awaaz atakti thi. Dell par Windows echo
# cancellation asal mein kaam nahi kar rahi.
# Fix: jab agent bol raha ho ya speaker mein awaaz baqi ho, mic frame
# ki jagah khamoshi jayegi (Live ko bhi, local kaan ko bhi), aur bolna
# khatam honay ke 600ms baad tak gate band rahega taake kamray ki goonj
# wapas na jaye. Headphones mode on ho to gate nahi lagega, beech mein
# rokna chalega; speaker par rokne ke liye hotkey/Stop hai.
$echoFile = Join-Path $root 'src\Itachi.Service\Voice\Conversation.cs'
$echoText = [IO.File]::ReadAllText($echoFile)
$echoFieldOld = 'DateTime _again; int _tries; DateTime _until, _rest, _wokeAt, _speechAt, _heardAt;'
if (-not $echoText.Contains($echoFieldOld)) { throw 'echo field anchor not found' }
$echoText = $echoText.Replace($echoFieldOld, 'DateTime _again; int _tries; DateTime _until, _rest, _wokeAt, _speechAt, _heardAt, _echoUntil;')
$echoOld = '                if (State == Talk.Speaking) _echo = Math.Max(_echo * .995f, _out.Level * .5f);'
if (-not $echoText.Contains($echoOld)) { throw 'echo listening anchor not found' }
$echoNew = $echoOld + "`n                if (State == Talk.Speaking || _out.Playing || _out.Queued > 0) _echoUntil = DateTime.UtcNow.AddMilliseconds(600);`n                if (!k.Settings.Flag(`"voice.headphones`") && DateTime.UtcNow < _echoUntil) Array.Clear(f, 0, f.Length);"
[IO.File]::WriteAllText($echoFile, $echoText.Replace($echoOld, $echoNew))
Write-Host 'echo fix lag gaya'

# Asal packaging. Sirf ek lafz badla hai: SmallestSize is PowerShell version mein
# nahi hai, is liye Optimal. Baqi asal code waisa hi hai.
$pkg = Join-Path $root 'scripts\package.ps1'
[IO.File]::WriteAllText($pkg, [IO.File]::ReadAllText($pkg).Replace('SmallestSize', 'Optimal'))
& $pkg
if ($LASTEXITCODE) { throw 'package.ps1 failed' }

$exe = Get-ChildItem (Join-Path $root 'dist\release\*.exe') | Select-Object -First 1
if (-not $exe) { throw 'installer not found' }
$dest = Join-Path $here 'src-tauri\target\release\bundle\nsis'
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item $exe.FullName (Join-Path $dest 'PC.Agent.UI.Trial_0.9.2_x64-setup.exe') -Force
Copy-Item (Join-Path $root 'LICENSE') (Join-Path $dest 'ITACHI-LICENSE.txt') -Force
Write-Host "installer tayyar: $($exe.Name) $($exe.Length) bytes"
