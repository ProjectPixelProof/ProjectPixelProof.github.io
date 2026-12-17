/* PixelProof forward/inverse animation player.
 *
 * Usage: <div class="ppa" data-src="animations/019/manifest.json"></div> + this script + pp-anim.css.
 * Every visual state is a pure function of time t (renderAt), so the same code drives the
 * page, scrubbing, and frame-exact video capture. No dependencies.
 */
(function () {
  'use strict';

  var KW = /\b(def|return|if|elif|else|for|while|in|not|and|or|is|None|True|False|lambda|import|from|as|with|raise|try|except|break|continue|yield|pass|global)\b/;
  var PROFILE = {
    'prior-conflict': 'Prior conflict', 'measurement': 'Measurement', 'tracing': 'Tracing', 'topology': 'Topology',
    'reveal-global-structure': 'Reveal global structure', 'reveal-declared-transform': 'Reveal declared transform',
    'state-tracking': 'State tracking', 'correspondence': 'Correspondence', 'search': 'Search'
  };
  var CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#12704b"/>' +
    '<path d="M7 12.4l3.2 3.2L17.2 8.6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var PLAY = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.8v10.4L12 7z" fill="currentColor"/></svg>';
  var PAUSE = '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="2.5" y="1.8" width="3.2" height="10.4" rx="0.8" fill="currentColor"/><rect x="8.3" y="1.8" width="3.2" height="10.4" rx="0.8" fill="currentColor"/></svg>';

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* Minimal Python highlighter: strings, comments, numbers, keywords, called names. */
  function hl(code) {
    var re = /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*|\b\d+(?:\.\d+)?(?:e[-+]?\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b(?=\()|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
    var out = '', last = 0, m;
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index));
      var tok = m[0], cls = null;
      if (tok[0] === '"' || tok[0] === "'") cls = 's';
      else if (tok[0] === '#') cls = 'c';
      else if (/^\d/.test(tok)) cls = 'n';
      else if (KW.test(tok) && tok.match(KW)[0] === tok) cls = 'k';
      else if (code[m.index + tok.length] === '(') cls = 'f';
      out += cls ? '<span class="' + cls + '">' + esc(tok) + '</span>' : esc(tok);
      last = m.index + tok.length;
    }
    return out + esc(code.slice(last));
  }

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function ease(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
  /* opacity of something visible on [a, b) with fade-in fi and fade-out fo */
  function win(t, a, b, fi, fo) {
    if (t < a || t >= b + (fo || 0)) return 0;
    var up = fi ? ease((t - a) / fi) : 1;
    var down = fo ? 1 - ease((t - b) / fo) : (t < b ? 1 : 0);
    return Math.min(up, t < b ? 1 : down);
  }
  function fmt(t) { t = Math.max(0, t); var s = Math.floor(t); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  function Player(root, m, base) {
    this.root = root; this.m = m; this.base = base || '';
    this.t = 0; this.playing = false; this.userPaused = false; this.last = null; this.keys = {};
    this.rate = 1; this.where = null;
    this.plan();
    this.build();
    this.fit();
    /* Until it first plays, show a poster state (scene and forward answer) instead of a blank stage. */
    this.renderAt(this.T.scene[1] - 1.4);
    this.fresh = true;
  }

  /* Give the side panel the height of its tallest state, so nothing is clipped and nothing jumps. */
  Player.prototype.fit = function () {
    var T = this.T, side = this.panes.scene.parentNode, need = 0, self = this;
    var probes = [ T.render[0] + (T.render[1] - T.render[0]) * 0.9, T.fin[0] + 2, T.check[0] + 1];
    T.beats.forEach(function (b) { probes.push(b[0] + 1); });
    side.style.minHeight = '';
    this.root.classList.add('is-measuring');  /* no easing while heights are measured */
    probes.forEach(function (t) {
      self.renderAt(t);
      ['scene', 'render', 'inverse', 'check'].forEach(function (p) { need = Math.max(need, self.panes[p].scrollHeight); });
    });
    var pad = parseFloat(getComputedStyle(side).paddingTop) + parseFloat(getComputedStyle(side).paddingBottom);
    side.style.minHeight = Math.ceil(need + pad + 4) + 'px';
    this.keys = {};
    void side.offsetHeight;
    this.root.classList.remove('is-measuring');
  };

  Player.prototype.url = function (f) { return this.base + f; };

  Player.prototype.plan = function () {
    var m = this.m, k = m.inverse.beats.length;
    /* Consecutive drawing calls made by the same source line are shown together as one step. */
    var fr = m.render.frames, steps = [];
    for (var s = 0; s < fr.length; s++) if (s + 1 >= fr.length || fr[s + 1].line !== fr[s].line) steps.push(s);
    this.steps = steps;
    var n = steps.length;
    var dt = clamp(9 / n, 0.2, 2.4);
    var T = {};
    T.scene = [0, 9];
    /* A step that groups many drawing calls gets extra time, so its calls can appear one after another. */
    T.rstart = []; T.rlen = [];
    var racc = 0;
    steps.forEach(function (end, i) {
      var count = end - (i ? steps[i - 1] : -1);
      var len = count > 1 ? clamp(1.2 + count * 0.1, Math.max(dt, 1.6), 4.6) : dt;
      T.rstart.push(racc); T.rlen.push(len); racc += len;
    });
    T.render = [T.scene[1], T.scene[1] + racc + 1.2];
    T.dt = dt;
    var inv0 = T.render[1], scan = 1.5, beat = 3.75, fin = 5.0;
    /* A step with a `reveal` list highlights its regions one at a time, pauses, then shows its labels. */
    T.step = 0.3; T.pause = 1.0;
    T.scan = [inv0, inv0 + scan];
    T.beats = [];
    var at = inv0 + scan;
    for (var j = 0; j < k; j++) {
      var rv = m.inverse.beats[j].reveal;
      var len = rv ? 0.4 + rv.length * T.step + T.pause + 2.45 : beat;
      T.beats.push([at, at + len]); at += len;
    }
    T.inverse = [inv0, at + fin];
    T.fin = [at, T.inverse[1]];
    T.check = [T.inverse[1], T.inverse[1] + 5.5];
    this.T = T;
    this.duration = T.check[1];
  };

  Player.prototype.build = function () {
    var m = this.m, r = this.root, self = this;
    r.innerHTML = '';
    r.setAttribute('role', 'region');
    r.setAttribute('aria-label', 'Animation: ' + m.title);
    r.tabIndex = 0;

    var head = el('div', 'ppa-head');
    var tr = el('div', 'ppa-titlerow');
    tr.appendChild(el('h3', 'ppa-title', '<em>Question: ' + esc(m.headline || m.title) + '</em>'));
    head.appendChild(tr);
    if (m.hold_back) head.appendChild(el('p', 'ppa-hold', '<b>Held back from the showcase.</b> ' + esc(m.hold_back)));
    r.appendChild(head);
    this.now = el('div', 'ppa-now');
    r.appendChild(this.now);

    var body = el('div', 'ppa-body');
    var sw = el('div', 'ppa-stagewrap');
    var st = el('div', 'ppa-stage');
    st.style.aspectRatio = m.image.w + ' / ' + m.image.h;
    st.style.maxWidth = 'calc(540px * ' + (m.image.w / m.image.h).toFixed(4) + ')';
    this.frames = m.render.frames.map(function (f) {
      var im = el('img');
      im.src = self.url(f.src); im.alt = ''; im.decoding = 'async'; im.draggable = false;
      im.style.opacity = 0;
      st.appendChild(im);
      return im;
    });
    this.final = el('img'); this.final.src = this.url(m.image.src); this.final.alt = 'Rendered image: ' + m.title;
    st.appendChild(this.final);
    this.overlays = m.inverse.beats.map(function (b) {
      if (b.overlay) {
        var im = el('img'); im.src = self.url(b.overlay); im.alt = ''; im.style.opacity = 0; st.appendChild(im); return im;
      }
      var g = el('div', 'ppa-grid');
      g.innerHTML = '<img src="' + esc(self.url(b.grid)) + '" alt=""><span>' + esc(b.fn) + '(…) → ' + esc(b.note.split(' returned')[0]) + '</span>';
      g.style.opacity = 0; st.appendChild(g); return g;
    });
    /* One tile per region of a `reveal` step: a window onto that step's overlay image. */
    this.tiles = m.inverse.beats.map(function (b) {
      return (b.reveal || []).map(function (r) {
        var w = r[2] - r[0], h = r[3] - r[1], d = el('div', 'ppa-tile');
        d.style.cssText = 'left:' + (r[0] * 100) + '%;top:' + (r[1] * 100) + '%;width:' + (w * 100) + '%;height:' + (h * 100) + '%;opacity:0;' +
          'background-image:url("' + self.url(b.overlay) + '");background-size:' + (100 / w) + '% ' + (100 / h) + '%;' +
          'background-position:' + (w < 1 ? r[0] / (1 - w) * 100 : 0) + '% ' + (h < 1 ? r[1] / (1 - h) * 100 : 0) + '%';
        st.appendChild(d); return d;
      });
    });
    this.marks = m.inverse.beats.map(function (b) {
      return (b.marks || []).map(function (mk) {
        var d = el('div', 'ppa-mark' + (mk.strong ? ' is-strong' : ''), esc(mk.text));
        d.style.left = (mk.x * 100) + '%'; d.style.top = (mk.y * 100) + '%'; d.style.opacity = 0;
        st.appendChild(d); return d;
      });
    });
    this.box = el('div', 'ppa-box'); this.box.style.opacity = 0; st.appendChild(this.box);
    this.scan = el('div', 'ppa-scan'); this.scan.style.opacity = 0; st.appendChild(this.scan);
    this.blank = el('div', 'ppa-layer');
    this.blank.style.background = '#fff';
    st.appendChild(this.blank);
    sw.appendChild(st);
    body.appendChild(sw);

    var side = el('div', 'ppa-side');
    this.panes = {};
    ['scene', 'render', 'inverse', 'check'].forEach(function (p) {
      var pane = el('div', 'ppa-pane'); pane.style.opacity = 0; side.appendChild(pane); self.panes[p] = pane;
    });
    body.appendChild(side);
    this.side = side;
    /* Scene phase: a full-width flow (scene -> forward program -> answer) that then slides away to the side column. */
    this.flow = el('div', 'ppa-flow',
      '<div class="ppa-flow-in">' +
      '<div class="ppa-fcard"><p class="ppa-flabel">Agent outputs a scene</p><pre class="ppa-code scene">' + esc(m.scene) + '</pre></div>' +
      '<span class="ppa-farrow" aria-hidden="true"></span>' +
      '<div class="ppa-fcard"><p class="ppa-flabel">Forward program</p><pre class="ppa-code fwd">' + hl(m.forward.code) + '</pre></div>' +
      '<span class="ppa-farrow" aria-hidden="true"></span>' +
      '<div class="ppa-fcard is-answer"><p class="ppa-flabel">Correct answer</p><strong>' + esc(m.forward.answer) + '</strong></div>' +
      '</div>');
    this.flowParts = Array.prototype.slice.call(this.flow.firstChild.children);
    body.appendChild(this.flow);
    r.appendChild(body);
    this.fillStatic();

    var ctrl = el('div', 'ppa-ctrl');
    this.btn = el('button', 'ppa-btn', PLAY); this.btn.type = 'button'; this.btn.setAttribute('aria-label', 'Play');
    this.btn.addEventListener('click', function () { self.toggle(true); });
    ctrl.appendChild(this.btn);
    var track = el('div', 'ppa-track');
    var T = this.T, D = this.duration;
    this.segs = [['scene', 'Scene → forward', T.scene], ['render', 'Renderer draws', T.render],
      ['inverse', 'Inverse reads pixels', T.inverse], ['check', 'Check', T.check]].map(function (s) {
      var b = el('button', 'ppa-seg ' + s[0], '<span class="bar"><b></b></span><span class="lab">' + s[1] + '</span>');
      b.type = 'button'; b.style.flex = (s[2][1] - s[2][0]) / D;
      b.setAttribute('aria-label', 'Jump to ' + s[1]);
      b.addEventListener('click', function (e) { e.preventDefault(); });
      track.appendChild(b);
      return { el: b, fill: b.querySelector('b'), span: s[2], key: s[0] };
    });
    ctrl.appendChild(track);
    /* Drag anywhere on the track to scrub; a plain click on a label still jumps to that chapter. */
    var drag = null;
    function at(e) {
      var x = e.clientX, hit = null;
      self.segs.forEach(function (s) {
        var r0 = s.el.getBoundingClientRect();
        if (x >= r0.left - 2 && x <= r0.right + 2) hit = { s: s, f: clamp((x - r0.left) / r0.width, 0, 1) };
      });
      if (!hit) {
        var first = self.segs[0].el.getBoundingClientRect();
        hit = x < first.left ? { s: self.segs[0], f: 0 } : { s: self.segs[self.segs.length - 1], f: 1 };
      }
      return hit.s.span[0] + hit.f * (hit.s.span[1] - hit.s.span[0]);
    }
    track.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      drag = { x: e.clientX, moved: false, was: self.playing };
      if (self.playing) self.pause(false);
      track.setPointerCapture(e.pointerId);
    });
    track.addEventListener('pointermove', function (e) {
      if (!drag) return;
      if (Math.abs(e.clientX - drag.x) > 3) drag.moved = true;
      if (drag.moved) { self.seek(at(e)); track.classList.add('is-scrubbing'); }
    });
    function end(e) {
      if (!drag) return;
      var d = drag; drag = null; track.classList.remove('is-scrubbing');
      if (d.moved) { e.preventDefault(); self.suppressClick = true; setTimeout(function () { self.suppressClick = false; }, 0); }
      else self.seek(at(e));
      if (d.was) self.play(); else self.userPaused = true;
    }
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    this.time = el('span', 'ppa-time'); ctrl.appendChild(this.time);
    this.speed = el('button', 'ppa-speed', '1×'); this.speed.type = 'button';
    this.speed.setAttribute('aria-label', 'Playback speed 1×');
    this.speed.addEventListener('click', function () {
      var rates = [1, 1.5, 0.5], i = rates.indexOf(self.rate);
      self.rate = rates[(i + 1) % rates.length];
      self.speed.textContent = self.rate + '×';
      self.speed.setAttribute('aria-label', 'Playback speed ' + self.rate + '×');
    });
    ctrl.appendChild(this.speed);
    r.appendChild(ctrl);

    var sr = el('p', null, esc(this.summary()));
    sr.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
    r.appendChild(sr);

    r.addEventListener('keydown', function (e) {
      if (e.target !== r) return;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); self.toggle(true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); self.step(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); self.step(-1); }
    });
  };

  Player.prototype.summary = function () {
    var m = this.m;
    return 'Question: ' + m.question + ' Forward program answer from the scene specification: ' + m.forward.answer +
      (m.render.mode === 'saved' ? '. The image is a saved ' + (m.render.engine || '3D') + ' render of that scene. The inverse program reads the pixels: ' :
        '. The renderer draws the image in ' + m.render.events + ' drawing calls. The inverse program reads the pixels: ') +
      m.inverse.beats.map(function (b, i) { return (i + 1) + '. ' + b.title; }).join('; ') +
      '. Inverse answer: ' + m.inverse.answer + '. Both programs agree.';
  };

  Player.prototype.fillStatic = function () {
    var m = this.m;
    this.panes.check.innerHTML =
      '<div class="ppa-verdict"><div class="fw"><small>Forward</small><strong>' + esc(m.forward.answer) + '</strong></div>' +
      '<span class="eq">=</span><div class="iv"><small>Inverse</small><strong>' + esc(m.inverse.answer) + '</strong></div>' + CHECK_SVG + '</div>';
  };

  Player.prototype.renderPane = function (key, html) {
    if (this.keys[key] === html) return false;
    this.keys[key] = html;
    return true;
  };

  Player.prototype.renderAt = function (t) {
    t = clamp(t, 0, this.duration - 1e-6);
    this.t = t;
    var T = this.T, m = this.m, self = this;
    var phase = t < T.render[0] ? 'scene' : t < T.inverse[0] ? 'render' : t < T.check[0] ? 'inverse' : 'check';

    /* panes: crossfade 0.3s at phase boundaries */
    ['scene', 'render', 'inverse', 'check'].forEach(function (p) {
      var a = T[p][0], b = T[p][1];
      var o = win(t, a, b, p === 'scene' ? 0.35 : 0.3, 0);
      self.panes[p].style.opacity = o;
      self.panes[p].style.visibility = o > 0 ? 'visible' : 'hidden';
      self.panes[p].style.transform = 'translateY(' + ((1 - o) * 6).toFixed(2) + 'px)';
    });
    /* scene flow: cards appear in turn, fade, then the panel slides over to become the side column */
    var S = T.scene[1], fl = this.flow;
    if (phase === 'scene') {
      var out = 1 - ease((t - (S - 1.05)) / 0.35);
      var at = [0.2, 2.2, 2.45, 4.4, 4.65];
      this.flowParts.forEach(function (d, i) {
        var o = ease((t - at[i]) / 0.5);
        d.style.opacity = o * out;
        d.style.transform = 'translateY(' + ((1 - o) * 10).toFixed(2) + 'px)';
      });
      var sl = ease((t - (S - 0.65)) / 0.65);
      fl.style.visibility = 'visible';
      fl.style.left = (this.side.offsetLeft * sl).toFixed(1) + 'px';
      fl.style.top = (this.side.offsetTop * sl).toFixed(1) + 'px';
    } else fl.style.visibility = 'hidden';

    /* stage: blank -> frames -> final + overlays */
    var blankO = phase === 'scene' ? 1 : 1 - ease((t - T.render[0]) / 0.25);
    this.blank.style.opacity = blankO;
    var steps = this.steps, n = steps.length, nf = this.frames.length, rt = t - T.render[0];
    var fi = phase === 'scene' ? -1 : n;
    if (phase === 'render') { fi = 0; while (fi + 1 < n && rt >= T.rstart[fi + 1]) fi++; }
    fi = Math.min(fi, n - 1);
    var dt = fi >= 0 ? T.rlen[fi] : T.dt, st0 = fi >= 0 ? T.rstart[fi] : 0;
    var endPrev = fi > 0 ? steps[fi - 1] : -1, endCur = fi >= 0 ? steps[fi] : -1;
    for (var i = 0; i < nf; i++) {
      var o = 0;
      if (phase === 'render') {
        if (i <= endPrev) o = 1;
        else if (i <= endCur) {
          /* calls in a grouped step are drawn in turn over the first three quarters of the step */
          var cnt = endCur - endPrev, each = cnt > 1 ? dt * 0.75 / cnt : 0;
          o = ease((rt - st0 - (i - endPrev - 1) * each) / (cnt > 1 ? Math.max(0.12, each) : Math.min(0.3, dt * 0.8)));
        }
      }
      this.frames[i].style.opacity = o;
    }
    this.final.style.opacity = (phase === 'inverse' || phase === 'check') ? 1 : 0;

    /* changed-region box */
    var f = fi >= 0 && fi < n && phase === 'render' ? m.render.frames[endCur] : null;
    if (f && f.box && endCur - endPrev === 1) {
      var since = rt - st0, life = Math.max(0.42, dt * 1.6);
      var bo = since < life ? 1 - ease((since - life * 0.45) / (life * 0.55)) : 0;
      this.box.style.left = (f.box[0] * 100) + '%'; this.box.style.top = (f.box[1] * 100) + '%';
      this.box.style.width = ((f.box[2] - f.box[0]) * 100) + '%'; this.box.style.height = ((f.box[3] - f.box[1]) * 100) + '%';
      this.box.style.opacity = (f.box[2] - f.box[0] > 0.97 && f.box[3] - f.box[1] > 0.97) ? 0 : bo;
    } else this.box.style.opacity = 0;

    /* scan line */
    if (t >= T.scan[0] && t < T.scan[1]) {
      var p = (t - T.scan[0]) / (T.scan[1] - T.scan[0]);
      this.scan.style.opacity = Math.min(1, 4 * (1 - p));
      this.scan.style.top = (ease(p) * 100 - 18) + '%';
    } else this.scan.style.opacity = 0;

    /* overlays and marks */
    var B = T.beats, k = B.length;
    for (var j = 0; j < k; j++) {
      var a = B[j][0], b = B[j][1];
      var tiles = this.tiles[j], shown = a + 0.4 + tiles.length * T.step;
      var oo = tiles.length ? win(t, shown, b, 0.5, 0.35) : win(t, a, b, 0.4, 0.35);
      this.overlays[j].style.opacity = oo;
      tiles.forEach(function (d, q) { d.style.opacity = win(t, a + 0.4 + q * T.step, b, 0.18, 0.35); });
      var labels = tiles.length ? shown + T.pause : a + 0.45;
      this.marks[j].forEach(function (d, q) {
        var mq = win(t, labels + q * 0.12, b, 0.3, 0.3);
        d.style.opacity = mq;
        d.style.transform = 'translate(-50%, -50%) scale(' + (0.85 + 0.15 * mq).toFixed(3) + ')';
      });
    }

    /* big step banner */
    var STEP = { scene: ['1', 'Compute the answer from the scene'], render: ['2', 'Draw the image'],
      inverse: ['3', 'Read the answer back from the pixels'], check: ['4', 'Check that the two answers match'] }[phase];
    if (this.renderPane('now', phase)) {
      this.now.className = 'ppa-now ' + phase;
      this.now.innerHTML = '<i>' + STEP[0] + '</i><span>' + STEP[1] + '</span>';
    }

    /* render pane */
    if (phase === 'render') {
      var cur = Math.max(0, fi);
      var fr = m.render.frames[steps[cur]];
      var first = m.render.frames[(cur > 0 ? steps[cur - 1] : -1) + 1];
      var since2 = rt - st0;
      var typed = clamp(since2 / Math.min(1.4, dt * 0.6), 0, 1);
      var list = '';
      for (var q = Math.max(0, cur - 4); q <= cur; q++) {
        var c = m.render.frames[steps[q]].code;
        if (q === cur) {
          var nch = Math.round(c.length * typed);
          list += '<li class="is-now">' + hl(c.slice(0, nch)) + (typed < 1 ? '<span class="ppa-caret"></span>' : '') + '</li>';
        } else list += '<li>' + esc(c) + '</li>';
      }
      var html = '<p class="ppa-label">' + (m.render.mode === 'saved' ? 'Renderer' :
        (first.event === fr.event ? 'Drawing call ' + fr.event : 'Drawing calls ' + first.event + '–' + fr.event) + ' of ' + m.render.events) + '</p><ul class="ppa-lines">' + list + '</ul>';
      if (this.renderPane('render', html)) this.panes.render.innerHTML = html;
    }

    /* inverse pane */
    if (phase === 'inverse') {
      var active = -1;
      for (var j2 = 0; j2 < k; j2++) if (t >= B[j2][0] && t < B[j2][1]) active = j2;
      var inFinal = t >= T.fin[0];
      /* The list is built once; each step changes state by class so CSS can ease it in and out. */
      if (!this.invItems) {
        var F = m.inverse.final, ol = el('ol', 'ppa-steps'), items = [];
        m.inverse.beats.forEach(function (bt, j3) {
          var li = el('li', 'is-wait', '<i>' + (j3 + 1) + '</i><div><b>' + esc(bt.title) + '</b><div class="ppa-more"><pre class="ppa-code">' +
            hl(bt.code) + '</pre><span class="ppa-note">' + esc(bt.note) + '</span></div></div>');
          ol.appendChild(li); items.push(li);
        });
        var last = el('li', 'is-wait', '<i>' + (k + 1) + '</i><div><b>' + esc(F.text || 'Decide') + '</b><div class="ppa-more"><pre class="ppa-code">' + hl(F.code) + '</pre>' +
          (F.values.length ? '<div class="ppa-vals">' + F.values.map(function (v) { return '<div>' + esc(v.label) + ' = <span>' + esc(v.value) + '</span></div>'; }).join('') + '</div>' : '') +
          '<div class="ppa-result" style="margin-top:8px">Answer <span class="ppa-chip pixels">' + esc(m.inverse.answer) + '</span></div></div></div>');
        ol.appendChild(last); items.push(last);
        this.panes.inverse.innerHTML = ''; this.panes.inverse.appendChild(ol);
        this.invItems = items; this.invAnswer = last.querySelector('.ppa-result');
      }
      var states = this.invItems.map(function (li, j3) {
        if (j3 === k) return inFinal ? 'is-now' : 'is-wait';
        return inFinal || j3 < active ? 'is-done' : j3 === active ? 'is-now' : 'is-wait';
      });
      var showAns = t >= T.fin[0] + 2;
      if (this.renderPane('inverse', states.join() + showAns)) {
        this.invItems.forEach(function (li, j3) { li.className = states[j3]; });
        this.invAnswer.style.opacity = showAns ? 1 : 0;
      }
    }

    /* controls */
    this.segs.forEach(function (s) {
      var p = clamp((t - s.span[0]) / (s.span[1] - s.span[0]), 0, 1);
      s.fill.style.width = (p * 100).toFixed(2) + '%';
      s.el.classList.toggle('is-now', s.key === phase);
    });
    var tt = fmt(t) + ' / ' + fmt(this.duration);
    if (this.renderPane('time', tt)) this.time.textContent = tt;

    /* Tell the page where we are (phase, inverse step), only when it changes. */
    var beat = -1;
    if (phase === 'inverse') { for (var j4 = 0; j4 < k; j4++) if (t >= B[j4][0] && t < B[j4][1]) beat = j4; if (t >= T.fin[0]) beat = k; }
    var where = phase + ':' + beat;
    if (where !== this.where) {
      this.where = where;
      this.root.dispatchEvent(new CustomEvent('ppa:position', { detail: { phase: phase, beat: beat, player: this } }));
    }
  };

  /* Jump to inverse step j (0-based; j = beats.length is the decision step) and pause there. */
  Player.prototype.showBeat = function (j) {
    var T = this.T, t = j >= T.beats.length ? T.fin[0] + 1.6 : T.beats[j][0] + 1.0;
    this.pause(true);
    this.seek(t);
  };
  Player.prototype.showPhase = function (p) {
    this.pause(true);
    this.seek(p === 'check' ? this.T.check[0] + 0.8 : this.T[p][0] + 0.001);
  };
  Player.prototype.destroy = function () {
    this.pause(false);
    if (this.io) this.io.disconnect();
    this.root.__ppa = null;
    var i = api.players.indexOf(this);
    if (i >= 0) api.players.splice(i, 1);
  };

  Player.prototype.seek = function (t) { this.fresh = false; this.renderAt(t); this.last = null; };
  Player.prototype.marks_ = function () {
    var T = this.T, a = [T.scene[0], T.render[0], T.inverse[0]];
    T.beats.forEach(function (b) { a.push(b[0]); });
    a.push(T.fin[0], T.check[0]);
    return a;
  };
  Player.prototype.step = function (dir) {
    var a = this.marks_(), t = this.t, target = dir > 0 ? null : 0;
    for (var i = 0; i < a.length; i++) {
      if (dir > 0 && a[i] > t + 0.05) { target = a[i]; break; }
      if (dir < 0 && a[i] < t - 0.4) target = a[i];
    }
    if (target === null) target = 0;
    this.pause(true);
    this.seek(target + 0.001);
  };
  Player.prototype.play = function () {
    if (this.playing) return;
    if (this.fresh) { this.fresh = false; this.renderAt(0); }
    this.playing = true; this.last = null;
    this.btn.innerHTML = PAUSE; this.btn.setAttribute('aria-label', 'Pause');
    var self = this;
    function tick(now) {
      if (!self.playing) return;
      if (self.last !== null) {
        var t = self.t + self.rate * (now - self.last) / 1000;
        if (t >= self.duration) t = 0;
        self.renderAt(t);
      }
      self.last = now;
      self.raf = requestAnimationFrame(tick);
    }
    this.raf = requestAnimationFrame(tick);
  };
  Player.prototype.pause = function (byUser) {
    this.playing = false;
    if (byUser) this.userPaused = true;
    cancelAnimationFrame(this.raf);
    this.btn.innerHTML = PLAY; this.btn.setAttribute('aria-label', 'Play');
  };
  Player.prototype.toggle = function (byUser) {
    if (this.playing) this.pause(byUser);
    else { this.userPaused = false; this.play(); }
  };

  var api = { players: [], Player: Player, hl: hl };
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var params = new URLSearchParams(window.location.search);
  var capture = params.has('capture');

  function mount(root) {
    if (root.__ppa) return Promise.resolve(root.__ppa);
    var src = root.getAttribute('data-src');
    var inline = root.querySelector('script[type="application/json"]');
    var base = root.getAttribute('data-base') || (src ? src.replace(/[^\/]*$/, '') : '');
    var load = inline ? Promise.resolve(JSON.parse(inline.textContent)) :
      fetch(src).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    root.innerHTML = '<div class="ppa-loading">Loading animation…</div>';
    return load.then(function (m) {
      if (capture) root.classList.add('is-capture');
      var p = new Player(root, m, base);
      root.__ppa = p;
      api.players.push(p);
      if (capture) return p;
      if (reduce) { p.seek(p.T.check[0] + 0.5); return p; }
      if ('IntersectionObserver' in window) {
        p.io = new IntersectionObserver(function (es) {
          es.forEach(function (e) {
            if (e.isIntersecting && e.intersectionRatio >= 0.35) { if (!p.userPaused && !document.hidden) p.play(); }
            else if (p.playing) p.pause(false);
          });
        }, { threshold: [0, 0.35, 0.6] });
        p.io.observe(root);
      } else p.play();
      return p;
    }).catch(function (err) {
      root.innerHTML = '<div class="ppa-loading">Animation could not be loaded (' + esc(err.message || err) + ').</div>';
    });
  }

  function mountAll(scope) {
    var roots = Array.prototype.slice.call((scope || document).querySelectorAll('.ppa:not([data-manual])'));
    if (!('IntersectionObserver' in window) || capture) return Promise.all(roots.map(mount));
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); mount(e.target); } });
    }, { rootMargin: '600px 0px' });
    roots.forEach(function (r) { io.observe(r); });
    return Promise.resolve();
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) api.players.forEach(function (p) { if (p.playing) { p.pause(false); p.resume = true; } });
    else api.players.forEach(function (p) { if (p.resume) { p.resume = false; p.play(); } });
  });

  api.mount = mount;
  api.mountAll = mountAll;
  window.PPAnim = api;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mountAll(); });
  else mountAll();
})();
