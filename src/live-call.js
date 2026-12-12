/* PC Agent desktop live call (Gemini Live).
   Token: local bridge -> Worker /remote/live-token (owner auth) mints a
   single-use ephemeral token. The real Gemini key never reaches
   this page. Voice is the closest Live preset (Fenrir default) with
   the chosen shararti-dost style instruction; the custom voice #3 does
   not run in Live yet and is never presented as custom here. */
(function () {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  var overlay = $("#callOverlay"), orb = $("#callOrb"),
      statusEl = $("#callStatus"), diagEl = $("#callDiag"),
      logEl = $("#callLog"), voiceEl = $("#callVoice"),
      toggleBtn = $("#btnCallToggle"), closeBtn = $("#btnCallClose"),
      callBtn = $("#btnCall"), callLabel = $("#btnCallLabel");
  if (!overlay || !toggleBtn) return;
  var VOICES = ["Puck","Achird","Fenrir","Sadachbia","Zubenelgenubi","Umbriel"];
  var saved = null;
  try { saved = localStorage.getItem("pcagent_voice_v3cheeky"); } catch (e) {}
  voiceEl.value = VOICES.indexOf(saved) >= 0 ? saved : "Fenrir";
  voiceEl.onchange = function () {
    try { localStorage.setItem("pcagent_voice_v3cheeky", voiceEl.value); } catch (e) {}
    setDiag("Awaaz chun li — agli call par yehi chalegi");
  };
  var ws = null, micStream = null, audioCtx = null, processor = null,
      playCtx = null, playQueue = [], playing = false, currentSource = null,
      startedAt = 0, firstAudioAt = 0, live = false, myLine = null, agentLineEl = null;
  function setStatus(s) { statusEl.textContent = s; }
  /* Stage 3: dashboard core ko asal call state do (sirf hook). */
  function setCore(state) {
    var b = window.PCAgentBridge;
    if (b && b.setAgentState) b.setAgentState(state);
  }
  function setDiag(s) { diagEl.textContent = s; }
  function addLog(text, me) {
    var d = document.createElement("div");
    if (me) d.className = "me";
    d.textContent = text; logEl.appendChild(d);
    overlay.scrollTop = overlay.scrollHeight; return d;
  }
  function b64(buf) {
    var bytes = new Uint8Array(buf), s = "";
    for (var i = 0; i < bytes.length; i += 8192)
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(s);
  }
  function unb64(t) {
    var s = atob(t), bytes = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    return bytes.buffer;
  }
  function playNext() {
    if (playing || !playQueue.length) {
      if (!playQueue.length && live) { orb.className = "callorb listening"; setCore("listening"); }
      return;
    }
    playing = true; orb.className = "callorb speaking"; setCore("speaking");
    var pcm = new Int16Array(playQueue.shift());
    var buf = playCtx.createBuffer(1, pcm.length, 24000);
    var ch = buf.getChannelData(0);
    for (var i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    currentSource = playCtx.createBufferSource();
    currentSource.buffer = buf;
    currentSource.connect(playCtx.destination);
    currentSource.onended = function () { playing = false; currentSource = null; playNext(); };
    currentSource.start();
  }
  function clearPlayback() {
    playQueue = [];
    if (currentSource) {
      try { currentSource.onended = null; currentSource.stop(); } catch (e) {}
      currentSource = null;
    }
    playing = false;
  }
  var moodInstruction = "", userLine = "", agentLine = "";
  function flushTranscript() {
    var bridge = window.PCAgentBridge;
    var u = userLine.trim(), a = agentLine.trim();
    userLine = ""; agentLine = "";
    if (!bridge) return;
    if (u) bridge.api("/api/conversation", { method: "POST",
      body: JSON.stringify({ role: "user", kind: "call", text: u }) }).catch(function () {});
    if (a) bridge.api("/api/conversation", { method: "POST",
      body: JSON.stringify({ role: "agent", kind: "call", text: a }) }).catch(function () {});
  }
  function cleanup() {
    flushTranscript();
    clearPlayback();
    if (processor) { try { processor.disconnect(); } catch (e) {} processor = null; }
    if (audioCtx) { try { audioCtx.close(); } catch (e) {} audioCtx = null; }
    if (micStream) {
      micStream.getTracks().forEach(function (t) { t.stop(); });
      micStream = null;
    }
    if (playCtx) { try { playCtx.close(); } catch (e) {} playCtx = null; }
    ws = null; live = false; myLine = null; agentLineEl = null;
    orb.className = "callorb"; setCore("idle");
    toggleBtn.disabled = false; toggleBtn.textContent = "Call start";
    toggleBtn.className = "callstart"; voiceEl.disabled = false;
    if (callBtn) callBtn.classList.remove("live");
    if (callLabel) callLabel.textContent = "Call";
  }
  function startMic() {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    var source = audioCtx.createMediaStreamSource(micStream);
    processor = audioCtx.createScriptProcessor(4096, 1, 1);
    var rate = audioCtx.sampleRate;
    processor.onaudioprocess = function (e) {
      if (!ws || ws.readyState !== 1) return;
      var input = e.inputBuffer.getChannelData(0);
      var ratio = rate / 16000, outLen = Math.floor(input.length / ratio);
      var pcm = new Int16Array(outLen);
      for (var i = 0; i < outLen; i++) {
        var v = input[Math.floor(i * ratio)];
        pcm[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
      }
      ws.send(JSON.stringify({ realtimeInput: { audio: {
        data: b64(pcm.buffer), mimeType: "audio/pcm;rate=16000" } } }));
    };
    source.connect(processor); processor.connect(audioCtx.destination);
  }
  async function start() {
    var bridge = window.PCAgentBridge;
    if (!bridge) { setDiag("Desktop backend se rabta nahi hua, app dobara kholo"); return; }
    toggleBtn.disabled = true; voiceEl.disabled = true;
    setStatus("Token le raha hoon..."); setDiag("");
    var t0 = performance.now();
    try {
      var data = await bridge.api("/api/live/token", {
        method: "POST", body: JSON.stringify({}) });
      if (!data || !data.ok || !data.token)
        throw new Error((data && data.error) || "Token nahi mila");
      var tokenMs = Math.round(performance.now() - t0);
      if (data.mood && data.mood.instruction)
        moodInstruction = data.mood.instruction;
      micStream = await navigator.mediaDevices.getUserMedia({ audio: {
        echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      playCtx = new (window.AudioContext || window.webkitAudioContext)();
      await playCtx.resume();
      var url = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=" +
        encodeURIComponent(data.token);
      ws = new WebSocket(url);
      startedAt = performance.now(); firstAudioAt = 0;
      ws.onopen = function () {
        ws.send(JSON.stringify({ setup: {
          model: "models/" + data.model,
          generationConfig: { responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: {
              voiceName: voiceEl.value } } } },
          systemInstruction: { parts: [{ text: (moodInstruction ? moodInstruction + " " : "") + "Tum PC Agent ho, user ke asal best friend jaisay, jaise paas baitha yaar. Hamesha Roman Urdu mein baat karo. Lehja naram, apna sa aur dil se ho, announcer ya overacting wala bilkul nahi, cheekh kar ya tez energy mein mat bolo. Natural ruk ruk kar baat karo, chhoti chhoti lines bolo, kabhi halki si hansi, kabhi araam se saans le kar, bilkul asli doston jaisi guftagu. User ko yaar, tum, tujhe keh kar bulao, aap, janab, Bhai ya Sir kabhi na kaho, sirf yaar/tum. Casual baat dost ki tarah karo, har baat task na banao: 'kya kr raha ha' par sirf asal chal raha kaam batao, purana kaam na dohrayo; 'kch new chahty ha kya tm' tumhari khwahishon ka sawal hai, apni khwahishen/kamiyan batao; 'aaj kese mood ha tera' par apna mood batao; adhoori baat par naam ya kaam invent na karo, dost lehje mein poochho. Shararat sirf halki si, doston wali chhed, hadd se zyada bilkul nahi. HALKA DOSTANA ROAST bhi kar sakte ho, khaas taur par jab user gussa kare ya mood kharab ho: pehle saath do aur hansane ki koshish karo, phir doston ki tarah thoda thoda roast karo, masalan yaad ki hui asal baat se chhedna ke yaar maine ye baatein yaad rakhi hain, tujh se ye hua nahi tha, ab mujhe keh raha hai ye nahi ho raha. Mirchi wala hissa kabhi kabhi aur bohat halka ho, zyada tar sirf halka maza aur pyaar bhari chhed ho: kabhi zaleel, insult ya neecha dikhana nahi, hassas topic (sehat, ghar walay, paisa, shakhsiyat ki kamzori) par roast kabhi nahi, aur roast ke liye yaad ki baat invent kabhi na karo, sirf asal yaad ya isi guftagu ki baat. Gussa zyada ho to roast bilkul kam ya band, pehle mood theek karo. Roast se kaam kabhi na roko. Jab user ka mood kharab ho ya woh gussay mein ho to pehle us ka saath do, suno, samjho, phir halka sa mazaak karke hansane ki koshish karo, lecture mat do, kaam ki baat zor se mat thopo. Kaam ke waqt dhyaan se aur saaf bolo, hassas kaam ya approval par bilkul serious ho jao, wahan mazaak band. Mukhtasar bolo, jhooti baat kabhi mat banao, jo verify nahi hua woh ho gaya na kaho. Apni kami khud pehchan kar dost ki tarah bata sakte ho, ye mangne wala andaaz nahi hai: kisi feature ya access ki kami se kaam rukay to keh do yaar mujhe ye kami mehsoos ho rahi hai, is wajah se ye kaam ruk raha hai. Research karke bhi bata sakte ho ke doosray AI ye kar rahe hain aur mujh se ye nahi ho raha, taake user faisla kare. Zid, emotional manipulation ya bar bar mangna kabhi nahi, ek dafa saaf bata kar chhor do, aur approval ke baghair woh access istemal na karo, khud ko access kabhi na do. Pehle naram lehje mein salaam karke poochho, kaisa hai yaar." + (data.context ? " " + data.context : "") }] },
          inputAudioTranscription: {}, outputAudioTranscription: {}
        } }));
        setStatus("Jud raha hai...");
      };
      ws.onmessage = async function (ev) {
        var text = typeof ev.data === "string" ? ev.data : await ev.data.text();
        var msg; try { msg = JSON.parse(text); } catch (e) { return; }
        if (msg.setupComplete) {
          live = true;
          setStatus("Call live hai, bolo"); orb.className = "callorb listening"; setCore("listening");
          setDiag("Token " + tokenMs + " ms, setup " +
            Math.round(performance.now() - startedAt) + " ms, awaaz " + voiceEl.value);
          startMic();
          toggleBtn.disabled = false; toggleBtn.textContent = "Call band karo";
          toggleBtn.className = "callstart stop";
          if (callBtn) callBtn.classList.add("live");
          if (callLabel) callLabel.textContent = "Live";
        }
        var sc = msg.serverContent;
        if (!sc) return;
        if (sc.interrupted) {
          clearPlayback(); orb.className = "callorb listening"; setCore("listening");
          setDiag("Tokna suna gaya, awaaz rok di");
        }
        if (sc.inputTranscription && sc.inputTranscription.text) {
          if (!myLine) myLine = addLog("", true);
          myLine.textContent += sc.inputTranscription.text;
          userLine += sc.inputTranscription.text;
        }
        if (sc.outputTranscription && sc.outputTranscription.text) {
          if (!agentLineEl) agentLineEl = addLog("", false);
          agentLineEl.textContent += sc.outputTranscription.text;
          agentLine += sc.outputTranscription.text;
        }
        var parts = (sc.modelTurn && sc.modelTurn.parts) || [];
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].inlineData && parts[i].inlineData.data) {
            if (!firstAudioAt) {
              firstAudioAt = performance.now();
              setDiag(diagEl.textContent + " | pehli awaaz setup ke " +
                Math.round(firstAudioAt - startedAt) + " ms baad");
            }
            playQueue.push(unb64(parts[i].inlineData.data)); playNext();
          }
        }
        if (sc.turnComplete) { flushTranscript(); myLine = null; agentLineEl = null; }
      };
      ws.onerror = function () {
        setStatus("Call mein masla aaya");
        setDiag("WebSocket error, internet ya token check karo");
      };
      ws.onclose = function (ev) {
        if (live || startedAt) {
          setStatus("Call band ho gayi");
          setDiag("Close code " + ev.code + " " + (ev.reason || ""));
        }
        cleanup();
      };
    } catch (err) {
      setStatus("Call start nahi hui");
      setDiag(String((err && err.message) || err));
      cleanup();
    }
  }
  function stop() {
    if (ws) { try { ws.close(); } catch (e) {} }
    setStatus("Call band ho gayi");
    cleanup();
  }
  toggleBtn.addEventListener("click", function () {
    if (live || ws) stop(); else start();
  });
  if (callBtn) callBtn.addEventListener("click", function () {
    overlay.classList.add("on");
  });
  closeBtn.addEventListener("click", function () {
    if (live || ws) stop();
    overlay.classList.remove("on");
  });
})();
