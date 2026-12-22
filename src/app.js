/* PC Agent nayi interface — sirf view switching + caption/status sync.
   Asal kaam bridge.js / live-call.js / perf.js / avatar-state.js ka hai;
   yahan koi nakli button ya nakli data nahi.
   Note: bridge.js #worldbox tabhi render karta hai jab #view-settings
   par .on class ho (purani layout mein worldbox Settings mein tha).
   Nayi layout mein worldbox Duniya panel mein hai, is liye panel
   dikhane ke liye .active istemal hota hai aur .on sirf bridge ke
   gate ke liye Duniya/Settings dono par lagti hai. */
(function () {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return document.querySelectorAll(s); };

  var VIEWS = ["home", "memory", "skills", "character", "town",
    "phone", "insights", "settings"];

  function showView(name) {
    if (VIEWS.indexOf(name) < 0) name = "home";
    VIEWS.forEach(function (v) {
      var el = $("#view-" + v);
      if (el) el.classList.toggle("active", v === name);
    });
    /* bridge ka worldbox gate (upar note dekho) */
    var sv = $("#view-settings");
    if (sv) sv.classList.toggle("on", name === "settings" || name === "insights");
    $$(".side .nav").forEach(function (b) {
      var on = b.getAttribute("data-view") === name;
      b.classList.toggle("on", on);
      if (on) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    if (name === "home") {
      var input = $("#cmdinput");
      if (input) input.focus();
    }
    if (name === "town") loadTown();
    if (name === "insights") loadWorldMonitor();
  }

  $$(".side .nav").forEach(function (b) {
    b.addEventListener("click", function () {
      showView(b.getAttribute("data-view"));
    });
  });

  /* Chaar circuits: asal panels kholtay hain, sajawati lines/boxes
     nahi. Memory/Skills/Character/Settings wohi views hain jin ke
     peeche asal endpoints hain (bridge.js). */
  $$(".circuit").forEach(function (b) {
    b.addEventListener("click", function () {
      showView(b.getAttribute("data-circuit"));
    });
  });

  function esc(t) {
    return String(t == null ? "" : t)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function bridgeApi(path) {
    var b = window.PCAgentBridge;
    if (!b || !b.api) return Promise.reject(new Error("bridge nahi"));
    return b.api(path);
  }

  /* Agent Town: asal jobs (/api/jobs) ki status board. Nakli
     agents nahi — har card ek asal job hai, status backend se. */
  var TOWN_STATUS = {
    queued: "Qataar mein", running: "Chal raha hai",
    awaiting_approval: "Approval chahiye", done: "Ho gaya",
    failed: "Fail ho gaya", stopped: "Rok diya"
  };
  function loadTown() {
    var box = $("#townlist");
    if (!box) return;
    bridgeApi("/api/jobs").then(function (d) {
      var jobs = (d && d.jobs) || [];
      if (!jobs.length) {
        box.innerHTML = '<div class="memitem"><span class="grow">' +
          "Abhi koi job record mein nahi hai, yaar. Kaam doge to " +
          "yahan asal status dikhega.</span></div>";
        return;
      }
      box.innerHTML = jobs.slice().reverse().map(function (j) {
        var last = (j.events && j.events.length)
          ? j.events[j.events.length - 1].text : "";
        var when = j.started_at
          ? new Date(j.started_at * 1000).toLocaleTimeString() : "";
        return '<div class="towncard town-' + esc(j.status) + '">' +
          '<div class="townhead"><b>' + esc(j.command || "Kaam") +
          '</b><span class="townstatus">' +
          esc(TOWN_STATUS[j.status] || j.status) + "</span></div>" +
          '<small>' + esc(j.source || "laptop") +
          (when ? " · " + esc(when) : "") +
          (j.approval && j.approval.question
            ? " · " + esc(j.approval.question) : "") +
          (last ? "<br>" + esc(last) : "") +
          (j.error ? "<br>" + esc(j.error) : "") +
          "</small></div>";
      }).join("");
    }).catch(function () {
      box.innerHTML = '<div class="memitem"><span class="grow">' +
        "Bridge offline hai, yaar — jobs ki asal haalat abhi nahi " +
        "mil rahi.</span></div>";
    });
  }
  var townBtn = $("#btnTownRefresh");
  if (townBtn) townBtn.addEventListener("click", loadTown);
  setInterval(function () {
    var v = $("#view-town");
    if (v && v.classList.contains("active") && !document.hidden)
      loadTown();
  }, 4000);

  /* World Monitor: /api/world ka asal data — research knowledge
     sources ke saath, aaj ki sargarmi, stats. Nakli globe nahi. */
  function loadWorldMonitor() {
    var box = $("#worldmonitor");
    if (!box) return;
    bridgeApi("/api/world").then(function (d) {
      var w = (d && d.world) || null;
      if (!w) throw new Error("world nahi");
      var html = "";
      var st = w.stats || {};
      html += '<div class="insstats">' +
        [["Knowledge", st.knowledge], ["Sabak", st.lessons],
         ["Khwahishen", st.wishes], ["Goals", st.goals],
         ["Skills", st.skills], ["Diary din", st.diary_days]
        ].map(function (pair) {
          return '<span class="chip cyan">' + esc(pair[0]) + " " +
            esc(pair[1] == null ? "—" : pair[1]) + "</span>";
        }).join("") + "</div>";
      var act = w.activity || {};
      if (act.now && act.now.label)
        html += '<div class="memitem"><span class="grow">Abhi: ' +
          esc(act.now.label) + "</span></div>";
      var know = w.knowledge || [];
      if (know.length) {
        html += "<h3 class=\"sect\">Research notes</h3>" +
          know.slice(0, 6).map(function (k) {
            var src = (k.sources || []).filter(function (x) {
              return x && x.url;
            }).map(function (x) {
              return ' <a class="wv-src" target="_blank" ' +
                'rel="noopener noreferrer" href="' + esc(x.url) +
                '">' + esc(x.title || x.url) + "</a>";
            }).join("");
            return '<div class="memitem"><span class="grow"><b>' +
              esc(k.title) + "</b> — " + esc(k.note) + src +
              "</span></div>";
          }).join("");
      } else {
        html += '<div class="memitem"><span class="grow">' +
          "Abhi research note koi nahi hai, yaar. Background " +
          "research chalegi to yahan asal notes ayenge.</span></div>";
      }
      if (act.today && act.today.length) {
        html += "<h3 class=\"sect\">Aaj ki sargarmi</h3>" +
          act.today.slice().reverse().slice(0, 8).map(function (t) {
            return '<div class="memitem"><span class="grow"><b>' +
              esc(t.label) + "</b>" +
              (t.detail ? " — " + esc(t.detail) : "") +
              "</span></div>";
          }).join("");
      }
      box.innerHTML = html;
    }).catch(function () {
      box.innerHTML = '<div class="memitem"><span class="grow">' +
        "Bridge offline hai, yaar — duniya ki asal haalat abhi " +
        "nahi mil rahi.</span></div>";
    });
  }

  /* Stage wala phone button asal Phone panel kholta hai.
     (.linked class bridge lagata hai jab phone pair ho.) */
  var phone = $("#btnPhone");
  if (phone) phone.addEventListener("click", function () { showView("phone"); });

  /* Generic .switch toggle — purani index.html ki inline script ye
     karti thi, bridge sirf aria-checked parhta hai (Save par).
     notifySwitch aur perf switches ke apne handler hain
     (bridge.js / perf.js), unhein yahan haath nahi lagana warna
     double toggle hoga. */
  $$(".switch").forEach(function (sw) {
    if (sw.id === "notifySwitch" || sw.id.indexOf("perf") === 0) return;
    sw.addEventListener("click", function () {
      sw.setAttribute("aria-checked",
        sw.getAttribute("aria-checked") === "true" ? "false" : "true");
    });
  });

  /* Caption + status sync: wohi asal agent-state event jo bridge
     bhejta hai. Caption sirf haalat ki dostana line hai, kaam ka
     nakli dawa nahi — asal tafseel chat mein aati hai. */
  var CAPTIONS = {
    idle: "Batao yaar, aaj kya karna hai? Main sun raha hoon.",
    listening: "Sun raha hoon, yaar — bolo.",
    thinking: "Ek second, soch raha hoon…",
    speaking: "Bol raha hoon, suno zara.",
    working: "Kaam par hoon, yaar — steps chat mein dikhenge.",
    approval: "Ruko yaar, is ke liye tumhari approval chahiye — chat mein dekho.",
    done: "Ho gaya, yaar. Aur batao?",
    offline: "Rabta toot gaya hai, yaar — dobara jodne ki koshish kar raha hoon."
  };
  var caption = $("#stageCaption");
  document.addEventListener("pcagent:agent-state", function (ev) {
    var state = ev && ev.detail && ev.detail.state;
    if (caption && CAPTIONS[state]) caption.textContent = CAPTIONS[state];
  });

  showView("home");
  window.PCAgentApp = { showView: showView };
})();
