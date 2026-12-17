/* "One question, many variations": the three worlds beside the guitar.
 * Each panel is drawn from data/method-examples.json: the recorded measurements of the inverse
 * program on each image, plus masks computed here from the image pixels. */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var GREEN = "#12704b", ORANGE = "#d9480f", MAGENTA = "#c026d3", BLUE = "#285bd4";
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function rgb(c) { return "rgb(" + c.join(",") + ")"; }
  function svg(viewBox, inner) { return '<svg viewBox="' + viewBox.join(" ") + '" xmlns="' + NS + '">' + inner + "</svg>"; }
  function img(src, w, h) { return '<image href="' + src + '" width="' + w + '" height="' + h + '"/>'; }
  function loadImage(src) {
    return new Promise(function (ok, bad) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = bad; i.src = src; });
  }
  /* Draw the pixels of `image` inside box [x, y, w, h] that pass `keep(r, g, b)`, painted with `paint`. */
  function mask(image, box, keep, paint) {
    var c = document.createElement("canvas"); c.width = box[2]; c.height = box[3];
    var g = c.getContext("2d");
    g.drawImage(image, box[0], box[1], box[2], box[3], 0, 0, box[2], box[3]);
    var d = g.getImageData(0, 0, box[2], box[3]), p = d.data;
    for (var i = 0; i < p.length; i += 4) {
      if (keep(p[i], p[i + 1], p[i + 2])) { p[i] = paint[0]; p[i + 1] = paint[1]; p[i + 2] = paint[2]; }
      else { p[i] = p[i + 1] = p[i + 2] = 255; }
      p[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    return c;
  }
  function near(c, tol) { return function (r, g, b) { return Math.abs(r - c[0]) + Math.abs(g - c[1]) + Math.abs(b - c[2]) < tol; }; }
  /* Pixel belongs to colour c when it is closer to c than to the other ring colour. */
  function nearer(c, other, tol) {
    function d(r, g, b, k) { return Math.abs(r - k[0]) + Math.abs(g - k[1]) + Math.abs(b - k[2]); }
    return function (r, g, b) { var x = d(r, g, b, c); return x < tol && x < d(r, g, b, other); };
  }
  function code(text) {
    /* Drop docstrings and blank lines so the forward program fits its box. */
    return text.split("\n").filter(function (l) { return l.trim() && !/^\s*"""/.test(l); }).join("\n");
  }

  var WORLDS = {
    "profile-linked-ring-panel": {
      question: "Which panel contains interlocked rings?", size: [1060, 220],
      crop: [0, 0, 848, 220],  /* show the first four panels only, to keep the walkthrough simple */
      shown: function (m) { return m.panels.slice(0, 4); },
      scene: function (m) {
        return this.shown(m).map(function (p) {
          var on = "panel-" + p.panel === m.answer;
          return '<div' + (on ? ' class="hot"' : "") + "><dt>panels[" + (p.panel - 1) + "].linked</dt><dd>" + on + "</dd></div>";
        }).join("");
      },
      overlay: function (m) {
        return this.shown(m).map(function (p) {
          var on = "panel-" + p.panel === m.answer, b = p.box;
          return '<rect x="' + b[0] + '" y="' + b[1] + '" width="' + b[2] + '" height="' + b[3] + '" fill="none" stroke="' +
            (on ? MAGENTA : "#8b8f98") + '" stroke-width="' + (on ? 6 : 3) + '"' + (on ? "" : ' stroke-dasharray="10 8"') + "/>";
        }).join("");
      },
      inverse: function (m, image, box) {
        var S = this.size, shown = this.shown(m);
        box.append(el("p", "gv-step", "1. Cut the image into its panels"));
        var crops = el("div", "gv-five gv-four");
        shown.forEach(function (p) { crops.append(el("div", "gv-cell", svg(p.box, img(m.image, S[0], S[1])) + "<span>Panel " + p.panel + "</span>")); });
        box.append(crops);
        box.append(el("p", "gv-step", "2. Split each panel into its two ring colours, and count the connected pieces"));
        [0, 1].forEach(function (k) {
          var row = el("div", "gv-five gv-four");
          shown.forEach(function (p) {
            var cell = el("div", "gv-cell");
            cell.append(mask(image, p.box, nearer(p.colors[k], p.colors[1 - k], 150), p.colors[k]));
            cell.append(el("span", p.counts[k] > 1 ? "is-bad" : "is-good", p.counts[k] + (p.counts[k] === 1 ? " piece" : " pieces")));
            row.append(cell);
          });
          box.append(row);
        });
        box.append(el("p", "gv-step", "3. One unbroken piece of each colour means the rings are interlocked"));
        var verdict = el("div", "gv-five gv-four");
        shown.forEach(function (p) {
          var on = p.counts[0] === 1 && p.counts[1] === 1;
          verdict.append(el("div", "gv-chip " + (on ? "is-good" : "is-off"), p.counts.join(" + ") + "<br>" + (on ? "interlocked" : "stacked")));
        });
        box.append(verdict);
      }
    },
    "profile-band-checkpoint-count": {
      question: "How many black markers are inside the blue band?", size: [1100, 650],
      crop: [108, 103, 885, 426],  /* crop to the black plot frame, dropping the title, axis labels and legend */
      scene: function () {
        return ["trace_values", "lower_values", "upper_values"].map(function (f, i) {
          return "<div" + (i ? "" : ' class="hot"') + "><dt>" + f + "</dt><dd>6 numbers</dd></div>";
        }).join("");
      },
      overlay: function () { return ""; },
      inverse: function (m, image, box) {
        var S = this.size, cps = m.checkpoints;
        var xs = cps.map(function (c) { return c.x; }), ys = [];
        cps.forEach(function (c) { ys.push(c.upperY, c.lowerY, c.markerY); });
        var vb = [Math.min.apply(0, xs) - 70, Math.min.apply(0, ys) - 60, Math.max.apply(0, xs) - Math.min.apply(0, xs) + 140, Math.max.apply(0, ys) - Math.min.apply(0, ys) + 105];
        function edges() {
          return cps.map(function (c) {
            return '<path d="M' + c.x + " " + (vb[1] + 26) + "V" + (vb[1] + vb[3]) + '" stroke="#5b6472" stroke-width="1.5" stroke-dasharray="5 6" fill="none"/>' +
              '<path d="M' + (c.x - 22) + " " + c.upperY + "h44M" + (c.x - 22) + " " + c.lowerY + 'h44" stroke="' + MAGENTA + '" stroke-width="5" fill="none"/>' +
              '<text x="' + c.x + '" y="' + (vb[1] + 20) + '" text-anchor="middle" font-size="22" font-weight="700" fill="#16181d">T' + c.checkpoint + "</text>";
          }).join("");
        }
        box.append(el("p", "gv-step", "1. At each checkpoint, find the top and bottom edge of the blue band"));
        box.append(el("div", "gv-shot", svg(vb, img(m.image, S[0], S[1]) + edges())));
        box.append(el("p", "gv-step", "2. Find the centre of each black marker and compare it with the edges"));
        box.append(el("div", "gv-shot", svg(vb, img(m.image, S[0], S[1]) + edges() + cps.map(function (c) {
          return '<circle cx="' + c.x + '" cy="' + c.markerY + '" r="17" fill="none" stroke="' + (c.inside ? GREEN : ORANGE) + '" stroke-width="5"/>';
        }).join(""))));
        box.append(el("p", "gv-step", "3. Count the markers that sit between the two edges"));
        var chips = el("div", "gv-six");
        cps.forEach(function (c) { chips.append(el("div", "gv-chip " + (c.inside ? "is-good" : "is-bad"), "T" + c.checkpoint + "<br>" + (c.inside ? "inside" : "outside"))); });
        box.append(chips);
      }
    },
    "profile-conditioned-fragmented-circle-center-cdefdbd958": {
      question: "Which dot is at the circle’s center?", size: [512, 512],
      scene: function (m) {
        return '<div class="hot"><dt>center</dt><dd>(x, y)</dd></div>' +
          m.markers.map(function (k) { return "<div><dt>markers." + k.name + "</dt><dd>(x, y)</dd></div>"; }).join("");
      },
      overlay: function () { return ""; },
      inverse: function (m, image, box) {
        var S = this.size, c = m.center, r = m.radius, pad = 26;
        var vb = [c[0] - r - pad, c[1] - r - pad, 2 * (r + pad), 2 * (r + pad)];
        var ib = vb.map(Math.round);
        var circle = '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="' + r + '" fill="none" stroke="' + MAGENTA + '" stroke-width="3" stroke-dasharray="7 6"/>';
        var cross = '<path d="M' + (c[0] - 10) + " " + c[1] + "h20M" + c[0] + " " + (c[1] - 10) + 'v20" stroke="' + MAGENTA + '" stroke-width="3.5" fill="none"/>';
        var pair = el("div", "gv-two");
        var a = el("div", "gv-cell"); a.append(el("p", "gv-step", "1. Keep only the dark arc pixels"));
        a.append(mask(image, ib, function (R, G, B) { return Math.max(R, G, B) < 110; }, [22, 24, 29]));
        var b = el("div", "gv-cell"); b.append(el("p", "gv-step", "2. Fit one circle through them"));
        b.append(el("div", "gv-shot", svg(vb, img(m.image, S[0], S[1]) + circle + cross)));
        pair.append(a, b); box.append(pair);
        box.append(el("p", "gv-step", "3. Measure each dot’s distance to the fitted centre; the nearest wins"));
        var sorted = m.markers.slice().sort(function (p, q) { return p.distance - q.distance; });
        var lines = m.markers.map(function (k) {
          return '<line x1="' + c[0] + '" y1="' + c[1] + '" x2="' + k.x + '" y2="' + k.y + '" stroke="' + rgb(k.color) + '" stroke-width="3"/>';
        }).join("");
        var two = el("div", "gv-two");
        two.append(el("div", "gv-shot", svg(vb, img(m.image, S[0], S[1]) + lines + cross)));
        var max = sorted[sorted.length - 1].distance || 1;
        two.append(el("div", "gv-bars", sorted.map(function (k, i) {
          return '<div class="' + (i ? "" : "is-win") + '"><span><i style="background:' + rgb(k.color) + '"></i>' + esc(k.name) + "</span>" +
            '<b style="width:' + Math.max(2, k.distance / max * 100) + "%;background:" + rgb(k.color) + '"></b><em>' + k.distance.toFixed(1) + " px</em></div>";
        }).join("")));
        box.append(two);
      }
    }
  };

  function build(k, entry) {
    var W = WORLDS[entry.world], M = entry.displayMeasurements, ready = {}, played = false;
    var panel = el("div", "gv gv-alt");
    panel.dataset.world = String(k); panel.hidden = true;
    panel.innerHTML =
      '<div class="gv-head"><p class="gv-q"><em>Question: ' + W.question + '</em></p><div class="gv-pick" role="group" aria-label="Choose a variation">' +
      M.map(function (m, i) { return '<button type="button" aria-pressed="' + (i === 0) + '" data-i="' + i + '"><img src="' + m.image + '" alt="">' + (i + 1) + "</button>"; }).join("") +
      '</div></div><div class="gv-grid">' +
      '<div class="gv-col gv-fwd"><h3 class="gv-scene-title">Scene</h3><dl class="gv-scene"></dl><i class="gv-vline gv-vshort" aria-hidden="true"></i>' +
      '<h3>Forward program</h3><pre class="gv-code">' + esc(code(entry.forwardExcerpt.text)) + '</pre><i class="gv-vline" aria-hidden="true"></i></div>' +
      '<div class="gv-arrow gv-r1"><span>Renderer</span></div>' +
      '<div class="gv-col gv-img"><h3>Rendered image</h3><div class="gv-view"><svg viewBox="' + (W.crop || [0, 0].concat(W.size)).join(" ") + '" role="img" aria-label="Rendered image for the selected variation"></svg></div></div>' +
      '<div class="gv-arrow gv-r2"><span>Pixels only</span></div>' +
      '<div class="gv-col gv-inv"><h3>Inverse program</h3><div class="gv-meas"></div><i class="gv-vline" aria-hidden="true"></i></div>' +
      '<div class="gv-ans gv-a1"><span>Forward answer</span><strong data-gv="count"></strong></div><div class="gv-arrow gv-r3" aria-hidden="true"></div>' +
      '<div class="gv-match"><strong><span data-gv="count"></span> = <span data-gv="count"></span> <i>✓</i></strong><span>Answers match, so the question is kept</span></div>' +
      '<div class="gv-arrow gv-r4" aria-hidden="true"></div><div class="gv-ans gv-a2"><span>Inverse answer</span><strong data-gv="count"></strong></div></div>';
    function show(i) {
      var m = M[i];
      panel.querySelectorAll(".gv-pick button").forEach(function (b) { b.setAttribute("aria-pressed", String(+b.dataset.i === i)); });
      panel.querySelectorAll("[data-gv=count]").forEach(function (n) { n.textContent = m.answer; });
      panel.querySelector(".gv-scene").innerHTML = W.scene(m);
      panel.querySelector(".gv-view svg").innerHTML = img(m.image, W.size[0], W.size[1]) + W.overlay(m);
      var box = panel.querySelector(".gv-meas");
      (ready[i] || (ready[i] = loadImage(m.image))).then(function (image) {
        if (panel.querySelector('.gv-pick button[aria-pressed="true"]').dataset.i !== String(i)) return;
        box.replaceChildren();
        W.inverse(m, image, box);
        if (panel.dataset.seen) window.gvPlay(panel, played);
        played = true;
      });
    }
    panel.querySelectorAll(".gv-pick button").forEach(function (b) { b.addEventListener("click", function () { show(+b.dataset.i); }); });
    show(0);
    return panel;
  }

  /* Play a panel as a sequence: scene, forward program and its answer, then the renderer, the image,
   * each inverse step, the inverse answer, and finally the comparison. */
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function sequence(panel) {
    function q(s) { return [].slice.call(panel.querySelectorAll(s)); }
    var groups = [
      q(".gv-fwd > .gv-scene-title, .gv-fwd > .gv-scene"),
      q(".gv-fwd > .gv-vshort"),
      q(".gv-fwd > h3:not(.gv-scene-title), .gv-fwd > code, .gv-fwd > .gv-code"),
      q(".gv-fwd > .gv-vline:not(.gv-vshort)"),
      q(".gv-a1"),
      q(".gv-r1"),
      q(".gv-img"),
      q(".gv-r2, .gv-wire"),
      q(".gv-inv > h3")
    ];
    /* each inverse step appears together with the picture under it */
    var steps = q(".gv-meas > *");
    if (!steps.length) steps = q(".gv-inv > *").filter(function (e) { return e.tagName !== "H3" && !e.classList.contains("gv-vline"); });
    var group = null;
    steps.forEach(function (e) {
      if (e.classList.contains("gv-step") || e.classList.contains("gv-two") || !group) { group = []; groups.push(group); }
      group.push(e);
    });
    groups.push(q(".gv-inv > .gv-vline"), q(".gv-a2"), q(".gv-r3, .gv-r4"), q(".gv-match"));
    return groups.filter(function (g) { return g.length; });
  }
  window.gvPlay = function (panel, quick) {
    if (still || panel.hidden) return;
    var gap = quick ? 0.16 : 0.42;
    sequence(panel).forEach(function (g, i) {
      g.forEach(function (e) {
        e.classList.remove("gv-anim");
        e.style.setProperty("--d", (i * gap).toFixed(2) + "s");
        void e.getBoundingClientRect();
        e.classList.add("gv-anim");
      });
    });
  };
  var seen = "IntersectionObserver" in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      seen.unobserve(en.target);
      en.target.dataset.seen = "1";
      window.gvPlay(en.target);
    });
  }, { threshold: 0.3 }) : null;
  function watch(panel) { if (seen) seen.observe(panel); else panel.dataset.seen = "1"; }
  document.querySelectorAll(".gv").forEach(watch);

  var host = document.getElementById("gv-alts");
  if (!host) return;
  var tabs = document.querySelectorAll(".gv-tabs button");
  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      tabs.forEach(function (t) { t.setAttribute("aria-selected", String(t === tab)); });
      document.querySelectorAll(".gv").forEach(function (p) {
        p.hidden = (p.dataset.world || "0") !== tab.dataset.world;
        if (!p.hidden) { p.dataset.seen = "1"; window.gvPlay(p); }
      });
      window.dispatchEvent(new Event("resize"));
    });
  });
  fetch("data/method-examples.json").then(function (r) { return r.json(); }).then(function (data) {
    data.forEach(function (entry, i) { if (WORLDS[entry.world]) host.append(build(i + 1, entry)); });
    host.querySelectorAll(".gv").forEach(watch);
  }).catch(function () {});
})();
