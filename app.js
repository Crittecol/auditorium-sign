(function () {
  "use strict";

  var params = new URLSearchParams(location.search);
  var cfg = Object.assign({}, window.SIGN_CONFIG || {});

  // ---- settings ------------------------------------------------------------
  function num(name, fallback) {
    var v = params.get(name);
    return v !== null && v !== "" && !isNaN(+v) ? +v : fallback;
  }

  var auditorium = getAuditorium();
  var demo = params.has("demo");
  var endBufferMin = num("buffer", cfg.NOW_PLAYING_END_BUFFER_MIN != null ? cfg.NOW_PLAYING_END_BUFFER_MIN : 10);
  var refreshSec = Math.max(30, num("refresh", cfg.REFRESH_SEC || 120));
  var reloadHours = num("reload", cfg.RELOAD_HOURS || 6);
  var showPrivate = params.has("private") ? params.get("private") !== "0" : !!cfg.SHOW_PRIVATE;
  var apiBase = (cfg.API_BASE || "https://api.us.veezi.com").replace(/\/+$/, "");
  var token = getToken();

  // Auditorium number: ?screen=N, ?a=N, or the last numeric path segment (/repo/3)
  function getAuditorium() {
    var q = params.get("screen") || params.get("a") || params.get("auditorium");
    if (q && /^\d+$/.test(q)) return String(+q);
    var segs = location.pathname.split("/").filter(Boolean);
    for (var i = segs.length - 1; i >= 0; i--) {
      if (/^\d+$/.test(segs[i])) return String(+segs[i]);
    }
    return null;
  }

  function getToken() {
    var t = params.get("token");
    try {
      if (t) localStorage.setItem("veeziToken", t);
      return t || cfg.VEEZI_TOKEN || localStorage.getItem("veeziToken") || "";
    } catch (e) {
      return t || cfg.VEEZI_TOKEN || "";
    }
  }

  // ---- DOM -----------------------------------------------------------------
  var $ = function (id) { return document.getElementById(id); };
  var el = {
    sign: $("sign"), backdrop: $("backdrop"), poster: $("poster"),
    posterFallback: $("poster-fallback"), theater: $("theater"), clock: $("clock"),
    title: $("title"), meta: $("meta"), showLabel: $("show-label"),
    showTime: $("show-time"), later: $("later"), status: $("status"),
  };

  el.theater.textContent = (cfg.THEATER_LABEL || "THEATER {n}").replace("{n}", auditorium || "?");

  // ---- time helpers ---------------------------------------------------------
  // Veezi times are site-local with no zone ("2025-06-28T17:00:00"); JS parses
  // those as local time, so the sign's clock/timezone must match the theater.
  function parseTime(s) { return s ? new Date(s) : null; }

  // The advertised show time is when the pre-show starts.
  function showTime(s) { return parseTime(s.PreShowStartTime) || parseTime(s.FeatureStartTime); }

  // "Now Playing" lasts until show time + film runtime - buffer.
  function playingUntil(s) {
    var film = state.films[s.FilmId];
    var runMin = film && film.Duration;
    if (!runMin) {
      var fs = parseTime(s.FeatureStartTime), fe = parseTime(s.FeatureEndTime);
      runMin = fs && fe ? (fe - fs) / 60e3 : 120;
    }
    return new Date(showTime(s).getTime() + (runMin - endBufferMin) * 60e3);
  }

  // Current wall-clock time at the theater, as a Date whose local fields read
  // as theater time. Veezi times are theater-local with no zone, so comparing
  // against this keeps the sign right even if the player is set to UTC.
  var timeZone = params.get("tz") || cfg.TIME_ZONE || "";
  var tzFmt = null;
  try {
    if (timeZone) {
      tzFmt = new Intl.DateTimeFormat("en-US", {
        timeZone: timeZone, hourCycle: "h23", year: "numeric", month: "numeric",
        day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
      });
    }
  } catch (e) { console.warn("Bad TIME_ZONE " + timeZone + ", using device time"); }

  function theaterNow() {
    if (!tzFmt) return new Date();
    var p = {};
    tzFmt.formatToParts(new Date()).forEach(function (x) { p[x.type] = +x.value; });
    return new Date(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  }

  // Formatted by hand: kiosk players (e.g. Yodeck on Raspberry Pi) often run
  // with a 24-hour or "C" locale, so toLocaleTimeString can't be trusted.
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function fmtTime(d) {
    var h = d.getHours(), m = d.getMinutes();
    return (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + " " + (h < 12 ? "AM" : "PM");
  }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function dayLabel(d, now) {
    if (sameDay(d, now)) return "";
    var tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
    if (sameDay(d, tomorrow)) return "Tomorrow";
    return DAYS[d.getDay()] + ", " + MONTHS[d.getMonth()] + " " + d.getDate();
  }

  function fmtRating(r) {
    if (!r) return "";
    r = String(r).trim();
    var m = r.match(/^(PG|NC)\s*-?\s*(13|17)$/i);
    return m ? m[1].toUpperCase() + "-" + m[2] : r.toUpperCase();
  }

  function fmtRuntime(min) {
    if (!min) return "";
    var h = Math.floor(min / 60), m = min % 60;
    return (h ? h + "h " : "") + (m ? m + "m" : "");
  }

  // ---- data ------------------------------------------------------------------
  var state = { screen: null, sessions: [], films: {}, posters: {}, lastOk: null, error: null };
  var CACHE_KEY = "signCache:" + auditorium;

  function api(path) {
    return fetch(apiBase + path, {
      headers: { VeeziAccessToken: token, Accept: "application/json" },
      cache: "no-store",
    }).then(function (r) {
      if (!r.ok) throw new Error("Veezi " + r.status + " on " + path);
      return r.json();
    });
  }

  function findScreen(screens) {
    var n = auditorium;
    var byNumber = screens.filter(function (s) { return String(s.ScreenNumber).trim() === n; })[0];
    if (byNumber) return byNumber;
    var byName = screens.filter(function (s) {
      var m = String(s.Name || "").match(/(\d+)\s*$/);
      return m && String(+m[1]) === n;
    })[0];
    if (byName) return byName;
    return screens.filter(function (s) { return String(s.Id) === n; })[0] || null;
  }

  function getFilm(id) {
    if (state.films[id]) return Promise.resolve(state.films[id]);
    return api("/v4/film/" + encodeURIComponent(id)).then(function (f) {
      state.films[id] = f;
      return f;
    });
  }

  // Poster lookup from the public ticketing page: { normalized title: url }
  var POSTER_TTL = 30 * 60e3;
  var postersAt = 0;

  function normTitle(t) {
    return String(t || "").toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9]+/g, " ").trim();
  }

  function refreshPosters() {
    var base = (cfg.TICKETING_BASE || "").replace(/\/+$/, "");
    var site = params.get("site") || cfg.TICKETING_SITE_TOKEN;
    if (!base || !site || Date.now() - postersAt < POSTER_TTL) return Promise.resolve();
    return fetch(base + "/sessions/?siteToken=" + encodeURIComponent(site), { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("Ticketing " + r.status);
        return r.text();
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, "text/html");
        var map = {};
        Array.prototype.forEach.call(doc.querySelectorAll('img[src*="Media/Poster"]'), function (img) {
          var src = img.getAttribute("src");
          var code = (src.match(/[?&]code=([^&]+)/) || [])[1];
          var key = normTitle(img.getAttribute("alt"));
          if (!code || !key || map[key]) return;
          map[key] = base + "/Media/Poster?siteToken=" + encodeURIComponent(site) +
            "&code=" + encodeURIComponent(code) + "&isHighRes=true";
        });
        if (Object.keys(map).length) state.posters = map;
        postersAt = Date.now();
      })
      .catch(function (e) { console.warn("Poster lookup failed:", e); });
  }

  function posterFor(film, session) {
    return state.posters[normTitle(film && film.Title)] ||
      state.posters[normTitle(film && film.ShortName)] ||
      state.posters[normTitle(session && session.Title)] ||
      (film && (film.FilmPosterUrl || film.FilmPosterThumbnailUrl)) || null;
  }

  function refresh() {
    if (demo) return Promise.resolve(loadDemo()).then(render);
    if (!auditorium) return fail("No auditorium number. Use …/1 or ?screen=1");
    if (!token) return fail("No Veezi token. Add ?token=YOUR_TOKEN to the URL or set it in config.js");

    var screenP = state.screen ? Promise.resolve(state.screen) : api("/v1/screen").then(function (screens) {
      var s = findScreen(screens || []);
      if (!s) throw new Error("No screen matching auditorium " + auditorium);
      state.screen = s;
      return s;
    });

    return screenP
      .then(function (screen) { return api("/v1/session").then(function (all) { return [screen, all]; }); })
      .then(function (res) {
        var screen = res[0];
        var sessions = (res[1] || []).filter(function (s) {
          return s.ScreenId === screen.Id &&
            (showPrivate || s.ShowType !== "Private") &&
            s.Status !== "Planned";
        });
        sessions.sort(function (a, b) { return showTime(a) - showTime(b); });
        state.sessions = sessions;

        // Only fetch films we're likely to show (next ~2 days on this screen)
        var horizon = theaterNow().getTime() + 48 * 3600e3;
        var ids = {};
        sessions.forEach(function (s) { if (showTime(s) < horizon) ids[s.FilmId] = 1; });
        return Promise.all(Object.keys(ids).map(function (id) {
          return getFilm(id).catch(function () { return null; });
        }).concat(refreshPosters()));
      })
      .then(function () {
        state.lastOk = theaterNow();
        state.error = null;
        saveCache();
        render();
      })
      .catch(function (e) {
        console.error(e);
        state.error = e.message;
        if (!state.sessions.length) loadCache();
        render();
      });
  }

  function fail(msg) {
    state.error = msg;
    render();
    return Promise.resolve();
  }

  function saveCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ screen: state.screen, sessions: state.sessions, films: state.films, posters: state.posters }));
    } catch (e) { /* storage full or disabled */ }
  }

  function loadCache() {
    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (c) { state.screen = state.screen || c.screen; state.sessions = c.sessions || []; state.films = Object.assign(c.films || {}, state.films); state.posters = Object.keys(state.posters).length ? state.posters : (c.posters || {}); }
    } catch (e) { /* ignore */ }
  }

  // ---- what to show ----------------------------------------------------------
  function pick(now) {
    var upcoming = [], current = null;

    state.sessions.forEach(function (s) {
      if (showTime(s) > now) upcoming.push(s);
      else if (now < playingUntil(s)) current = s;
    });

    var featured = current || upcoming[0] || null;
    if (!featured) return null;

    var featuredStart = showTime(featured);
    var later = upcoming.filter(function (s) {
      var t = showTime(s);
      return s !== featured && s.FilmId === featured.FilmId && sameDay(t, featuredStart);
    });

    return { session: featured, nowShowing: featured === current, later: later };
  }

  // ---- render ----------------------------------------------------------------
  var shownPoster = null;

  function render() {
    var now = theaterNow();
    el.clock.textContent = fmtTime(now);

    var p = pick(now);
    var film = p && state.films[p.session.FilmId];

    if (!p) {
      el.sign.className = "sign is-idle";
      setPoster(null);
      el.title.textContent = !state.lastOk
        ? (state.error ? "Sign unavailable" : "Loading…")
        : "No more shows today";
      el.meta.innerHTML = "";
      el.showLabel.textContent = "";
      el.showTime.textContent = "";
      el.later.innerHTML = "";
      fitTitle();
      setStatus();
      return;
    }

    el.sign.className = "sign";
    var s = p.session;
    var title = (film && (film.Title || film.ShortName)) || s.Title || "";
    var start = showTime(s);

    el.title.textContent = title;

    var meta = [];
    var rating = fmtRating(film && film.Rating);
    if (rating) meta.push('<span class="rating">' + esc(rating) + "</span>");
    var rt = fmtRuntime(film && film.Duration);
    if (rt) meta.push("<span>" + esc(rt) + "</span>");
    if (/3D/i.test(s.FilmFormat || "")) meta.push('<span class="pill">3D</span>');
    if (s.TicketsSoldOut) meta.push('<span class="pill warn">SOLD OUT</span>');
    else if (s.FewTicketsLeft) meta.push('<span class="pill">Few seats left</span>');
    el.meta.innerHTML = meta.join("");

    el.showLabel.textContent = p.nowShowing ? "Now Playing" : "Next Show";
    var day = dayLabel(start, now);
    el.showTime.innerHTML = (day ? '<span class="day">' + esc(day) + "</span>" : "") + esc(fmtTime(start));

    el.later.innerHTML = p.later.length
      ? '<span class="lbl">' + (p.nowShowing ? "Next" : "Later") + "</span>" +
        p.later.slice(0, 5).map(function (l) { return '<span class="t">' + esc(fmtTime(showTime(l))) + "</span>"; }).join("")
      : "";

    setPoster(posterFor(film, s), title);
    fitTitle();
    setStatus();
  }

  function setStatus() {
    if (state.error) {
      el.status.textContent = state.lastOk
        ? "Offline — last updated " + fmtTime(state.lastOk)
        : state.error;
    } else {
      el.status.textContent = "";
    }
  }

  function setPoster(url, title) {
    if (url === shownPoster) return;
    shownPoster = url;
    el.poster.classList.remove("on");
    el.backdrop.classList.remove("on");
    el.posterFallback.classList.remove("on");

    if (!url) {
      if (title !== undefined) {
        el.posterFallback.textContent = title;
        el.posterFallback.classList.add("on");
      }
      el.backdrop.style.backgroundImage = "";
      return;
    }
    var img = new Image();
    img.onload = function () {
      if (shownPoster !== url) return;
      el.poster.src = url;
      el.backdrop.style.backgroundImage = 'url("' + url.replace(/"/g, "%22") + '")';
      el.poster.classList.add("on");
      el.backdrop.classList.add("on");
    };
    img.onerror = function () {
      if (shownPoster !== url) return;
      el.posterFallback.textContent = title || "";
      el.posterFallback.classList.add("on");
    };
    img.src = url;
  }

  // Shrink the title until it fits in at most 3 lines.
  function fitTitle() {
    var t = el.title;
    t.style.fontSize = "";
    var size = parseFloat(getComputedStyle(t).fontSize);
    var lineH = function () { return parseFloat(getComputedStyle(t).lineHeight) || size * 1.08; };
    var guard = 40;
    while (guard-- > 0 && (t.scrollHeight > lineH() * 3 + 2 || t.scrollWidth > t.clientWidth + 1)) {
      size *= 0.93;
      t.style.fontSize = size + "px";
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---- demo data (?demo) -----------------------------------------------------
  function loadDemo() {
    var base = theaterNow(); base.setSeconds(0, 0);
    function at(minFromNow) {
      var d = new Date(base.getTime() + minFromNow * 60e3);
      var p = function (n) { return String(n).padStart(2, "0"); };
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()) + ":00";
    }
    function sess(id, film, startMin, len) {
      return { Id: id, FilmId: film, ScreenId: 1, ShowType: "Public", Status: "Open", FilmFormat: "2D Digital",
        PreShowStartTime: at(startMin - 15), FeatureStartTime: at(startMin), FeatureEndTime: at(startMin + len) };
    }
    state.screen = { Id: 1, Name: "Screen " + (auditorium || 1), ScreenNumber: auditorium || "1" };
    state.films = { F1: { Id: "F1", Title: "The Long Way Home", Rating: "PG13", Duration: 128, FilmPosterUrl: "" } };
    state.sessions = [sess(1, "F1", 42, 128), sess(2, "F1", 42 + 190, 128), sess(3, "F1", 42 + 380, 128)];
    state.lastOk = theaterNow();
    state.error = null;
  }

  // ---- go ------------------------------------------------------------------------
  loadCache();
  render();
  refresh();
  setInterval(refresh, refreshSec * 1000);
  setInterval(render, 15 * 1000);
  window.addEventListener("resize", fitTitle);
  if (reloadHours > 0) setTimeout(function () { location.reload(); }, reloadHours * 3600e3);
})();
