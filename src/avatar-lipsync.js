/* PC Agent avatar lipsync (prototype, 2026-12-15).
   Asal assistant audio playback se chalega, mic se nahi. Pehla stage
   Web Audio analyser ki volume se jaw/mouth; ye phoneme lipsync NAHI
   hai. Doosra stage viseme timing (AA EE OH OU FV MBP) jab transcription
   timing mile. Interrupted par foran band.
   live-call.js ke playback analyser se juda hai: sirf assistant
   awaaz, mic se kabhi nahi, interrupted par foran band. */
(function (global) {
  "use strict";
  /* Model blendshape naam: Nova GLB ke asal morph names (66 morphs).
     Volume-driven viseme approximation hai, phoneme-perfect nahi:
     asal awaaz ki bulandi se aa/E/jawOpen banta hai. */
  var VISEMES = {
    AA: "aa", EE: "E", OH: "oh", OU: "ou",
    FV: "FF", MBP: "PP", SIL: "sil"
  };
  var mouth = 0, level = 0, speaking = false;

  function clamp01(v) {
    v = Number(v);
    if (!isFinite(v)) return 0;
    return Math.max(0, Math.min(1, v));
  }
  /* Analyser ke time-domain samples se RMS volume 0-1. */
  function volumeFromSamples(samples) {
    if (!samples || !samples.length) return 0;
    var sum = 0;
    for (var i = 0; i < samples.length; i++) {
      var s = samples[i] / 128 - 1;
      sum += s * s;
    }
    return clamp01(Math.sqrt(sum / samples.length) * 3.2);
  }
  /* Volume ko munh ki harkat mein badlo: tez khulay, naram band ho. */
  function tick(vol, dt) {
    level = clamp01(vol);
    var target = speaking ? Math.min(1, level * 1.25) : 0;
    var rate = target > mouth ? 18 : 10;
    mouth += (target - mouth) * Math.min(1, (dt || 0.016) * rate);
    if (mouth < 0.001) mouth = 0;
    if (global.PCAgentAvatarState) {
      global.PCAgentAvatarState.setMouthOpen(mouth);
      global.PCAgentAvatarState.setSpeakingLevel(speaking ? level : 0);
    }
    return mouth;
  }
  function startSpeaking() { speaking = true; }
  function stopSpeaking() { /* interrupted / turnComplete: foran band */
    speaking = false;
    mouth = 0; level = 0;
    if (global.PCAgentAvatarState) {
      global.PCAgentAvatarState.setMouthOpen(0);
      global.PCAgentAvatarState.setSpeakingLevel(0);
    }
  }
  /* Blendshape weights jo renderer model par lagaye. Volume stage mein
     sirf jaw + AA; viseme naam tab jab timing wala stage aye. */
  function weights(viseme) {
    var out = { jawOpen: mouth * 0.55 };
    if (viseme && VISEMES[viseme]) out[VISEMES[viseme]] = mouth;
    else out[VISEMES.AA] = mouth * 0.8;
    return out;
  }

  var api = { VISEMES: VISEMES, volumeFromSamples: volumeFromSamples,
    tick: tick, startSpeaking: startSpeaking,
    stopSpeaking: stopSpeaking, weights: weights,
    getMouthOpen: function () { return mouth; },
    isSpeaking: function () { return speaking; } };
  global.PCAgentAvatarLipsync = api;
  if (typeof module !== "undefined" && module.exports)
    module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
