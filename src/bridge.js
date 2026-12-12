/* PC Agent bridge: real data instead of preview demo values.
   Talks only to the local backend sidecar started by the Tauri shell.
   The shell picks a free port + per-launch token and hands both to this
   page via the get_bridge_info command; the fixed port below is only a
   dev fallback when the page runs outside Tauri. If the backend is
   unreachable the UI says OFFLINE honestly instead of inventing readings. */
(function () {
  "use strict";
  var BASE = "http://127.0.0.1:47831";
  var bridgeToken = "";
  var bridgeReady = (function discover(attempt) {
    var invoke = window.__TAURI__ && window.__TAURI__.core &&
      window.__TAURI__.core.invoke;
    if (!invoke) return Promise.resolve(false);
    return invoke("get_bridge_info").then(function (info) {
      if (info && info.port) {
        BASE = "http://127.0.0.1:" + info.port;
        bridgeToken = info.token || "";
        return true;
      }
      if (info && info.error) throw new Error(info.error);
      if (attempt < 40) return new Promise(function (res) {
        setTimeout(function () { res(discover(attempt + 1)); }, 250);
      });
      return false;
    }).catch(function () { return false; });
  })(0);
  var $ = function (s) { return document.querySelector(s); };
  var CIRC = 169.6, LIMITS = { cpu: 80, ram: 85, disk: 90 };
  var online = false, currentJob = null, pollTimer = null, seenEvents = 0;
  var seenRemoteJobs = {};

  function api(path, opts) {
    opts = opts || {};
    return bridgeReady.then(function () {
      opts.headers = Object.assign({ "Content-Type": "application/json",
        "X-PC-Agent-Bridge": "1", "X-PC-Agent-Token": bridgeToken },
        opts.headers || {});
      return fetch(BASE + path, opts).then(function (r) {
        return r.json().then(function (d) { d._httpStatus = r.status; return d; });
      });
    });
  }
  function toast(msg) {
    var t = $("#toast"); if (!t) return;
    t.textContent = msg; t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 3200);
  }
  function setStatus(text, ok) {
    var lbl = document.querySelector(".topbar .status .lbl");
    if (lbl) lbl.textContent = text;
    var dot = document.querySelector(".topbar .livedot");
    if (dot) dot.style.background = ok ? "" : "var(--red)";
  }
  function setLens(key, pct) {
    var ring = document.querySelector('[data-lens="' + key + '"]');
    var num = document.querySelector('[data-num="' + key + '"]');
    if (pct == null || isNaN(pct)) {  /* unknown: show —, never a fake number */
      if (ring) ring.style.strokeDashoffset = CIRC;
      if (num) num.textContent = "—";
      return;
    }
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    if (ring) ring.style.strokeDashoffset = (CIRC * (1 - pct / 100)).toFixed(1);
    if (num) num.textContent = pct + "%";
    var lens = ring ? ring.closest(".lens") : null;
    if (lens) lens.classList.toggle("danger", pct > LIMITS[key]);
  }
  function fmtUp(s) {
    s = Math.max(0, Math.floor(s));
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600),
        m = Math.floor((s % 3600) / 60), ss = s % 60;
    if (d > 0) return d + "d " + h + "h";
    if (h > 0) return h + ":" + String(m).padStart(2, "0");
    return m + ":" + String(ss).padStart(2, "0");
  }

  /* (a) real system readings every 2s while the window is visible */
  function clearSystem() {
    ["cpu", "ram", "disk"].forEach(function (k) { setLens(k, null); });
    var up = $("#uptime"); if (up) up.textContent = "—";
    var ring = document.querySelector('[data-lens="up"]');
    if (ring) ring.style.strokeDashoffset = CIRC;
  }
  function tickSystem() {
    if (document.visibilityState === "hidden") return;
    api("/api/system").then(function (d) {
      if (!d.ok) { clearSystem(); return; }
      online = true; setStatus("ONLINE", true);
      setLens("cpu", d.cpu); setLens("ram", d.ram); setLens("disk", d.disk);
      var up = $("#uptime");
      if (up) up.textContent = d.uptime_seconds == null ? "—" : fmtUp(d.uptime_seconds);
      var ring = document.querySelector('[data-lens="up"]');
      if (ring) {
        var pct = d.uptime_seconds == null ? 0 :
          Math.min(100, (d.uptime_seconds % 86400) / 864);
        ring.style.strokeDashoffset = (CIRC * (1 - pct / 100)).toFixed(1);
      }
    }).catch(function () {
      if (online) toast("Bridge offline — start the desktop app again");
      online = false; setStatus("OFFLINE", false); clearSystem();
    });
  }
  /* (c) real quota */
  function tickQuota() {
    api("/api/quota").then(function (d) {
      var q = d && d.quota; if (!q) return;
      var used = $("#qused"); if (used) used.textContent = q.brain_requests;
      var fill = $("#qfill");
      if (fill && q.brain_limit) fill.style.width =
        Math.min(100, 100 * q.brain_requests / q.brain_limit) + "%";
    }).catch(function () { /* not configured yet — keep last value */ });
  }
  window.PCAgentBridge = { api: api, toast: toast };
  tickSystem(); tickQuota();
  setInterval(tickSystem, 2000);
  setInterval(tickQuota, 15000);

  /* (b)+(e) command → live step lines → approval card → final answer only */
  function showStop(show) {
    var b = $("#btnSend"); if (!b) return;
    b.classList.toggle("stopping", !!show);
    b.type = show ? "button" : "submit";
    b.disabled = false;
    b.setAttribute("aria-label", show ? "Stop task" : "Send command");
    b.title = show ? "Stop" : "Send";
  }
  function showActivity(command) {
    showStop(true);
    var empty = $("#chatempty"); if (empty) empty.style.display = "none";
    var act = $("#activity"); act.hidden = false; act.classList.remove("finished");
    $("#usermsg").hidden = false;
    $("#userbubble").textContent = command;
    $("#actPlan").textContent = "";
    $("#actSteps").innerHTML = "";
    $("#reportBody").textContent = "";
    $("#stopped").classList.remove("show");
    $("#approval").classList.remove("show");
    $("#actLabel").textContent = "Thinking…";
    var orb = $("#orbwrap"); orb.setAttribute("data-state", "thinking");
    $("#orbstate").innerHTML = "<b>Thinking</b>";
    seenEvents = 0;
  }
  function addStepLine(text) {
    var li = document.createElement("li");
    li.className = "act-step";
    li.innerHTML = '<svg class="ic" viewBox="0 0 24 24"><path d="m4.5 12.5 5 5 10-11"/></svg><span></span><span class="st-time"></span>';
    li.querySelector("span").textContent = text;
    $("#actSteps").appendChild(li);
    $("#actLabel").textContent = text;
    var log = $("#chatlog"); log.scrollTop = log.scrollHeight;
  }
  function finishJob(job) {
    clearInterval(pollTimer); pollTimer = null; currentJob = null;
    showStop(false);
    $("#approval").classList.remove("show");
    $("#activity").classList.add("finished"); /* step lines disappear */
    $("#reportBody").textContent = job.answer || job.error || "Done.";
    var orb = $("#orbwrap");
    orb.setAttribute("data-state", job.status === "done" ? "done" : "idle");
    $("#orbstate").innerHTML = "<b>" + (job.status === "done" ? "Done" : "Ready") + "</b>";
    setTimeout(function () {
      orb.setAttribute("data-state", "idle");
      $("#orbstate").innerHTML = "<b>Ready</b>";
    }, 3200);
    tickQuota();
    var log = $("#chatlog"); log.scrollTop = log.scrollHeight;
  }
  function pollJob() {
    if (!currentJob) return;
    api("/api/jobs/" + currentJob).then(function (d) {
      if (!d.ok) return;
      var job = d.job;
      (job.events || []).slice(seenEvents).forEach(function (ev) {
        if (ev.kind === "step") addStepLine(ev.text);
      });
      seenEvents = (job.events || []).length;
      if (job.status === "awaiting_approval" && job.approval) {
        $("#approvalText").textContent = job.approval.question;
        $("#btnApprove").disabled = false; $("#btnReject").disabled = false;
        $("#approval").classList.add("show");
        $("#orbwrap").setAttribute("data-state", "approval");
        $("#orbstate").innerHTML = "<b>Waiting for approval</b>";
      } else {
        $("#approval").classList.remove("show");
      }
      if (["done", "failed", "stopped"].indexOf(job.status) >= 0) finishJob(job);
    }).catch(function () { /* transient; next poll retries */ });
  }
  /* Remote-phone jobs: the phone queues commands through the Worker and
     the backend runs them, but this UI only ever polled jobs it started
     itself, so phone chat/tasks never appeared on the desktop. Discover
     them and adopt the newest unseen one into the same activity view
     (approval/stop then work from the desktop too). */
  function discoverRemoteJobs() {
    if (currentJob || document.visibilityState === "hidden") return;
    api("/api/jobs").then(function (d) {
      if (!d.ok || currentJob) return;
      var remote = (d.jobs || []).filter(function (j) {
        return j.source === "remote-phone" && !seenRemoteJobs[j.id];
      });
      if (!remote.length) return;
      var job = remote[remote.length - 1];
      /* Older unseen remote jobs are history; only show the newest. */
      remote.forEach(function (j) { seenRemoteJobs[j.id] = true; });
      currentJob = job.id;
      var label = job.command === "__pc_agent_screen__"
        ? "Phone se screen manga" : "Phone: " + job.command;
      showActivity(label);
      pollTimer = setInterval(pollJob, 500); pollJob();
    }).catch(function () { /* backend offline; system tick reports it */ });
  }
  setInterval(discoverRemoteJobs, 2000);
  var form = $("#cmdform");
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var input = $("#cmdinput"), v = input.value.trim();
    if (!v || currentJob) return;
    if (!online) { toast("Backend is not ready yet — wait a moment or reopen the app"); return; }
    input.value = "";
    showActivity(v);
    api("/api/command", { method: "POST", body: JSON.stringify({ command: v }) })
      .then(function (d) {
        if (!d.ok) { toast(d.error || "Could not start"); finishJob({ status: "failed", answer: d.error }); return; }
        currentJob = d.job.id;
        pollTimer = setInterval(pollJob, 500); pollJob();
      })
      .catch(function () {
        finishJob({ status: "failed",
          answer: "Bridge is offline. The desktop shell starts it — reopen the app." });
      });
  });
  $("#cmdinput").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (form.requestSubmit) form.requestSubmit();
      else form.dispatchEvent(new Event("submit", { cancelable: true }));
    }
  });
  function decide(approved) {
    if (!currentJob) { toast("Koi task approval ka wait nahi kar raha"); return; }
    $("#btnApprove").disabled = true; $("#btnReject").disabled = true;
    api("/api/jobs/" + currentJob + "/approve",
        { method: "POST", body: JSON.stringify({ approved: approved }) })
      .then(function (d) {
        if (d.ok) {
          $("#approval").classList.remove("show");
          toast(approved ? "Approved — kaam aage badh raha hai" : "Rejected — ye step nahi chalega");
          $("#orbstate").innerHTML = "<b>Working</b>";
        } else {
          /* e.g. 409: job no longer awaiting (already decided/stopped) */
          toast(d.error || "Approval nahi gaya — dobara try karo");
          $("#btnApprove").disabled = false; $("#btnReject").disabled = false;
        }
        pollJob();
      })
      .catch(function () {
        toast("Bridge offline — approval nahi gaya");
        $("#btnApprove").disabled = false; $("#btnReject").disabled = false;
      });
  }
  var sendBtn = $("#btnSend");
  if (sendBtn) sendBtn.addEventListener("click", function () {
    if (!currentJob) return; /* send mode: form submit handles it */
    sendBtn.disabled = true;
    api("/api/jobs/" + currentJob + "/stop",
        { method: "POST", body: "{}" }).then(function (d) {
      toast(d.ok ? "Stopping…" : (d.error || "Stop failed"));
      sendBtn.disabled = false;
      pollJob();
    }).catch(function () { sendBtn.disabled = false; toast("Bridge offline"); });
  });
  /* Wired exactly once, to the real backend job. */
  $("#btnApprove").addEventListener("click", function () { decide(true); });
  $("#btnReject").addEventListener("click", function () { decide(false); });

  /* (d) push-to-talk mic → Worker STT → same command field */
  var mic = $("#micbtn"), recording = false;
  function micDown(e) {
    e.preventDefault();
    if (recording) return;
    api("/api/mic/start", { method: "POST", body: "{}" }).then(function (d) {
      if (!d.ok) { toast(d.error || "Microphone unavailable"); return; }
      recording = true; mic.classList.add("live");
      $("#orbwrap").setAttribute("data-state", "thinking");
      $("#orbstate").innerHTML = "<b>Listening</b>";
    }).catch(function () { toast("Bridge offline — mic unavailable"); });
  }
  function micUp(e) {
    e.preventDefault();
    if (!recording) return;
    recording = false; mic.classList.remove("live");
    $("#orbstate").innerHTML = "<b>Transcribing</b>";
    api("/api/mic/stop", { method: "POST", body: "{}" }).then(function (d) {
      $("#orbwrap").setAttribute("data-state", "idle");
      $("#orbstate").innerHTML = "<b>Ready</b>";
      if (!d.ok) { toast(d.error || "Didn't hear anything"); return; }
      $("#cmdinput").value = d.text;
      $("#cmdinput").focus();
      toast("Heard — check it, then Send");
      tickQuota();
    }).catch(function () { toast("Bridge offline — mic unavailable"); });
  }
  mic.addEventListener("pointerdown", micDown);
  mic.addEventListener("pointerup", micUp);
  mic.addEventListener("pointerleave", micUp);
  mic.addEventListener("pointercancel", micUp);

  /* (f) settings: load + save (token write-only) */
  function loadSettings() {
    api("/api/settings").then(function (d) {
      if (!d.ok) return;
      var s = d.settings;
      var url = $("#setWorkerUrl"); if (url) url.value = s.worker_url || "";
      var ts = $("#tokenStatus");
      if (ts) ts.textContent = s.token_set ? "saved (" + s.token_source + ")" : "not set";
      var ws = $("#workerStatus");
      if (ws) ws.textContent = (s.worker_url || "") +
        (s.token_set ? " · token saved" : " · token not set");
      document.querySelectorAll(".switch").forEach(function (sw) {
        var label = sw.getAttribute("aria-label") || "";
        var key = { "Voice commands": "microphone_enabled",
                    "Spoken replies": "voice_replies",
                    "Start with Windows": "startup_enabled",
                    "Keep PC awake": "keep_awake" }[label];
        if (key && typeof s[key] === "boolean")
          sw.setAttribute("aria-checked", s[key] ? "true" : "false");
      });
    }).catch(function () { /* offline; leave preview values */ });
  }
  loadSettings();
  var saveBtn = $("#btnSaveSettings");
  if (saveBtn) saveBtn.addEventListener("click", function () {
    var settings = { worker_url: $("#setWorkerUrl").value.trim() };
    document.querySelectorAll(".switch").forEach(function (sw) {
      var label = sw.getAttribute("aria-label") || "";
      var key = { "Voice commands": "microphone_enabled",
                  "Spoken replies": "voice_replies",
                  "Start with Windows": "startup_enabled",
                  "Keep PC awake": "keep_awake" }[label];
      if (key) settings[key] = sw.getAttribute("aria-checked") === "true";
    });
    var token = $("#setOwnerToken").value.trim();
    api("/api/settings", { method: "POST", body: JSON.stringify({
      settings: settings, owner_token: token || null }) })
      .then(function (d) {
        $("#setOwnerToken").value = "";
        toast(d.ok ? "Settings saved" : (d.error || "Save failed"));
        loadSettings(); tickQuota();
      }).catch(function () { toast("Bridge offline — settings not saved"); });
  });

  /* (f) memory view/delete — real Worker memories */
  function loadMemory() {
    api("/api/memory").then(function (d) {
      if (!d.ok || !Array.isArray(d.memories)) return;
      var list = $("#memlist"); if (!list) return;
      list.innerHTML = "";
      if (!d.memories.length) {
        list.innerHTML = '<div class="memitem"><span class="grow">No memories saved yet.</span></div>';
        return;
      }
      d.memories.forEach(function (m) {
        var row = document.createElement("div"); row.className = "memitem";
        var text = document.createElement("span"); text.className = "grow";
        text.textContent = m.value || m.key || JSON.stringify(m);
        row.appendChild(text);
        var edit=document.createElement("button"); edit.className="btn-ghost"; edit.textContent="Edit";
        edit.addEventListener("click",function(){ $("#memKey").value=m.key||""; $("#memValue").value=m.value||""; toast("Memory edit ke liye load ho gayi"); });
        row.appendChild(edit);
        if (m.id != null) {
          var del = document.createElement("button");
          del.className = "del"; del.setAttribute("aria-label", "Delete memory");
          del.innerHTML = '<svg class="ic" viewBox="0 0 24 24"><path d="M4 6.5h16M9.5 6V4h5v2M6.5 6.5l1 13h9l1-13"/></svg>';
          del.addEventListener("click", function () {
            api("/api/memory?id=" + encodeURIComponent(m.id), { method: "DELETE" })
              .then(function (r) { toast(r.ok ? "Memory deleted" : (r.error || "Delete failed")); loadMemory(); });
          });
          row.appendChild(del);
        }
        list.appendChild(row);
      });
    }).catch(function () { /* offline; keep preview list */ });
  }
  loadMemory();
  document.querySelectorAll('[data-sec="memory"]').forEach(function (b) {
    b.addEventListener("click", loadMemory);
  });


  var saveMemoryBtn=$("#btnSaveMemory");
  if(saveMemoryBtn) saveMemoryBtn.addEventListener("click",function(){
    var key=$("#memKey").value.trim(), value=$("#memValue").value.trim();
    if(!key||!value){toast("Memory key aur value dono likho");return;}
    api("/api/memory",{method:"POST",body:JSON.stringify({key:key,value:value,kind:"fact"})})
      .then(function(r){toast(r.ok?"Memory saved":(r.error||"Save failed")); if(r.ok){$("#memKey").value="";$("#memValue").value="";loadMemory();}});
  });
  function loadSkills(){
    api("/api/skills").then(function(d){
      var list=$("#skilllist"); if(!list||!d.ok) return; list.innerHTML="";
      if(!d.skills.length){list.innerHTML='<div class="memitem"><span class="grow">No skills yet.</span></div>';return;}
      d.skills.forEach(function(sk){
        var row=document.createElement("div");row.className="memitem";
        var text=document.createElement("span");text.className="grow";
        text.textContent=sk.name+" — "+sk.instruction+(sk.enabled===false?" (disabled)":" (enabled)");
        row.appendChild(text);
        var edit=document.createElement("button");edit.className="btn-ghost";edit.textContent="Edit";
        edit.addEventListener("click",function(){$("#skillName").value=sk.name;$("#skillInstruction").value=sk.instruction;$("#skillEnabled").checked=sk.enabled!==false;});
        row.appendChild(edit);
        var toggle=document.createElement("button");toggle.className="btn-ghost";toggle.textContent=sk.enabled===false?"Enable":"Disable";
        toggle.addEventListener("click",function(){api("/api/skills",{method:"POST",body:JSON.stringify({name:sk.name,instruction:sk.instruction,enabled:sk.enabled===false})}).then(function(){loadSkills();});});
        row.appendChild(toggle);
        var del=document.createElement("button");del.className="del";del.textContent="Delete";
        del.addEventListener("click",function(){api("/api/skills?id="+encodeURIComponent(sk.id),{method:"DELETE"}).then(function(r){toast(r.ok?"Skill deleted":"Delete failed");loadSkills();});});
        row.appendChild(del); list.appendChild(row);
      });
    }).catch(function(){});
  }
  var saveSkillBtn=$("#btnSaveSkill");
  if(saveSkillBtn) saveSkillBtn.addEventListener("click",function(){
    var name=$("#skillName").value.trim(), instruction=$("#skillInstruction").value.trim();
    if(!name||!instruction){toast("Skill name aur instruction dono likho");return;}
    api("/api/skills",{method:"POST",body:JSON.stringify({name:name,instruction:instruction,enabled:$("#skillEnabled").checked})})
      .then(function(r){toast(r.ok?"Skill saved":(r.error||"Save failed")); if(r.ok){$("#skillName").value="";$("#skillInstruction").value="";loadSkills();}});
  });
  loadSkills();
  document.querySelectorAll('[data-sec="skills"]').forEach(function(b){b.addEventListener("click",loadSkills);});

  /* (g) Phone Remote pairing — real Worker code + QR (token never in QR) */
  var pairTimer = null;
  function pair() {
    api("/api/remote/pair", { method: "POST", body: "{}" }).then(function (d) {
      if (!d.ok) { toast(d.error || "Pairing failed — check Settings"); return; }
      $("#paircode").textContent = d.code;
      var box = $("#qrbox");
      var svgOk = d.qr_svg && /^(<\?xml[^>]*\?>\s*)?<svg[\s>]/.test(d.qr_svg) &&
        !/<script|\son\w+\s*=|href\s*=\s*["']?\s*javascript:/i.test(d.qr_svg);
      if (box && svgOk) box.innerHTML = d.qr_svg;
      else if (box) {
        box.innerHTML = "";
        var p = document.createElement("p");
        p.style.cssText = "color:var(--dim);padding:12px";
        p.textContent = "Open on phone:";
        var span = document.createElement("span");
        span.className = "mono"; span.textContent = d.remote_url || "";
        p.appendChild(document.createElement("br")); p.appendChild(span);
        box.appendChild(p);
      }
      var phone = $("#btnPhone"); if (phone) phone.classList.add("linked");
      var expires = d.expires_at ? Date.parse(d.expires_at) : Date.now() + 86400000;
      clearInterval(pairTimer);
      pairTimer = setInterval(function () {
        var left = Math.max(0, Math.floor((expires - Date.now()) / 1000));
        var el = $("#pairtimer");
        if (el) el.textContent = String(Math.floor(left / 3600)).padStart(2, "0") +
          ":" + String(Math.floor((left % 3600) / 60)).padStart(2, "0") +
          ":" + String(left % 60).padStart(2, "0");
        if (!left) clearInterval(pairTimer);
      }, 1000);
      toast("Pairing code ready — scan with your phone");
    }).catch(function () { toast("Bridge offline — pairing unavailable"); });
  }
  $("#btnNewCode").addEventListener("click", function () { pair(); });
  $("#btnRevoke").addEventListener("click", function () {
    api("/api/remote/revoke", { method: "POST", body: "{}" }).then(function (d) {
      toast(d.ok ? "Phone access revoked" : (d.error || "Revoke failed"));
      $("#paircode").textContent = "— — —";
      var phone = $("#btnPhone"); if (phone) phone.classList.remove("linked");
    }).catch(function () { toast("Bridge offline"); });
  });

  /* Clear chat: view only, never memory; not while a job runs */
  var clearBtn = $("#btnClearChat");
  if (clearBtn) clearBtn.addEventListener("click", function () {
    if (currentJob) { toast("Task chal raha hai — pehle Stop karo ya khatam hone do"); return; }
    $("#activity").hidden = true;
    $("#usermsg").hidden = true;
    $("#userbubble").textContent = "";
    $("#actSteps").innerHTML = ""; $("#actPlan").textContent = "";
    $("#reportBody").textContent = "";
    $("#approval").classList.remove("show");
    $("#stopped").classList.remove("show");
    var empty = $("#chatempty"); if (empty) empty.style.display = "";
    /* Saved history screen se chhupa do (delete nahi), nayi baat par
       wapas dikhegi. Asal delete Settings > Chat history se hai. */
    var ids = (convSig || "").split(",").map(Number).filter(Boolean);
    historyHiddenUntil = ids.length ? Math.max.apply(null, ids) : 0;
    convSig = ""; renderSyncHistory([]);
    $("#cmdinput").value = ""; $("#cmdinput").focus();
    toast("Chat clear ho gayi — saved history Settings se clear hogi");
  });

  /* Voice character + live hub status */
  function loadPersona(){var sel=$("#personaSelect");if(!sel)return;api("/api/persona").then(function(d){if(d.ok&&d.persona){sel.value=d.persona.id;var st=$("#personaStatus");if(st)st.textContent=d.persona.name+" · mood/lehja on hai";}}).catch(function(){});}
  var personaSel=$("#personaSelect");
  if(personaSel)personaSel.addEventListener("change",function(){api("/api/persona",{method:"POST",body:JSON.stringify({persona:personaSel.value})}).then(function(d){toast(d.ok?("Voice character: "+d.persona.name):"Character change nahi hua");loadPersona();}).catch(function(){toast("Bridge offline — character change nahi hua");});});
  function loadLive(){api("/api/health").then(function(d){var el=$("#liveStatus");if(el)el.textContent=d.live&&d.live.connected?"Live phone connection on hai":"Live connection reconnect ho raha hai (fallback on)";}).catch(function(){});}
  loadPersona();loadLive();setInterval(loadLive,10000);

  /* Mood: Worker par save, PC aur phone dono par ek hi. Ek jagah
     badlo to doosri jagah poll/broadcast se badal jata hai. */
  function applyMood(m){var sel=$("#moodSelect");if(sel&&m)sel.value=m.id;var st=$("#moodStatus");if(st&&m)st.textContent=m.name+" \u00b7 PC aur phone dono par ek hi mood";}
  function loadMood(){api("/api/mood").then(function(d){if(d.ok)applyMood(d.mood);}).catch(function(){});}
  var moodSel=$("#moodSelect");
  if(moodSel)moodSel.addEventListener("change",function(){api("/api/mood",{method:"POST",body:JSON.stringify({mood:moodSel.value})}).then(function(d){if(d.ok){applyMood(d.mood);toast("Mood: "+d.mood.name+" \u2014 phone par bhi yehi ho gaya");}else toast("Mood change nahi hua");}).catch(function(){toast("Bridge offline \u2014 mood change nahi hua");});});
  loadMood();setInterval(loadMood,15000);

  /* History ka asal source DATABASE hai (agent wahan se parh kar
     seekhta hai). Local cache sirf offline dikhane aur outbox ke liye
     hai; backend database wali baatein cache mein merge kar deta hai
     (duplicate baghair), is liye screen par ek hi list render hoti hai. */
  var convAfter=0,convSig="",historyHiddenUntil=0;
  function renderSyncHistory(msgs){
    var box=$("#syncHistory");if(!box)return;
    var sig=msgs.map(function(m){return m.id;}).join(",");
    if(sig===convSig)return;convSig=sig;
    box.innerHTML="";
    var empty=$("#chatempty");
    if(empty&&msgs.length)empty.style.display="none";
    msgs.slice(-60).forEach(function(m){
      var div=document.createElement("div");
      div.className="syncmsg "+(m.role==="agent"?"agent":"user");
      var tag=document.createElement("span");tag.className="srclabel";
      var when=m.ts?new Date(m.ts*1000):null;
      tag.textContent=(m.source==="phone"?"Phone":"PC")+(m.kind==="call"?" \u00b7 Call":"")+
        (when?" \u00b7 "+when.toLocaleDateString()+" "+when.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}):"");
      var bub=document.createElement("span");bub.className="bubble";
      bub.textContent=m.text||"";
      div.appendChild(tag);div.appendChild(bub);box.appendChild(div);
    });
    var log=$("#chatlog");if(log)log.scrollTop=log.scrollHeight;
  }
  function loadHistory(){
    api("/api/history").then(function(d){
      if(!d.ok||!Array.isArray(d.messages))return;
      var msgs=d.messages.filter(function(m){return (m.id||0)>historyHiddenUntil;});
      renderSyncHistory(msgs);
      var st=$("#historyStatus");
      if(st)st.textContent=d.messages.length?
        d.messages.length+" messages database mein save hain"+(d.pending_sync?" ("+d.pending_sync+" bhejna baaki)":""):
        "Abhi koi history database mein save nahi hai";
    }).catch(function(){});
  }
  function syncConversation(){
    if(document.visibilityState==="hidden")return;
    api("/api/conversation?after="+convAfter+"&limit=100").then(function(d){
      if(d.ok&&Array.isArray(d.messages))
        d.messages.forEach(function(m){convAfter=Math.max(convAfter,m.id||0);});
      loadHistory();
    }).catch(function(){loadHistory();});
  }
  loadHistory();syncConversation();setInterval(syncConversation,5000);
  var clearHistBtn=$("#btnClearHistory");
  if(clearHistBtn)clearHistBtn.addEventListener("click",function(){
    if(!window.confirm("Saari chat history database se clear kar dun? Phone par bhi saaf ho jayegi, ye wapas nahi ayegi. Memory waisi ki waisi rahegi."))return;
    api("/api/history",{method:"DELETE"}).then(function(d){
      if(d.ok){convSig="";historyHiddenUntil=0;renderSyncHistory([]);
        var empty=$("#chatempty");if(empty)empty.style.display="";
        toast(d.db_cleared?"History database se clear ho gayi":"History is PC se clear ho gayi, database server miltay hi saaf ho jayegi");}
      else toast("History clear nahi hui");
      loadHistory();
    }).catch(function(){toast("Bridge offline \u2014 history clear nahi hui");});
  });
})();
