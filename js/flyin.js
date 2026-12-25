/* The drone flight over Udaipur to the venue.

   The flight is a film, rendered ahead of time by tools/render-flight.py: a
   real 3D map (Esri satellite imagery over Mapzen terrain) flown along
   cameraAt() one frame at a time, each frame captured only once every tile
   had arrived. A live map drew half-loaded ground — blurry squares and
   missing patches — whenever the guest scrolled faster than the tiles.
   The film looks the same on every phone, and the guest flies it by
   scrolling.

   The page lays its own landmark labels over the film, in either language,
   from the per-frame positions the renderer saved in assets/flight/flight.json.
   Anyone who has asked for reduced motion, or is saving data, gets the
   painting and the journey as a list: the flight is decoration, never the
   only way to find the venue. */
window.W = window.W || {};

(function (W) {
  'use strict';

  const DIR = 'assets/flight/';
  // Encoded frame sizes; tools/render-flight.py SHAPES must agree.
  const SIZE = { wide: [1600, 900], tall: [720, 1280] };

  function smooth(t) { return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); }
  function cr(p0, p1, p2, p3, s) {
    const s2 = s * s, s3 = s2 * s;
    return 0.5 * ((2 * p1) + (-p0 + p2) * s + (2 * p0 - 5 * p1 + 4 * p2 - p3) * s2 + (-p0 + 3 * p1 - 3 * p2 + p3) * s3);
  }

  /* The camera t seconds into the film. A Catmull-Rom curve through the
     waypoints keeps the drone moving past each landmark rather than stopping
     dead at it, and the time warp eases out of the opening hover and into the
     closing circle. dz lifts the whole path (a portrait frame sees less to
     either side). `leg` is the caption to show, from just before each
     waypoint, so the words arrive with the landmark. */
  function cameraAt(flight, orbit, t, dz) {
    dz = dz || 0;
    const last = flight[flight.length - 1];
    const keys = flight.concat([{ t: orbit.t, center: last.center, zoom: orbit.zoom, pitch: orbit.pitch, bearing: orbit.bearing }]);
    const T = orbit.t;
    const u = Math.min(T, Math.max(0, 0.55 * t + 0.45 * T * smooth(t / T)));
    let i = 0;
    while (i < keys.length - 2 && u > keys[i + 1].t) i++;
    const vec = function (k) { return [k.center[0], k.center[1], k.zoom + dz, k.pitch, k.bearing]; };
    const P = [keys[Math.max(0, i - 1)], keys[i], keys[i + 1], keys[Math.min(keys.length - 1, i + 2)]].map(vec);
    // The drone glides to a stop over the hotel and circles it on the spot:
    // without this the curve's momentum carries it past and back again.
    const same = function (a, b) { return a.center[0] === b.center[0] && a.center[1] === b.center[1]; };
    if (same(keys[i], keys[i + 1])) { P[0][0] = P[3][0] = P[1][0]; P[0][1] = P[3][1] = P[1][1]; }
    else if (i + 2 < keys.length && same(keys[i + 1], keys[i + 2])) { P[3][0] = P[1][0]; P[3][1] = P[1][1]; }
    const s = (u - keys[i].t) / (keys[i + 1].t - keys[i].t);
    const o = [0, 1, 2, 3, 4].map(function (j) { return cr(P[0][j], P[1][j], P[2][j], P[3][j], s); });
    let leg = 0;
    flight.forEach(function (k, n) { if (u >= k.t - 0.9) leg = n; });
    return { center: [o[0], o[1]], zoom: o[2], pitch: Math.min(76, o[3]), bearing: o[4], leg: leg };
  }

  function canPlay(v) {
    return !!(v && v.canPlayType && v.canPlayType('video/mp4; codecs="avc1.640028"'));
  }

  /* opts: track (tall scroll container), video, canvas, pins, landmarks,
     label(lm) -> text, avoid() -> rect the labels must keep clear of,
     onProgress(p, leg), onStatic(reason), onReady() */
  function mount(o) {
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const saveData = navigator.connection && navigator.connection.saveData;
    const v = o.video;
    if (reduced || saveData || !canPlay(v) || !o.canvas || !('IntersectionObserver' in window)) {
      o.onStatic(reduced ? 'reduced' : 'unsupported');
      return { relabel: function () {} };
    }

    const ctx = o.canvas.getContext('2d', { alpha: false });
    let shape = null, meta = null, ready = false, failed = false;
    let seeking = false, pending = null, lastP = -1, drawn = -1;
    let blobUrl = null, loadId = 0;
    const pins = [];

    function pick() {
      const stage = o.canvas.parentElement || o.track;
      const s = stage.getBoundingClientRect();
      return s.width / Math.max(1, s.height) < 0.9 ? 'tall' : 'wide';
    }

    function progress() {
      const r = o.track.getBoundingClientRect();
      const span = r.height - window.innerHeight;
      return span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
    }

    function source() {
      shape = pick();
      const id = ++loadId;
      const file = DIR + 'flight-' + shape + '.mp4';
      v.poster = DIR + 'flight-' + shape + '-poster.jpg';
      v.preload = 'auto';
      // Some hosts, including the live Cloudflare address, ignore byte-range
      // requests. A blob URL is seekable even then, so the flight can follow
      // the scroll instead of sitting on the first frame.
      fetch(file).then(function (r) {
        if (!r.ok) throw new Error(String(r.status));
        return r.blob();
      }).then(function (blob) {
        if (id !== loadId) return;
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        blobUrl = URL.createObjectURL(blob);
        v.src = blobUrl;
        v.load();
      }).catch(function () {
        if (id !== loadId) return;
        v.src = file;
        v.load();
      });
    }

    function addPins() {
      (o.landmarks || []).forEach(function (lm) {
        const el = document.createElement('div');
        el.className = 'fly__pin is-off' + (lm.home ? ' fly__pin--home' : '');
        el.innerHTML = '<i></i><span></span>';
        el.querySelector('span').textContent = o.label(lm);
        o.pins.appendChild(el);
        pins.push({ lm: lm, el: el, col: meta.landmarks.indexOf(lm.id) });
      });
    }

    function frameAt(t) {
      const n = meta ? meta[shape].pins.length : 0;
      return n ? Math.min(n - 1, Math.max(0, Math.round(t * meta.fps))) : 0;
    }

    function fitCanvas() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(o.canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(o.canvas.clientHeight * dpr));
      if (o.canvas.width !== w || o.canvas.height !== h) {
        o.canvas.width = w;
        o.canvas.height = h;
      }
    }

    /* Paint the last complete frame. Seeking can land between pictures; the
       canvas keeps the previous finished frame up until the next one is ready,
       so the guest never sees a half-decoded or blank flash. */
    function paint() {
      if (!ctx || v.readyState < 2) return;
      fitCanvas();
      const cw = o.canvas.width, ch = o.canvas.height;
      const vw = v.videoWidth || SIZE[shape][0], vh = v.videoHeight || SIZE[shape][1];
      const k = Math.max(cw / vw, ch / vh), dw = vw * k, dh = vh * k;
      ctx.drawImage(v, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    }

    /* The film is cropped to fill the stage (object-fit: cover), so a
       landmark's spot in the frame is scaled and offset the same way. */
    function placePins(i) {
      if (!meta || !pins.length) return;
      const S = SIZE[shape], w = o.canvas.clientWidth, h = o.canvas.clientHeight;
      const k = Math.max(w / S[0], h / S[1]), dx = (w - S[0] * k) / 2, dy = (h - S[1] * k) / 2;
      const row = meta[shape].pins[i] || [];
      const m = o.canvas.getBoundingClientRect();
      const cap = o.avoid ? o.avoid() : null;
      pins.forEach(function (p) {
        const pt = row[p.col];
        if (!pt) { p.el.classList.add('is-off'); return; }
        const x = dx + pt[0] * S[0] * k, y = dy + pt[1] * S[1] * k;
        // A label that drifts into the caption shows through its line gaps, and
        // one near an edge is cut off or slides under the nav, so both give way.
        // The label sits about 40px above its dot and is up to 130px wide.
        const X = m.left + x, Y = m.top + y;
        const under = !!cap && X > cap.left - 70 && X < cap.right + 70 && Y > cap.top && Y < cap.bottom + 44;
        const on = !under && x > 66 && x < w - 66 && y > 112 && y < h - 60;
        p.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
        p.el.classList.toggle('is-off', !on);
      });
    }

    function show(i) {
      paint();
      placePins(i);
      drawn = i;
    }

    function seek(t) {
      if (!ready || failed) return;
      const d = v.duration || (meta && meta.seconds) || 1;
      const target = Math.min(d - 0.001, Math.max(0, t));
      if (seeking) { pending = target; return; }
      if (Math.abs(v.currentTime - target) < 0.012) {
        show(frameAt(v.currentTime));
        return;
      }
      seeking = true;
      try { v.currentTime = target; }
      catch (e) { seeking = false; }
    }

    function update(force) {
      const p = progress();
      if (!force && Math.abs(p - lastP) < 0.0004) return;
      lastP = p;
      const d = (v.duration || (meta && meta.seconds) || 1);
      const t = p * d;
      const i = frameAt(t);
      const leg = meta ? meta[shape].caps[i] : 0;
      if (o.onProgress) o.onProgress(p, leg);
      if (ready) seek(t);
      else if (meta) placePins(i);
    }

    let raf = 0;
    function onScroll() {
      if (raf) return;
      raf = requestAnimationFrame(function () { raf = 0; update(false); });
    }

    v.muted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.addEventListener('loadeddata', function () {
      // iOS will not seek a film that has never played; a muted play/pause
      // unlocks currentTime without rolling the flight on its own.
      const unlock = v.play();
      const readyUp = function () {
        try { v.pause(); } catch (e) {}
        ready = true;
        paint();
        update(true);
        if (o.onReady) o.onReady();
      };
      if (unlock && unlock.then) unlock.then(readyUp).catch(readyUp);
      else readyUp();
    });
    v.addEventListener('seeked', function () {
      seeking = false;
      show(frameAt(v.currentTime));
      if (pending != null) {
        const t = pending;
        pending = null;
        seek(t);
      }
    });
    v.addEventListener('error', function () {
      if (!v.getAttribute('src')) return;
      failed = true;
      o.onStatic('failed');
    });

    const near = new IntersectionObserver(function (entries) {
      if (!entries.some(function (e) { return e.isIntersecting; })) return;
      near.disconnect();
      source();
      fetch(DIR + 'flight.json')
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error(String(r.status))); })
        .then(function (m) { meta = m; addPins(); update(true); })
        .catch(function () { /* the film still flies, without labels */ });
    }, { rootMargin: '150% 0px 150% 0px' });
    near.observe(o.track);

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () {
      if (shape && pick() !== shape) {
        ready = false;
        source();
      }
      fitCanvas();
      if (drawn >= 0) show(drawn);
      onScroll();
    });
    update(true);

    return {
      relabel: function () {
        pins.forEach(function (p) { p.el.querySelector('span').textContent = o.label(p.lm); });
      }
    };
  }

  W.flyin = { mount: mount, cameraAt: cameraAt, SIZE: SIZE };
})(window.W);
