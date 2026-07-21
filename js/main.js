/* ============================================================
   TEMPLATE - scroll-cinematic-site skill.
   Scrubs ONE concatenated film (media/film.mp4 / film_m.mp4) to the
   scroll position. Vanilla JS, no dependencies, degrades gracefully.
   CUSTOMIZE: set DUR (below) to your clips' real per-scene durations -
   it derives the caption timing bands. Everything else is generic.
   Engine notes (lerped scrub, loader, buffer clamp, iOS priming):
   references/site-architecture.md.
   ============================================================ */
(function () {
  "use strict";

  var prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var mqMobile = window.matchMedia("(max-width: 820px), (orientation: portrait)");

  var film   = document.getElementById("film");
  var video  = document.getElementById("filmVideo");
  var caps   = Array.prototype.slice.call(document.querySelectorAll(".cap"));
  var dots   = Array.prototype.slice.call(document.querySelectorAll(".dots a"));
  var cue    = document.getElementById("scrollCue");
  var nav    = document.getElementById("nav");
  var pbar   = document.getElementById("progress");
  var loader = document.getElementById("loader");
  var counter = document.getElementById("sceneCount");   /* מונה סצנות לנייד */

  /* per-clip durations → scene bands as fractions of the whole film */
  var DUR = [6.041667, 6.041667, 6.041667, 5.041667, 6.041667, 6.041667, 6.041667];
  var TOTAL = DUR.reduce(function (a, b) { return a + b; }, 0);
  var bands = (function () {
    var out = [], acc = 0;
    DUR.forEach(function (d) { var from = acc / TOTAL; acc += d; out.push({ from: from, to: acc / TOTAL }); });
    return out;
  })();

  /* ---------- preloader: hide when the film can paint, or after a hard cap ---------- */
  var loaderGone = false;
  function hideLoader() {
    if (loaderGone || !loader) return;
    loaderGone = true;
    loader.classList.add("is-hidden");
    loader.setAttribute("aria-hidden", "true");
  }
  /* never hold the visitor hostage: cap the loader even if the video stalls */
  setTimeout(hideLoader, 2800);

  /* ---------- film source (PC vs mobile) + priming ---------- */
  var ready = false, primed = false;
  function wantSrc() { return mqMobile.matches ? video.dataset.srcM : video.dataset.src; }
  function loadFilm() {
    var want = wantSrc();
    if (video.getAttribute("src") !== want) {
      video.setAttribute("src", want);
      /* הפוסטר חייב להתחלף יחד עם הסרט, אחרת המובייל מציג
         פריים 16:9 חתוך עד שהווידאו מספיק לפענח */
      video.setAttribute("poster", mqMobile.matches ? "media/poster-mobile.jpg" : "media/poster.jpg");
      video.load();
      ready = false; primed = false;
    }
  }
  video.addEventListener("loadedmetadata", function () { ready = true; update(); });
  video.addEventListener("loadeddata", hideLoader);   /* first frame decodable → reveal */
  video.addEventListener("canplay", hideLoader);
  /* prime decoding so seeking paints frames (esp. iOS Safari) */
  function prime() {
    if (primed) return;
    primed = true;
    var p = video.play();
    /* after priming, snap straight back to the scroll position - otherwise the film
       can sit on whatever frame playback reached (visible if play() resolves late) */
    function settle() { try { video.pause(); } catch (e) {} update(); }
    if (p && p.then) p.then(settle).catch(function () { primed = false; });
    else settle();
  }

  /* ---------- scrub engine ----------
     Scroll position sets a TARGET time; a small rAF lerp eases currentTime toward
     it (buttery, Apple-feel). Falls back to direct seeking without rAF, and under
     prefers-reduced-motion maps scroll → time 1:1 with no easing. */
  function dur() { return (video.duration && isFinite(video.duration)) ? video.duration : TOTAL; }

  function filmProgress() {
    var scrollable = film.offsetHeight - window.innerHeight;
    if (scrollable <= 0) return 0;
    var top = film.getBoundingClientRect().top;
    var p = -top / scrollable;
    return p < 0 ? 0 : (p > 1 ? 1 : p);
  }
  function activeIndex(p) {
    for (var i = 0; i < bands.length; i++) { if (p < bands[i].to) return i; }
    return bands.length - 1;
  }
  var lastP = 0;
  function bufferedEnd() {
    try { return video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0; } catch (e) { return 0; }
  }
  /* never seek past what's buffered - prevents the freeze/stall on iOS when
     scrubbing ahead of the download (perf: input-latency / content-jumping) */
  function seek(t) {
    if (!ready) return;
    var safe = Math.min(t, Math.max(0, bufferedEnd() - 0.05));
    try { video.currentTime = safe; } catch (e) {}
  }

  var lerpOn = !prefersReduced && typeof window.requestAnimationFrame === "function";
  var targetT = 0, currentT = 0, rafId = null;
  function tick() {
    var diff = targetT - currentT;
    if (Math.abs(diff) < 0.008) {          /* close enough → land exactly and stop */
      currentT = targetT;
      seek(currentT);
      rafId = null;
      return;
    }
    currentT += diff * 0.22;               /* ease factor: higher = snappier, lower = floatier */
    seek(currentT);
    rafId = window.requestAnimationFrame(tick);
  }
  function requestSeek(t) {
    if (!lerpOn) { seek(t); return; }
    targetT = t;
    if (rafId === null) rafId = window.requestAnimationFrame(tick);
  }

  var revealEls = [];
  function runReveals() {
    var vh = window.innerHeight || document.documentElement.clientHeight || 800;
    for (var k = 0; k < revealEls.length; k++) {
      if (!revealEls[k].classList.contains("is-in") &&
          revealEls[k].getBoundingClientRect().top < vh * 0.92) {
        revealEls[k].classList.add("is-in");
      }
    }
  }

  function update() {
    var p = filmProgress();
    lastP = p;
    var idx = activeIndex(p);
    for (var i = 0; i < caps.length; i++) caps[i].classList.toggle("is-active", i === idx);
    for (var j = 0; j < dots.length; j++) dots[j].classList.toggle("is-active", j === idx);
    if (counter) counter.innerHTML = "<b>" + (idx + 1) + "</b> / " + caps.length;
    if (cue) cue.style.opacity = p > 0.02 ? "0" : "";
    requestSeek(p * dur());
  }

  /* ---------- scroll handler (scrub + progress bar + nav) ---------- */
  function onScroll() {
    update();
    var st = window.scrollY || window.pageYOffset;
    var h = document.documentElement.scrollHeight - window.innerHeight;
    if (pbar) pbar.style.transform = "scaleX(" + (h > 0 ? st / h : 0) + ")";
    if (nav) nav.classList.toggle("is-scrolled", st > 40);
    runReveals();
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", update, { passive: true });
  /* rAF is throttled to zero while a tab is hidden, so a pending lerp can stall
     mid-seek. On return, land on the true scroll position immediately. */
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { currentT = targetT; update(); }
  });

  /* ---------- init ---------- */
  loadFilm();
  prime();
  revealEls = Array.prototype.slice.call(document.querySelectorAll(".service, .visit__block"));
  if (!prefersReduced) document.documentElement.classList.add("reveal-on");
  video.addEventListener("progress", function () { requestSeek(lastP * dur()); }); /* catch up as film buffers */
  ["touchstart", "pointerdown", "click", "keydown"].forEach(function (ev) {
    window.addEventListener(ev, prime, { once: true, passive: true });
  });
  onScroll();

  function onMQ() { loadFilm(); prime(); update(); }
  if (mqMobile.addEventListener) mqMobile.addEventListener("change", onMQ);
  else if (mqMobile.addListener) mqMobile.addListener(onMQ);

  /* dots → jump to a scene's point in the film */
  function scrollToBand(i) {
    var scrollable = film.offsetHeight - window.innerHeight;
    var mid = (bands[i].from + bands[i].to) / 2;
    window.scrollTo({ top: Math.round(film.offsetTop + mid * scrollable), behavior: "smooth" });
  }
  dots.forEach(function (d, i) {
    d.addEventListener("click", function (e) { e.preventDefault(); scrollToBand(i); });
  });
  if (cue) cue.addEventListener("click", function (e) { e.preventDefault(); scrollToBand(1); });

  /* ---------- mobile menu ---------- */
  var toggle = document.getElementById("navToggle");
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
  }
  document.querySelectorAll("[data-link]").forEach(function (a) {
    a.addEventListener("click", function () { if (nav) nav.classList.remove("is-open"); });
  });

  /* ---------- toast (לא בשימוש כרגע - כל ה-CTA מקושרים לוואטסאפ/טלפון) ---------- */
  function toast(msg) {
    var t = document.createElement("div");
    t.setAttribute("role", "status");
    t.setAttribute("aria-live", "polite");
    t.textContent = msg;
    t.style.cssText =
      "position:fixed;left:50%;bottom:28px;transform:translateX(-50%) translateY(20px);" +
      "background:rgba(13,13,21,.96);color:#f4efe3;border:1px solid rgba(37,214,196,.5);" +
      "padding:14px 22px;border-radius:8px;font:500 14px/1.4 Inter,sans-serif;z-index:9998;" +
      "max-width:88vw;text-align:center;box-shadow:0 14px 40px rgba(0,0,0,.5);opacity:0;" +
      "transition:opacity .3s ease,transform .3s ease;";
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.style.opacity = "1"; t.style.transform = "translateX(-50%) translateY(0)"; });
    setTimeout(function () {
      t.style.opacity = "0"; t.style.transform = "translateX(-50%) translateY(20px)";
      setTimeout(function () { t.remove(); }, 350);
    }, 3800);
  }
  document.querySelectorAll("[data-booking]").forEach(function (a) {
    a.addEventListener("click", function (e) {
      if (a.getAttribute("href") === "#") {
        e.preventDefault();
        toast("לפרטים נוספים חייגו 03-9525859");
      }
    });
  });
})();
