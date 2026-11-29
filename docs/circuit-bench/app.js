/* The editor: workplane, palette, wiring, selection, zoom, copy and paste, undo, simulation. */
(function () {
  'use strict';
  var GRID = 10, KEY = 'circuit-bench-doc';
  var COLOURS = ['#d92b2b', '#222222', '#2e9e44', '#2b6fd9', '#e6b800', '#f07f1a', '#8d44c9', '#f2f2f2'];
  var $ = function (id) { return document.getElementById(id); };
  var svg = $('cv'), world = $('world'), wrap = $('wrap');
  var doc = { parts: [], wires: [], next: 1 }, view = { x: 0, y: 0, k: 1.5 };
  var sel = new Set(), running = false, rt = { pressed: {} }, result = null, st = Sim.newState(), lastTick = 0, lastSig = '', idle = 0;
  var undo = [], redo = [], clip = null, wireColour = COLOURS[2], wireCurved = true, muted = false, audio = null, mode = null, spaceDown = false, inspKey = null, lastPt = { x: 0, y: 0 };

  // ---------- geometry ----------
  function snap(v) { return Math.round(v / GRID) * GRID; }
  function rotPt(x, y, rot) { switch (((rot % 360) + 360) % 360) { case 90: return { x: -y, y: x }; case 180: return { x: -x, y: -y }; case 270: return { x: y, y: -x }; case 0: return { x: x, y: y }; }
    var a = rot * Math.PI / 180, c = Math.cos(a), n = Math.sin(a); return { x: +(x * c - y * n).toFixed(3), y: +(x * n + y * c).toFixed(3) }; }
  function boxFor(p) { var d = Parts[p.type]; return d.boxOf ? d.boxOf(p) : d.box; }
  function part(id) { for (var i = 0; i < doc.parts.length; i++) if (doc.parts[i].id === id) return doc.parts[i]; return null; }
  function wire(id) { for (var i = 0; i < doc.wires.length; i++) if (doc.wires[i].id === id) return doc.wires[i]; return null; }
  function termPos(ref) { var p = part(ref.part); if (!p) return null; var t = Parts[p.type].terms[ref.term], q = rotPt(p.flip ? -t.x : t.x, t.y, p.rot); return { x: p.x + q.x, y: p.y + q.y }; }
  function partBox(p) { var b = boxFor(p), f = p.flip ? -1 : 1, xs = [], ys = []; [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].forEach(function (q) { var r = rotPt(f * q[0], q[1], p.rot); xs.push(p.x + r.x); ys.push(p.y + r.y); }); return [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)]; }
  function wirePts(w) { var a = termPos(w.from), b = termPos(w.to); return a && b ? [a].concat(w.bends, [b]) : []; }
  function toWorld(e) { var r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k }; }
  function overCanvas(e) { var r = svg.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; }

  // ---------- document changes ----------
  function checkpoint() { undo.push(JSON.stringify(doc)); if (undo.length > 200) undo.shift(); redo.length = 0; }
  function changed() { try { localStorage.setItem(KEY, JSON.stringify(doc)); } catch (e) { } linkCache = null; if (running) simulate(0); render(); }   // solve again at the same instant: the clock must not jump
  // ---------- a terminal that sits on a breadboard hole is plugged into it; two legs that touch are joined ----------
  var linkCache = null;
  function plugLinks() {
    var holes = {}, links = [];
    doc.parts.forEach(function (p) { if (Parts[p.type].board) Object.keys(Parts[p.type].terms).forEach(function (t) { var q = termPos({ part: p.id, term: t }); holes[Math.round(q.x) + ',' + Math.round(q.y)] = { part: p.id, term: t }; }); });
    if (Object.keys(holes).length) doc.parts.forEach(function (p) {
      if (Parts[p.type].board) return;
      Object.keys(Parts[p.type].terms).forEach(function (t) {
        var q = termPos({ part: p.id, term: t }), hx = snap(q.x), hy = snap(q.y), hole = holes[hx + ',' + hy];
        if (hole && Math.abs(q.x - hx) <= 2.5 && Math.abs(q.y - hy) <= 2.5) links.push({ from: { part: p.id, term: t }, to: hole, x: q.x, y: q.y });
      });
    });
    var legs = [];
    doc.parts.forEach(function (p) { if (!Parts[p.type].board) Object.keys(Parts[p.type].terms).forEach(function (t) { var q = termPos({ part: p.id, term: t }); legs.push({ ref: { part: p.id, term: t }, x: q.x, y: q.y }); }); });
    legs.sort(function (a, b) { return a.x - b.x; });
    for (var i = 0; i < legs.length; i++) for (var j = i + 1; j < legs.length && legs[j].x - legs[i].x <= 2.5; j++)
      if (legs[i].ref.part !== legs[j].ref.part && Math.abs(legs[i].y - legs[j].y) <= 2.5) links.push({ from: legs[i].ref, to: legs[j].ref, x: legs[i].x, y: legs[i].y, touch: true });
    return links;
  }
  function simDoc() { if (!linkCache) linkCache = plugLinks(); return { parts: doc.parts, wires: doc.wires.concat(linkCache) }; }
  // ---------- simulation in time ----------
  function simulate(h) { result = Sim.step(simDoc(), rt, st, h); lastSig = signature(); }
  function signature() {                    // what can be seen of the result; the workplane is redrawn only when it changes
    if (!result) return ''; var a = [result.warnings.length];
    doc.parts.forEach(function (p) { var r = result.parts[p.id]; if (r) a.push(r.bright === undefined ? '' : r.bright.toFixed(2), r.burnt ? 1 : 0, p.type === 'lcd' ? [r.rev, r.blink, r.powered, (r.back || 0).toFixed(2), r.contrast] : r.sig || r.text || ''); });
    return a.join('|');
  }
  function has(type) { return doc.parts.some(function (p) { return p.type === type; }); }
  // How fast the simulation runs against the clock on the wall, and how small its steps must be.
  // A scope on a fast timebase asks for slow motion: whatever its screen holds, a hundred
  // nanoseconds or ten seconds, the sweep crosses it in about SWEEP seconds of real time and the
  // simulator takes enough steps to draw it. Without a scope the circuit runs at the speed of life.
  var SWEEP = 1, BUDGET = 12, keepUp = 1;
  function times(x) {                       // 2 significant figures, with a space between thousands
    var p = Math.pow(10, Math.max(0, Math.floor(Math.log10(x)) - 1));
    return (Math.round(x / p) * p).toLocaleString('en-GB').replace(/,/g, ' ');
  }
  function clock() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  function sweep() {
    var rate = 1, fine = Infinity;
    doc.parts.forEach(function (p) {
      if (p.type !== 'scope' || +p.props.hold) return;
      var td = +p.props.tdiv || 1e-6;
      rate = Math.min(rate, td * Sim.SCOPE.divX / SWEEP);
      fine = Math.min(fine, td / Sim.SCOPE.perDiv);
    });
    return { rate: rate, fine: fine };
  }
  function scopeKnob(p, which, dir) {       // the next timebase, or the next number of volts to a division
    var list = which === 'time' ? Sim.SCOPE.tdiv : Sim.SCOPE.vdiv, key = which === 'time' ? 'tdiv' : 'vdiv';
    var cur = +p.props[key], i = 0, best = Infinity, k;
    for (k = 0; k < list.length; k++) if (Math.abs(list[k] - cur) < best) { best = Math.abs(list[k] - cur); i = k; }
    p.props[key] = list[Math.max(0, Math.min(list.length - 1, i + (which === 'time' ? -dir : dir)))];   // a faster sweep is fewer seconds to the division
  }
  function genKnob(p, dir) {                // the next frequency in the series 1, 2, 5, 10 and so on
    var list = Sim.GEN.freq, cur = +p.props.freq, i = 0, best = Infinity, k;
    for (k = 0; k < list.length; k++) if (Math.abs(Math.log(list[k] / cur)) < best) { best = Math.abs(Math.log(list[k] / cur)); i = k; }
    p.props.freq = list[Math.max(0, Math.min(list.length - 1, i + dir))];
  }
  // When the supply is switched on the gates come alive one after another (see sim.js), which takes
  // a few tens of nanoseconds. That is a model of what happens, not something to watch, so it is
  // over and done with before the clock starts: the circuit is already alive at time zero.
  function settle() {
    var sd = simDoc(), guard = 0, t0;
    result = Sim.step(sd, rt, st, 0);
    while (isFinite(result.nextChip) && guard++ < 600) result = Sim.step(sd, rt, st, Math.max(result.nextChip - st.t, 0));
    t0 = st.t;
    Object.keys(st.chip).forEach(function (id) {
      var cs = st.chip[id];
      if (cs.wake) cs.wake = cs.wake.map(function (w) { return w - t0; });
      if (cs.q) cs.q.forEach(function (q) { q.forEach(function (e) { e.at -= t0; }); });
    });
    st.t = 0; st.scope = {};
    result = Sim.step(sd, rt, st, 0); lastSig = signature();
  }
  function advance(dt) {                    // move the simulation on by dt seconds of real time
    var sd = simDoc(), sw = sweep(), fine = sw.fine, next = result ? result.next : Infinity, guard = 0;
    if (!isFinite(fine) && (has('capacitor') || has('gen') || has('nmos') || has('pmos'))) fine = 0.004;   // a transistor's gate is a capacitor too
    if (!isFinite(fine) && !isFinite(next)) {            // nothing in the circuit moves by itself
      idle += dt;
      if (!has('lcd') || idle < 0.1) return false;
      result = Sim.step(sd, rt, st, idle); idle = 0;
    } else {
      // A frame may spend only BUDGET milliseconds on the circuit, so that the browser always has
      // time left to draw and to notice a click on Stop. A circuit with more steps than that runs
      // slower than asked, and the status line says so.
      var target = st.t + dt * sw.rate, t0 = st.t, until = clock() + BUDGET;
      while (st.t < target && guard++ < 3000) {
        var h = Math.min(fine, target - st.t);
        next = result ? result.next : Infinity;
        if (next > st.t && next - st.t < h) h = next - st.t;             // stop where a gate changes
        result = Sim.step(sd, rt, st, h);
        if ((guard & 7) === 0 && clock() > until) break;
      }
      var got = (st.t - t0) / (target - t0);
      keepUp = keepUp * 0.9 + 0.1 * (got < 1 ? got : 1);                  // how much of the asked-for speed it reaches
    }
    var sig = signature(); if (sig === lastSig) return false; lastSig = sig; return true;
  }
  // ---------- the sound of buzzers ----------
  function sound() {
    var vol = 0; if (running && result && !muted) doc.parts.forEach(function (p) { var r = result.parts[p.id]; if (p.type === 'buzzer' && r && r.sound > vol) vol = r.sound; });
    try {
      if (!audio) {
        if (!vol) return; var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        var ctx = new AC(), osc = ctx.createOscillator(), gain = ctx.createGain(); osc.type = 'square'; osc.frequency.value = 2300; gain.gain.value = 0; osc.connect(gain); gain.connect(ctx.destination); osc.start(); audio = { ctx: ctx, gain: gain };
      }
      if (vol && audio.ctx.state === 'suspended') audio.ctx.resume();
      audio.gain.gain.setTargetAtTime(0.05 * vol, audio.ctx.currentTime, 0.01);
    } catch (e) { }
  }
  // A frame costs the simulation, the rebuilding of the drawing, and the browser's painting of it,
  // and in some browsers (Safari) the painting is much the largest part. So the loop measures the
  // whole of it, up to the first moment the browser is free again, and when a frame took longer
  // than a frame should, it waits as long again before the next one: at least half of the time
  // is then left for the browser to notice the mouse and the keyboard.
  function tick(now) {
    var t0 = clock(), drew = false;
    if (running) { var dt = Math.min(0.05, Math.max(0, (now - lastTick) / 1000)); if (dt > 0 && advance(dt)) { render(); drew = true; } }
    lastTick = now;
    if (!drew) { requestAnimationFrame(tick); return; }
    setTimeout(function () {                                       // runs once the drawing has been painted
      var busy = clock() - t0;
      if (busy > 20) setTimeout(function () { requestAnimationFrame(tick); }, Math.min(250, busy)); else requestAnimationFrame(tick);
    }, 0);
  }
  requestAnimationFrame(tick);
  function restore(json) { doc = JSON.parse(json); sel.clear(); mode = null; inspKey = null; changed(); }
  function doUndo() { if (!undo.length) return; redo.push(JSON.stringify(doc)); restore(undo.pop()); }
  function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(doc)); restore(redo.pop()); }
  function newName(type) { var pre = Parts[type].prefix, n = 1, used = {}; doc.parts.forEach(function (p) { used[p.name] = 1; }); while (used[pre + n]) n++; return pre + n; }
  function addPart(type, x, y, props, rot, flip) {
    var p = { id: 'p' + (doc.next++), type: type, name: newName(type), x: snap(x), y: snap(y), rot: rot || 0, props: Object.assign({}, Parts[type].defaults, props || {}) };
    if (flip) p.flip = true;
    doc.parts.push(p); return p;
  }
  function addWire(from, to, colour, bends, curved) { var w = { id: 'w' + (doc.next++), from: from, to: to, colour: colour || wireColour, bends: bends || [] }; if (curved) w.curved = true; doc.wires.push(w); return w; }
  function removeSelection() {
    if (!sel.size) return; checkpoint();
    doc.wires = doc.wires.filter(function (w) { return !sel.has(w.id) && !sel.has(w.from.part) && !sel.has(w.to.part); });
    doc.parts = doc.parts.filter(function (p) { return !sel.has(p.id); });
    sel.clear(); changed();
  }
  function rotateSelection(deg) {
    deg = typeof deg === 'number' ? deg : 90;
    var ps = doc.parts.filter(function (p) { return sel.has(p.id); }); if (!ps.length) return; checkpoint();
    var cx = 0, cy = 0; ps.forEach(function (p) { cx += p.x; cy += p.y; }); cx = snap(cx / ps.length); cy = snap(cy / ps.length);
    var turn = function (o) { var q = rotPt(o.x - cx, o.y - cy, deg); o.x = deg === 90 ? cx + q.x : snap(cx + q.x); o.y = deg === 90 ? cy + q.y : snap(cy + q.y); };
    ps.forEach(function (p) { turn(p); p.rot = (p.rot + deg) % 360; });
    doc.wires.forEach(function (w) { if (sel.has(w.from.part) && sel.has(w.to.part)) w.bends.forEach(turn); });
    changed();
  }
  function flipSelection() {               // mirror left to right; with Rotate this gives every orientation
    var ps = doc.parts.filter(function (p) { return sel.has(p.id); }); if (!ps.length) return; checkpoint();
    var cx = 0; ps.forEach(function (p) { cx += p.x; }); cx = snap(cx / ps.length);
    ps.forEach(function (p) { p.x = 2 * cx - p.x; p.rot = (360 - p.rot) % 360; if (p.flip) delete p.flip; else p.flip = true; });
    doc.wires.forEach(function (w) { if (sel.has(w.from.part) && sel.has(w.to.part)) w.bends.forEach(function (b) { b.x = 2 * cx - b.x; }); });
    changed();
  }
  function copySelection() {
    var ps = doc.parts.filter(function (p) { return sel.has(p.id); }); if (!ps.length) return false;
    clip = JSON.stringify({ parts: ps, wires: doc.wires.filter(function (w) { return sel.has(w.from.part) && sel.has(w.to.part); }) }); return true;
  }
  function paste(dx, dy) {
    if (!clip) return; checkpoint(); var c = JSON.parse(clip), map = {}; sel.clear();
    c.parts.forEach(function (p) { var q = addPart(p.type, p.x + dx, p.y + dy, p.props, p.rot, p.flip); map[p.id] = q.id; sel.add(q.id); });
    c.wires.forEach(function (w) { addWire({ part: map[w.from.part], term: w.from.term }, { part: map[w.to.part], term: w.to.term }, w.colour, w.bends.map(function (b) { return { x: b.x + dx, y: b.y + dy }; }), w.curved); });
    clip = JSON.stringify({ parts: c.parts.map(function (p) { p.x += dx; p.y += dy; return p; }), wires: c.wires.map(function (w) { w.bends.forEach(function (b) { b.x += dx; b.y += dy; }); return w; }) });
    changed();
  }

  // ---------- drawing ----------
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function drawPart(p, cls) {
    var d = Parts[p.type], b = boxFor(p), r = running && result ? result.parts[p.id] : null;
    var live = p.type === 'slide' || p.type === 'button' || p.type === 'pot' || p.type === 'dip4' || p.type === 'dip8';
    var s = '<g class="part ' + (cls || '') + (live ? ' live' : '') + '" data-part="' + p.id + '" transform="translate(' + p.x + ',' + p.y + ') rotate(' + p.rot + ')' + (p.flip ? ' scale(-1,1)' : '') + '">';
    s += '<rect class="hit" x="' + b[0] + '" y="' + b[1] + '" width="' + (b[2] - b[0]) + '" height="' + (b[3] - b[1]) + '"/>';
    var body = d.draw(p, r, running, !!rt.pressed[p.id]);
    if (p.flip) body = body.replace(/<text x="(-?[\d.]+)"([^>]*)>/g, function (m, x, rest) {      // keep the lettering readable
      return '<text transform="scale(-1,1)" x="' + (rest.indexOf('"end"') >= 0 ? x : -x) + '"' + rest + '>'; });
    s += body;
    if (sel.has(p.id) && !cls) s += '<rect class="selbox" x="' + (b[0] - 5) + '" y="' + (b[1] - 5) + '" width="' + (b[2] - b[0] + 10) + '" height="' + (b[3] - b[1] + 10) + '" rx="4"/>';
    return s + '</g>';
  }
  function poly(pts, curved) {            // the path of a wire: straight pieces, with rounded corners if it is curved
    var d = 'M' + pts[0].x + ',' + pts[0].y, i, R = 16;
    for (i = 1; i < pts.length; i++) {
      var q = pts[i], a = pts[i - 1], b = pts[i + 1];
      if (!curved || !b) { d += 'L' + q.x + ',' + q.y; continue; }
      var la = Math.hypot(q.x - a.x, q.y - a.y), lb = Math.hypot(b.x - q.x, b.y - q.y), r = Math.min(R, la / 2, lb / 2);
      if (r < 1) { d += 'L' + q.x + ',' + q.y; continue; }
      d += 'L' + (q.x + (a.x - q.x) * r / la).toFixed(1) + ',' + (q.y + (a.y - q.y) * r / la).toFixed(1) + 'Q' + q.x + ',' + q.y + ' ' + (q.x + (b.x - q.x) * r / lb).toFixed(1) + ',' + (q.y + (b.y - q.y) * r / lb).toFixed(1);
    }
    return d;
  }
  function render() {
    if (running && !result) simulate(0);
    var h = '', i;
    var termsOf = function (p) {
      var ts = Parts[p.type].terms, r = Parts[p.type].termR || 6.5, o = '';
      Object.keys(ts).forEach(function (t) {
        var q = termPos({ part: p.id, term: t }), lab = typeof ts[t].label === 'function' ? ts[t].label(p) : ts[t].label;
        o += '<circle class="term" data-part="' + p.id + '" data-term="' + t + '" cx="' + q.x + '" cy="' + q.y + '" r="' + r + '"><title>' + esc((Parts[p.type].board ? '' : p.name + ': ') + lab) + '</title></circle>';
      });
      return o;
    };
    var boards = doc.parts.filter(function (p) { return Parts[p.type].board; }), others = doc.parts.filter(function (p) { return !Parts[p.type].board; });
    boards.forEach(function (p) { h += drawPart(p) + termsOf(p); });          // boards lie under everything else
    others.forEach(function (p) { h += drawPart(p); });
    doc.wires.forEach(function (w) {
      var pts = wirePts(w); if (!pts.length) return; var s = poly(pts, w.curved), a = pts[0], b = pts[pts.length - 1];
      h += '<g data-wire="' + w.id + '">';
      if (sel.has(w.id)) h += '<path class="wire-sel" d="' + s + '"/>';
      h += '<path class="wire-case" d="' + s + '"/><path class="wire" stroke="' + w.colour + '" d="' + s + '"/><path class="wire-hit" d="' + s + '"/>';
      h += '<circle cx="' + a.x + '" cy="' + a.y + '" r="3.2" fill="' + w.colour + '" stroke="#000" stroke-opacity="0.45"/><circle cx="' + b.x + '" cy="' + b.y + '" r="3.2" fill="' + w.colour + '" stroke="#000" stroke-opacity="0.45"/>';
      if (sel.has(w.id) && !running) w.bends.forEach(function (q, j) { h += '<circle class="bend" data-bend="' + w.id + ':' + j + '" cx="' + q.x + '" cy="' + q.y + '" r="4.5"/>'; });
      h += '</g>';
    });
    (running && linkCache ? linkCache : plugLinks()).forEach(function (l) {                              // a leg in a hole, or two legs joined
      h += l.touch ? '<circle cx="' + l.x + '" cy="' + l.y + '" r="3.6" fill="#c9cdd3" stroke="#4d535b" stroke-width="1.2" pointer-events="none"/>' : '<circle cx="' + l.x + '" cy="' + l.y + '" r="2.8" fill="#16181b" pointer-events="none"/>'; });
    others.forEach(function (p) { h += termsOf(p); });
    if (mode && mode.type === 'wire') { var wp = poly([termPos(mode.from)].concat(mode.bends, [mode.cur]), wireCurved); h += '<path class="wire-case" d="' + wp + '"/><path class="wire" stroke="' + wireColour + '" d="' + wp + '"/>'; }
    if (mode && mode.type === 'place' && mode.shown) h += drawPart({ id: '', type: mode.ptype, x: mode.x, y: mode.y, rot: mode.rot || 0, flip: !!Parts[mode.ptype].flipped, props: mode.props || Parts[mode.ptype].defaults }, 'ghost');
    if (mode && mode.type === 'band') h += '<rect class="band" x="' + Math.min(mode.a.x, mode.b.x) + '" y="' + Math.min(mode.a.y, mode.b.y) + '" width="' + Math.abs(mode.a.x - mode.b.x) + '" height="' + Math.abs(mode.a.y - mode.b.y) + '"/>';
    world.innerHTML = h;
    world.setAttribute('transform', 'translate(' + view.x + ',' + view.y + ') scale(' + view.k + ')');
    var g = 2 * GRID * view.k; while (g < 12) g *= 2;
    wrap.style.backgroundSize = g + 'px ' + g + 'px'; wrap.style.backgroundPosition = (view.x - g / 2) + 'px ' + (view.y - g / 2) + 'px';
    wrap.classList.toggle('running', running); svg.classList.toggle('wiring', !!(mode && mode.type === 'wire'));
    svg.style.cursor = mode && mode.type === 'pan' ? 'grabbing' : mode && (mode.type === 'wire' || mode.type === 'place') ? 'crosshair' : spaceDown ? 'grab' : '';
    $('run').textContent = running ? 'Stop simulation' : 'Start simulation'; $('run').classList.toggle('on', running);
    $('undo').disabled = !undo.length || running; $('redo').disabled = !redo.length || running;
    $('rot').disabled = $('flip').disabled = $('del').disabled = running || !sel.size;
    Array.prototype.forEach.call(document.querySelectorAll('.pitem'), function (el) { el.classList.toggle('on', !!(mode && mode.type === 'place' && mode.key === el.dataset.type)); });
    Array.prototype.forEach.call(document.querySelectorAll('.sw'), function (el) { el.classList.toggle('on', el.dataset.c === wireColour); });
    $('curve').classList.toggle('on', wireCurved); $('curve').textContent = wireCurved ? 'Curved' : 'Straight';
    sound(); $('mute').textContent = muted ? 'Sound off' : 'Sound on';
    status(); var key = Array.from(sel).join(',') + '|' + running; if (key !== inspKey) { inspKey = key; inspector(); }
  }
  function status() {
    var st = $('st'), msg, warn = false;
    if (running && result && result.warnings.length) { msg = '⚠ ' + result.warnings.join('  ·  '); warn = true; }
    else if (running && has('scope')) {
      var rate = sweep().rate, slow = rate < 1 ? ', slowed down ' + times(1 / rate) + ' times so that the sweep can be watched' : '';
      if (keepUp < 0.8) slow += (rate < 1 ? ', and ' + times(1 / keepUp) + ' times more' : ', slowed down ' + times(1 / keepUp) + ' times') + ' because this computer cannot keep up';
      msg = 'Time ' + Sim.fmt(result.t, 's') + slow + '. The simulation is running. Click a switch to move it, hold a push button to press it; the buttons under the screen set the timebase, the volts to a division and HOLD.';
    }
    else if (running) msg = (has('capacitor') ? 'Time ' + result.t.toFixed(1) + ' s. ' : '') + (keepUp < 0.8 ? 'Slowed down ' + times(1 / keepUp) + ' times because this computer cannot keep up. ' : '') + 'The simulation is running. Click a switch to move it, hold a push button to press it, drag a knob to turn it. Stop the simulation to change the circuit.';
    else if (mode && mode.type === 'wire') msg = 'Click on free space to bend the wire, click on a terminal to finish it. Esc cancels.';
    else if (mode && mode.type === 'place') msg = 'Click on the workplane to put the ' + Parts[mode.ptype].name.toLowerCase() + ' down. R turns it, Esc cancels.';
    else msg = 'Drag a part from the left. Click a terminal to start a wire. Scroll or use the arrow keys to move the view; Ctrl + scroll zooms.';
    st.textContent = msg; st.classList.toggle('warn', warn);
  }

  // ---------- inspector ----------
  function inspector() {
    var el = $('insp'), ids = Array.from(sel), h = '', p, w;
    if (ids.length === 1 && (p = part(ids[0]))) {
      h += '<h2>' + esc(Parts[p.type].name) + '</h2><label>Name</label><input type="text" data-f="name" value="' + esc(p.name) + '">';
      if (p.type === 'resistor' || p.type === 'pot') {
        var o = +p.props.ohms, u = o >= 1e6 ? 1e6 : o >= 1e3 ? 1e3 : 1;
        h += '<label>Resistance</label><div class="row"><input type="number" data-f="ohms" min="0" step="any" value="' + (o / u) + '"><select data-f="unit"><option value="1"' + (u === 1 ? ' selected' : '') + '>Ω</option><option value="1000"' + (u === 1e3 ? ' selected' : '') + '>kΩ</option><option value="1000000"' + (u === 1e6 ? ' selected' : '') + '>MΩ</option></select></div>';
        if (p.type === 'pot') h += '<label>Knob position</label><input type="range" data-f="potpos" min="0" max="100" value="' + Math.round(100 * (+p.props.pos || 0)) + '" style="width:100%"><p>While the simulation runs you can also drag the knob round.</p>';
      } else if (p.type === 'buzzer') {
        h += '<p>It sounds when it has about 1.5 V or more the right way round, and takes 20 mA at 5 V.</p>';
      } else if (p.type === 'capacitor') {
        var fa = +p.props.farads, cu = fa >= 1 ? 1 : fa >= 1e-3 ? 1e-3 : fa >= 1e-6 ? 1e-6 : 1e-9, opt = function (v, t) { return '<option value="' + v + '"' + (cu === v ? ' selected' : '') + '>' + t + '</option>'; };
        h += '<label>Capacitance</label><div class="row"><input type="number" data-f="farads" min="0" step="any" value="' + +(fa / cu).toPrecision(6) + '"><select data-f="funit">' + opt(1e-9, 'nF') + opt(1e-6, 'µF') + opt(1e-3, 'mF') + opt(1, 'F') + '</select></div>';
      } else if (p.type === 'chip') {
        h += '<label>Type</label><select data-f="kind">' + Object.keys(Sim.CHIPS).map(function (k) { return '<option value="' + k + '"' + (k === p.props.kind ? ' selected' : '') + '>74HC' + k.slice(2) + ', ' + Sim.CHIPS[k].name + '</option>'; }).join('') + '</select><p>Pin 7 is ground and pin 14 the supply. Pin 1 is at the dot.</p>';
      } else if (p.type === 'seg7') {
        h += '<label>Common pin</label><select data-f="common"><option value="cathode"' + (p.props.common !== 'anode' ? ' selected' : '') + '>Cathode (to −)</option><option value="anode"' + (p.props.common === 'anode' ? ' selected' : '') + '>Anode (to +)</option></select><p>Every segment is an LED and needs its own resistor.</p>';
      } else if (p.type === 'dip4' || p.type === 'dip8') {
        h += '<p>Start the simulation and click a switch to move it. Up is on: the switch then joins its upper and lower pins.</p>';
      } else if (p.type === 'label') {
        h += '<label>Text</label><input type="text" data-f="text" value="' + esc(p.props.text) + '">';
      } else if (p.type === 'led') {
        h += '<label>Colour</label><select data-f="colour">' + Object.keys(Sim.LED).map(function (c) { return '<option' + (c === p.props.colour ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>';
      } else if (p.type === 'supply') {
        h += '<label>Voltage, V</label><input type="number" data-f="volts" min="0" max="30" step="0.1" value="' + p.props.volts + '">';
      } else if (p.type === 'scope') {
        var secs = function (s) { return s >= 1 ? s + ' s' : Sim.fmt(s, 's'); };
        h += '<label>Timebase, in a division</label><select data-f="tdiv">' + Sim.SCOPE.tdiv.map(function (v) { return '<option value="' + v + '"' + (Math.abs(v - p.props.tdiv) < v / 100 ? ' selected' : '') + '>' + secs(v) + '</option>'; }).join('') + '</select>';
        h += '<label>Volts in a division</label><select data-f="vdiv">' + Sim.SCOPE.vdiv.map(function (v) { return '<option value="' + v + '"' + (+p.props.vdiv === v ? ' selected' : '') + '>' + v + ' V</option>'; }).join('') + '</select>';
        h += '<label>The sweep starts when</label><div class="row"><select data-f="src"><option value="1"' + (p.props.src !== '2' ? ' selected' : '') + '>channel 1</option><option value="2"' + (p.props.src === '2' ? ' selected' : '') + '>channel 2</option></select>' +
             '<select data-f="edge"><option value="rise"' + (p.props.edge !== 'fall' ? ' selected' : '') + '>rises through</option><option value="fall"' + (p.props.edge === 'fall' ? ' selected' : '') + '>falls through</option></select></div>';
        h += '<label>Trigger level, V</label><input type="number" data-f="level" step="0.1" value="' + (+p.props.level || 0) + '">';
        h += '<p>The moment of the trigger is put in the middle of the screen, so that what led up to it can be seen as well. The orange mark on the right shows the level.</p>' +
             '<p>Both channels are measured against the ground clip, and each takes 1 MΩ, as a real scope does. Channel 1 rests on the dotted line below the middle and channel 2 on the one near the bottom.</p>' +
             '<p>While a scope runs, the simulation slows down enough for the sweep to cross the screen in about a second.</p>';
      } else if (p.type === 'gen') {
        h += '<label>Wave</label><select data-f="wave"><option value="square"' + (p.props.wave !== 'sine' && p.props.wave !== 'triangle' ? ' selected' : '') + '>Square</option><option value="sine"' + (p.props.wave === 'sine' ? ' selected' : '') + '>Sine</option><option value="triangle"' + (p.props.wave === 'triangle' ? ' selected' : '') + '>Triangle</option></select>';
        var fq = +p.props.freq || 1, fu = fq >= 1e6 ? 1e6 : fq >= 1e3 ? 1e3 : 1, fopt = function (v, t) { return '<option value="' + v + '"' + (fu === v ? ' selected' : '') + '>' + t + '</option>'; };
        h += '<label>Frequency</label><div class="row"><input type="number" data-f="freq" min="0" step="any" value="' + +(fq / fu).toPrecision(6) + '"><select data-f="funit2">' + fopt(1, 'Hz') + fopt(1e3, 'kHz') + fopt(1e6, 'MHz') + '</select></div>';
        h += '<label>Low level, V</label><input type="number" data-f="lo" step="0.1" value="' + (+p.props.lo || 0) + '">';
        h += '<label>High level, V</label><input type="number" data-f="hi" step="0.1" value="' + (p.props.hi === undefined ? 5 : +p.props.hi) + '">';
        if (p.props.wave !== 'sine' && p.props.wave !== 'triangle') h += '<label>High for, per cent of the period</label><input type="number" data-f="duty" min="1" max="99" step="1" value="' + (+p.props.duty || 50) + '">';
        h += '<p>The output has 50 Ω behind it, as a real generator has, so a few milliamperes pull the level down a little.</p>';
      } else if (p.type === 'meter') {
        h += '<label>Measures</label><select data-f="mode"><option value="V"' + (p.props.mode === 'V' ? ' selected' : '') + '>Voltage</option><option value="A"' + (p.props.mode === 'A' ? ' selected' : '') + '>Current</option><option value="R"' + (p.props.mode === 'R' ? ' selected' : '') + '>Resistance</option></select>';
      } else if (p.type === 'slide') {
        h += '<label>Position</label><select data-f="pos"><option value="0"' + (!p.props.pos ? ' selected' : '') + '>Left</option><option value="1"' + (p.props.pos ? ' selected' : '') + '>Right</option></select>';
      }
      if (!running) h += '<label>Angle, degrees</label><input type="number" data-f="rot" step="15" value="' + p.rot + '">';
      if (!running) h += '<div class="btns"><button data-b="rot">Rotate</button><button data-b="flip">Flip</button><button data-b="dup">Duplicate</button><button data-b="del">Delete</button></div>';
    } else if (ids.length === 1 && (w = wire(ids[0]))) {
      h += '<h2>Wire</h2><p>This wire ' + (w.curved ? 'has rounded corners' : 'has sharp corners') + '. Press <kbd>C</kbd>, or the button beside the colours, to change that.</p><p>Press <kbd>Del</kbd> to delete it. Pick a colour in the toolbar. Double-click the wire to add a bend, drag a bend to move it.</p>';
      if (!running) h += '<div class="btns"><button data-b="del">Delete</button></div>';
    } else if (ids.length > 1) {
      h += '<h2>' + ids.length + ' items selected</h2><p>Drag to move them together. <kbd>Ctrl</kbd>+<kbd>C</kbd> copies, <kbd>Ctrl</kbd>+<kbd>V</kbd> pastes.</p>';
      if (!running) h += '<div class="btns"><button data-b="rot">Rotate</button><button data-b="flip">Flip</button><button data-b="dup">Duplicate</button><button data-b="del">Delete</button></div>';
    } else {
      h += '<h2>How to use</h2><p>Drag parts from the left onto the workplane.</p><p>Click a terminal, then click free space to bend the wire, and click another terminal to finish. Two parts are also joined when a leg of one is put on a leg of the other.</p>' +
        '<p>Click a part to select it and set its value here. Drag over free space to select several.</p>' +
        '<p><kbd>R</kbd> rotate (<kbd>Shift</kbd>+<kbd>R</kbd> by 15°) · <kbd>H</kbd> flip · <kbd>Del</kbd> delete<br><kbd>Ctrl</kbd>+<kbd>C</kbd> / <kbd>V</kbd> / <kbd>D</kbd> copy, paste, duplicate<br><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Y</kbd> undo, redo<br><kbd>F</kbd> fit · <kbd>+</kbd> <kbd>−</kbd> zoom</p><p>Scroll, or press the arrow keys, to move the view. <kbd>Ctrl</kbd> + scroll zooms. Dragging with the right button also moves the view.</p>' +
        '<p>Press <b>Start simulation</b> to switch the circuit on.</p>';
    }
    el.innerHTML = h;
  }
  var inspDirty = false;
  $('insp').addEventListener('focusin', function () { inspDirty = false; });
  $('insp').addEventListener('input', function (e) {
    var f = e.target.dataset.f, p = part(Array.from(sel)[0]); if (!f || !p) return;
    if (!inspDirty) { checkpoint(); inspDirty = true; }
    if (f === 'name') p.name = e.target.value;
    else if (f === 'ohms' || f === 'unit') { var n = $('insp').querySelector('[data-f=ohms]'), u = $('insp').querySelector('[data-f=unit]'); p.props.ohms = Math.max(0, +n.value || 0) * +u.value; }
    else if (f === 'farads' || f === 'funit') p.props.farads = Math.max(0, +$('insp').querySelector('[data-f=farads]').value || 0) * +$('insp').querySelector('[data-f=funit]').value;
    else if (f === 'potpos') p.props.pos = +e.target.value / 100;
    else if (f === 'volts') p.props.volts = Math.max(0, Math.min(30, +e.target.value || 0));
    else if (f === 'pos') p.props.pos = +e.target.value;
    else if (f === 'tdiv' || f === 'vdiv' || f === 'level') p.props[f] = +e.target.value;
    else if (f === 'lo' || f === 'hi' || f === 'duty') p.props[f] = +e.target.value;
    else if (f === 'freq' || f === 'funit2') p.props.freq = Math.max(0, +$('insp').querySelector('[data-f=freq]').value || 0) * +$('insp').querySelector('[data-f=funit2]').value;
    else if (f === 'rot') p.rot = (((Math.round(+e.target.value) || 0) % 360) + 360) % 360;
    else p.props[f] = e.target.value;
    changed();
  });
  $('insp').addEventListener('click', function (e) { var b = e.target.dataset.b; if (!b) return; if (b === 'rot') { rotateSelection(); inspKey = null; render(); } else if (b === 'flip') flipSelection(); else if (b === 'del') removeSelection(); else if (b === 'dup') { if (copySelection()) paste(20, 20); } });

  // ---------- pointer ----------
  function turnPot(p, pt) {                // the knob follows the pointer
    var q = rotPt(pt.x - p.x, pt.y - p.y, (360 - p.rot) % 360), lx = p.flip ? -q.x : q.x, ly = q.y + 1;
    if (Math.hypot(lx, ly) < 3) return; var a = Math.atan2(lx, -ly) * 180 / Math.PI; p.props.pos = +((Math.max(-135, Math.min(135, a)) + 135) / 270).toFixed(3);
  }
  function select(id, add) { if (add) { if (sel.has(id)) sel.delete(id); else sel.add(id); } else if (!sel.has(id)) { sel.clear(); sel.add(id); } }
  svg.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  svg.addEventListener('pointerdown', function (e) {
    var pt = toWorld(e), t = e.target, el; lastPt = pt;
    if (document.activeElement && document.activeElement.blur && /INPUT|SELECT/.test(document.activeElement.tagName)) document.activeElement.blur();
    try { svg.setPointerCapture(e.pointerId); } catch (x) { }
    if (e.button === 1 || e.button === 2 || spaceDown) { mode = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, back: mode && (mode.type === 'wire' || mode.type === 'place') ? mode : null }; render(); return; }
    if (mode && mode.type === 'place') return;                       // put down on pointerup
    if (mode && mode.type === 'wire') {
      if ((el = t.closest('[data-term]'))) {
        var to = { part: el.dataset.part, term: el.dataset.term };
        if (!(to.part === mode.from.part && to.term === mode.from.term)) { checkpoint(); var w = addWire(mode.from, to, wireColour, mode.bends, wireCurved); sel.clear(); sel.add(w.id); }
        mode = null; changed();
      } else { mode.bends.push({ x: snap(pt.x), y: snap(pt.y) }); render(); }
      return;
    }
    if ((el = t.closest('[data-act]'))) {
      var pe = el.closest('[data-part]'), p0 = pe && part(pe.dataset.part);
      var act = el.dataset.act.split(':');
      if (p0 && act[0] === 'mode') { checkpoint(); p0.props.mode = act[1]; sel.clear(); sel.add(p0.id); inspKey = null; changed(); return; }
      if (p0 && act[0] === 'sw' && running) { var on = (p0.props.on || []).slice(); on[+act[1]] = on[+act[1]] ? 0 : 1; p0.props.on = on; changed(); return; }   // DIP switches move only while running
      if (p0 && (act[0] === 'time' || act[0] === 'volts')) { checkpoint(); scopeKnob(p0, act[0], +act[1]); sel.clear(); sel.add(p0.id); inspKey = null; changed(); return; }
      if (p0 && act[0] === 'hold') { checkpoint(); p0.props.hold = +p0.props.hold ? 0 : 1; sel.clear(); sel.add(p0.id); inspKey = null; changed(); return; }
      if (p0 && act[0] === 'wave') { checkpoint(); p0.props.wave = act[1]; sel.clear(); sel.add(p0.id); inspKey = null; changed(); return; }
      if (p0 && act[0] === 'freq') { checkpoint(); genKnob(p0, +act[1]); sel.clear(); sel.add(p0.id); inspKey = null; changed(); return; }
      if (!p0 || act[0] !== 'sw') return;
    }
    if (!running && (el = t.closest('[data-term]'))) { mode = { type: 'wire', from: { part: el.dataset.part, term: el.dataset.term }, bends: [], cur: termPos({ part: el.dataset.part, term: el.dataset.term }) }; sel.clear(); render(); return; }
    if (!running && (el = t.closest('[data-bend]'))) { var bb = el.dataset.bend.split(':'); mode = { type: 'bend', wire: bb[0], i: +bb[1], moved: false }; return; }
    if ((el = t.closest('[data-wire]'))) { select(el.dataset.wire, e.shiftKey); render(); return; }
    if ((el = t.closest('[data-part]')) && el.dataset.part) {
      var p = part(el.dataset.part);
      if (running) {
        if (p.type === 'slide') p.props.pos = p.props.pos ? 0 : 1;
        if (p.type === 'button') { rt.pressed[p.id] = true; mode = { type: 'press', id: p.id }; }
        if (p.type === 'pot') { mode = { type: 'turn', id: p.id }; turnPot(p, pt); }
        sel.clear(); sel.add(p.id); inspKey = null; changed(); return;
      }
      select(p.id, e.shiftKey);
      var orig = {}, bends = {};
      doc.parts.forEach(function (q) { if (sel.has(q.id)) orig[q.id] = { x: q.x, y: q.y }; });
      doc.wires.forEach(function (w) { if (sel.has(w.id) || (sel.has(w.from.part) && sel.has(w.to.part))) bends[w.id] = w.bends.map(function (b) { return { x: b.x, y: b.y }; }); });
      mode = { type: 'move', start: pt, orig: orig, bends: bends, moved: false }; render(); return;
    }
    if (!e.shiftKey) sel.clear();
    mode = running ? { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y } : { type: 'band', a: pt, b: pt, keep: new Set(sel) };
    render();
  });
  window.addEventListener('pointermove', function (e) {
    if (!mode) return; var pt = toWorld(e); lastPt = pt;
    if (mode.type === 'pan') { view.x = mode.vx + e.clientX - mode.sx; view.y = mode.vy + e.clientY - mode.sy; render(); }
    else if (mode.type === 'place') { mode.shown = overCanvas(e); mode.x = snap(pt.x); mode.y = snap(pt.y); if (Math.abs(e.clientX - mode.cx) + Math.abs(e.clientY - mode.cy) > 6) mode.dragged = true; render(); }
    else if (mode.type === 'wire') { mode.cur = { x: snap(pt.x), y: snap(pt.y) }; render(); }
    else if (mode.type === 'turn') { var tp = part(mode.id); if (tp) { turnPot(tp, pt); inspKey = null; changed(); } }
    else if (mode.type === 'move') {
      var dx = snap(pt.x - mode.start.x), dy = snap(pt.y - mode.start.y);
      if (!mode.moved && (dx || dy)) { checkpoint(); mode.moved = true; }
      if (!mode.moved) return;
      Object.keys(mode.orig).forEach(function (id) { var p = part(id); p.x = mode.orig[id].x + dx; p.y = mode.orig[id].y + dy; });
      Object.keys(mode.bends).forEach(function (id) { var w = wire(id); w.bends = mode.bends[id].map(function (b) { return { x: b.x + dx, y: b.y + dy }; }); });
      render();
    }
    else if (mode.type === 'bend') { var w = wire(mode.wire); if (!w) return; if (!mode.moved) { checkpoint(); mode.moved = true; } w.bends[mode.i] = { x: snap(pt.x), y: snap(pt.y) }; render(); }
    else if (mode.type === 'band') {
      mode.b = pt; var x0 = Math.min(mode.a.x, pt.x), x1 = Math.max(mode.a.x, pt.x), y0 = Math.min(mode.a.y, pt.y), y1 = Math.max(mode.a.y, pt.y);
      sel = new Set(mode.keep);
      doc.parts.forEach(function (p) { var b = partBox(p); if (Parts[p.type].board ? (b[0] >= x0 && b[2] <= x1 && b[1] >= y0 && b[3] <= y1) : (b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0)) sel.add(p.id); });
      doc.wires.forEach(function (w) { var ps = wirePts(w); if (ps.length && ps.every(function (q) { return q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1; })) sel.add(w.id); });
      render();
    }
  });
  window.addEventListener('pointerup', function (e) {
    if (!mode) return;
    if (mode.type === 'pan') { mode = mode.back || null; render(); }
    else if (mode.type === 'place') {
      if (overCanvas(e) && (mode.dragged || !mode.fresh)) {
        var pt = toWorld(e); checkpoint(); var p = addPart(mode.ptype, pt.x, pt.y, mode.props, mode.rot || 0, !!Parts[mode.ptype].flipped); sel.clear(); sel.add(p.id);
        mode = e.shiftKey ? { type: 'place', key: mode.key, ptype: p.type, props: mode.props, x: p.x, y: p.y, rot: p.rot, shown: true, fresh: false } : null; changed();
      } else if (mode.fresh && !mode.dragged) { mode.fresh = false; render(); }          // a click on the palette: wait for a click on the workplane
      else { mode = null; render(); }
    }
    else if (mode.type === 'press') { delete rt.pressed[mode.id]; mode = null; if (running) simulate(1e-6); render(); }
    else if (mode.type === 'move' || mode.type === 'bend') { var m = mode.moved; mode = null; if (m) changed(); else render(); }
    else if (mode.type === 'band' || mode.type === 'turn') { mode = null; render(); }
  });
  svg.addEventListener('dblclick', function (e) {
    var el = e.target.closest('[data-wire]'); if (!el || running) return;
    var w = wire(el.dataset.wire), pts = wirePts(w), pt = toWorld(e), best = 0, bd = Infinity;
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1], l2 = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y), t = l2 ? Math.max(0, Math.min(1, ((pt.x - a.x) * (b.x - a.x) + (pt.y - a.y) * (b.y - a.y)) / l2)) : 0;
      var d = Math.hypot(pt.x - a.x - t * (b.x - a.x), pt.y - a.y - t * (b.y - a.y)); if (d < bd) { bd = d; best = i; }
    }
    checkpoint(); w.bends.splice(best, 0, { x: snap(pt.x), y: snap(pt.y) }); sel.clear(); sel.add(w.id); changed();
  });
  function zoomAt(cx, cy, f) { var k = Math.max(0.25, Math.min(6, view.k * f)); view.x = cx - (cx - view.x) * k / view.k; view.y = cy - (cy - view.y) * k / view.k; view.k = k; render(); }
  svg.addEventListener('wheel', function (e) {          // scrolling moves the view; Ctrl + wheel, or a pinch on a touchpad, zooms
    e.preventDefault(); var r = svg.getBoundingClientRect(), u = e.deltaMode ? 30 : 1;
    if (e.ctrlKey || e.metaKey) { zoomAt(e.clientX - r.left, e.clientY - r.top, Math.pow(1.0015, -e.deltaY * u * (e.deltaMode ? 1 : 3))); return; }
    var dx = e.deltaX * u, dy = e.deltaY * u; if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    view.x -= dx; view.y -= dy; render();
  }, { passive: false });
  function fit() {
    var r = svg.getBoundingClientRect(), x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    var grow = function (x, y) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    doc.parts.forEach(function (p) { var b = partBox(p); grow(b[0], b[1]); grow(b[2], b[3]); });
    doc.wires.forEach(function (w) { w.bends.forEach(function (b) { grow(b.x, b.y); }); });
    if (x0 === Infinity) { view = { x: r.width / 2, y: r.height / 2, k: 1.5 }; render(); return; }
    var k = Math.max(0.25, Math.min(2.2, (r.width - 80) / Math.max(1, x1 - x0), (r.height - 80) / Math.max(1, y1 - y0)));
    view = { k: k, x: r.width / 2 - k * (x0 + x1) / 2, y: r.height / 2 - k * (y0 + y1) / 2 }; render();
  }

  // ---------- palette, toolbar, keyboard ----------
  Parts.order.forEach(function (key) {
    var t = key.split(':')[0], kind = key.split(':')[1], d = Parts[t], props = kind ? Object.assign({}, d.defaults, { kind: kind }) : d.defaults;
    var b = d.boxOf ? d.boxOf({ props: props }) : d.box, el = document.createElement('div'); el.className = 'pitem'; el.dataset.type = key;
    var w = b[2] - b[0] + 12, h = b[3] - b[1] + 12, sc = Math.min(1, 64 / w, 46 / h), pic = d.draw({ props: props }, null, false, false);
    if (d.flipped) pic = '<g transform="scale(-1,1)">' + pic.replace(/<text x="(-?[\d.]+)"([^>]*)>/g, function (m, x, rest) { return '<text transform="scale(-1,1)" x="' + -x + '"' + rest + '>'; }) + '</g>';
    el.innerHTML = '<svg width="' + (w * sc) + '" height="' + (h * sc) + '" viewBox="' + (b[0] - 6) + ' ' + (b[1] - 6) + ' ' + w + ' ' + h + '">' + pic + '</svg><span>' + (kind ? '74HC' + kind.slice(2) + '<br>' + Sim.CHIPS[kind].name : d.name) + '</span>';
    el.addEventListener('pointerdown', function (e) { if (running) return; e.preventDefault(); sel.clear(); mode = { type: 'place', key: key, ptype: t, props: props, x: 0, y: 0, rot: 0, shown: false, fresh: true, dragged: false, cx: e.clientX, cy: e.clientY }; render(); });
    $('pal').appendChild(el);
  });
  COLOURS.forEach(function (c) {
    var b = document.createElement('button'); b.className = 'sw'; b.style.background = c; b.dataset.c = c; b.title = 'Wire colour';
    b.onclick = function () { wireColour = c; var ws = doc.wires.filter(function (w) { return sel.has(w.id); }); if (ws.length && !running) { checkpoint(); ws.forEach(function (w) { w.colour = c; }); changed(); } else render(); };
    $('swatches').appendChild(b);
  });
  function toggleCurved() {                // for the selected wires, and for the wires drawn from now on
    var ws = doc.wires.filter(function (w) { return sel.has(w.id); });
    if (ws.length && !running) { var to = !ws.every(function (w) { return w.curved; }); checkpoint(); ws.forEach(function (w) { if (to) w.curved = true; else delete w.curved; }); wireCurved = to; inspKey = null; changed(); }
    else { wireCurved = !wireCurved; render(); }
  }
  $('curve').onclick = toggleCurved; $('mute').onclick = function () { muted = !muted; render(); };
  function setRunning(on) { running = on; rt.pressed = {}; mode = null; result = null; linkCache = null; st = Sim.newState(); idle = 0; keepUp = 1; inspKey = null; if (on) settle(); render(); }
  // Start and Stop answer the press of the button, not its release, so that a busy page has only
  // one event to notice; a click with no press before it is the keyboard (Space or Enter).
  $('run').onpointerdown = function (e) { if (e.button) return; e.preventDefault(); setRunning(!running); };
  $('run').onclick = function (e) { if (e.detail === 0) setRunning(!running); };
  $('undo').onclick = doUndo; $('redo').onclick = doRedo; $('rot').onclick = function () { rotateSelection(); }; $('flip').onclick = flipSelection; $('del').onclick = removeSelection; $('fit').onclick = fit;
  $('zin').onclick = function () { var r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1.25); };
  $('zout').onclick = function () { var r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 0.8); };
  $('new').onclick = function () { if (running) setRunning(false); checkpoint(); doc = { parts: [], wires: [], next: 1 }; sel.clear(); changed(); fit(); };
  $('save').onclick = function () { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' })); a.download = 'circuit.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); };
  $('open').onclick = function () { $('file').click(); };
  $('file').onchange = function () { var f = this.files[0]; if (!f) return; var rd = new FileReader(); rd.onload = function () { try { load(JSON.parse(rd.result)); } catch (x) { $('st').textContent = 'That file is not a circuit saved by this program.'; } }; rd.readAsText(f); this.value = ''; };
  function load(d) {
    if (!d || !Array.isArray(d.parts) || !Array.isArray(d.wires)) throw new Error('not a circuit');
    d.parts = d.parts.filter(function (p) { return Parts[p.type] && Parts[p.type].terms; }); var ok = {}; d.parts.forEach(function (p) { ok[p.id] = Parts[p.type].terms; p.props = p.props || {}; p.rot = p.rot || 0; });
    d.wires = d.wires.filter(function (w) { return w.from && w.to && ok[w.from.part] && ok[w.to.part] && ok[w.from.part][w.from.term] && ok[w.to.part][w.to.term]; }); d.wires.forEach(function (w) { w.bends = w.bends || []; });
    if (running) setRunning(false); checkpoint(); doc = { parts: d.parts, wires: d.wires, next: d.next || 1e6 }; sel.clear(); changed(); fit();
  }
  window.addEventListener('keydown', function (e) {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    var c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.key === ' ') { spaceDown = true; e.preventDefault(); render(); return; }
    if (e.key === 'Escape') { if (mode) { mode = null; } else sel.clear(); render(); return; }
    if (k === 'f' && !c) { fit(); return; }
    if (e.key.indexOf('Arrow') === 0 && !c) { e.preventDefault(); var stp = e.shiftKey ? 200 : 50; view.x += e.key === 'ArrowLeft' ? stp : e.key === 'ArrowRight' ? -stp : 0; view.y += e.key === 'ArrowUp' ? stp : e.key === 'ArrowDown' ? -stp : 0; render(); return; }
    if ((e.key === '+' || e.key === '=') && !c) { $('zin').onclick(); return; } if (e.key === '-' && !c) { $('zout').onclick(); return; }
    if (running) return;
    if (k === 'r' && !c) { if (mode && mode.type === 'place') { mode.rot = ((mode.rot || 0) + 90) % 360; render(); } else if (e.shiftKey) rotateSelection(15); else rotateSelection(); return; }
    if (k === 'h' && !c) { flipSelection(); return; }
    if (k === 'c' && !c) { toggleCurved(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelection(); return; }
    if (!c) return;
    if (k === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); }
    else if (k === 'y') { e.preventDefault(); doRedo(); }
    else if (k === 'c') { copySelection(); }
    else if (k === 'x') { if (copySelection()) removeSelection(); }
    else if (k === 'v') { e.preventDefault(); paste(20, 20); }
    else if (k === 'd') { e.preventDefault(); if (copySelection()) paste(20, 20); }
    else if (k === 'a') { e.preventDefault(); doc.parts.forEach(function (p) { sel.add(p.id); }); doc.wires.forEach(function (w) { sel.add(w.id); }); render(); }
  });
  window.addEventListener('keyup', function (e) { if (e.key === ' ') { spaceDown = false; render(); } });
  window.addEventListener('resize', render);

  // ---------- examples ----------
  function X(p, t) { return { part: p.id, term: t }; }
  var EXAMPLES = {
    'LED with a resistor': function () {
      var s = addPart('supply', 0, 0), sw = addPart('slide', 150, -20, null, 270), r = addPart('resistor', 280, -30, null, 90), d = addPart('led', 330, 20, null, 90, true);
      addPart('label', 123, -37, { text: 'on' }); addPart('label', 123, 3, { text: 'off' });
      addWire(X(s, 'plus'), X(sw, 't2'), COLOURS[0], [{ x: 20, y: 70 }, { x: 90, y: 70 }, { x: 90, y: -80 }, { x: 210, y: -80 }, { x: 210, y: -40 }]);
      addWire(X(sw, 'com'), X(r, 'a'), COLOURS[4], [{ x: 230, y: -20 }, { x: 230, y: -100 }, { x: 280, y: -100 }]);
      addWire(X(d, 'cathode'), X(s, 'minus'), COLOURS[1], [{ x: 290, y: 100 }, { x: -20, y: 100 }]);
    },
    'Battery, push button and bulb': function () {
      var c = addPart('coin', 0, 0), b = addPart('button', 130, -90), l = addPart('bulb', 260, 20);
      addWire({ part: c.id, term: 'plus' }, { part: b.id, term: 'a' }, COLOURS[0], [{ x: 60, y: 0 }, { x: 60, y: -40 }, { x: 110, y: -40 }]);
      addWire({ part: b.id, term: 'b' }, { part: l.id, term: 'b' }, COLOURS[0], [{ x: 150, y: -40 }, { x: 310, y: -40 }, { x: 310, y: 70 }, { x: 270, y: 70 }]);
      addWire({ part: l.id, term: 'a' }, { part: c.id, term: 'minus' }, COLOURS[1], [{ x: 250, y: 100 }, { x: -60, y: 100 }, { x: -60, y: 0 }]);
    },
    'An LED with no resistor': function () {
      var b = addPart('batt9', 0, 0), d = addPart('led', 100, -130);
      addWire({ part: b.id, term: 'plus' }, { part: d.id, term: 'anode' }, COLOURS[0], [{ x: 10, y: -50 }, { x: 110, y: -50 }]);
      addWire({ part: b.id, term: 'minus' }, { part: d.id, term: 'cathode' }, COLOURS[1], [{ x: -10, y: -70 }, { x: 90, y: -70 }]);
    },
    'Measuring voltage and current': function () {
      var b = addPart('batt9', 0, 0), a = addPart('meter', 140, -160, { mode: 'A' }), r = addPart('resistor', 300, -50, { ohms: 330 }), d = addPart('led', 420, -10, { colour: 'green' }), v = addPart('meter', 560, -40, { mode: 'V' });
      addWire({ part: b.id, term: 'plus' }, { part: a.id, term: 'pos' }, COLOURS[0], [{ x: 10, y: -70 }, { x: 160, y: -70 }]);
      addWire({ part: a.id, term: 'com' }, { part: r.id, term: 'a' }, COLOURS[4], [{ x: 120, y: -50 }]);
      addWire({ part: r.id, term: 'b' }, { part: d.id, term: 'anode' }, COLOURS[4], [{ x: 450, y: -50 }, { x: 450, y: 50 }, { x: 430, y: 50 }]);
      addWire({ part: d.id, term: 'cathode' }, { part: b.id, term: 'minus' }, COLOURS[1], [{ x: 410, y: 110 }, { x: -60, y: 110 }, { x: -60, y: -60 }, { x: -10, y: -60 }]);
      addWire({ part: v.id, term: 'pos' }, { part: d.id, term: 'anode' }, COLOURS[5], [{ x: 580, y: 70 }, { x: 430, y: 70 }]);
      addWire({ part: v.id, term: 'com' }, { part: d.id, term: 'cathode' }, COLOURS[3], [{ x: 540, y: 90 }, { x: 410, y: 90 }]);
    },
    'Charging a capacitor': function () {
      var s = addPart('supply', 0, 0), sw = addPart('slide', 160, -110), r = addPart('resistor', 60, -80, { ohms: 1000 }), c = addPart('capacitor', 160, 0, { farads: 0.0022 }),
          r2 = addPart('resistor', 280, -80, { ohms: 220 }), d = addPart('led', 380, -40), v = addPart('meter', 280, 60, { mode: 'V' });
      addPart('label', 160, -150, { text: 'left: charge    right: light the LED' });
      addWire({ part: s.id, term: 'plus' }, { part: r.id, term: 'a' }, COLOURS[0], [{ x: 20, y: 60 }, { x: -70, y: 60 }, { x: -70, y: -80 }]);
      addWire({ part: r.id, term: 'b' }, { part: sw.id, term: 't1' }, COLOURS[0], [{ x: 120, y: -80 }, { x: 120, y: -60 }, { x: 140, y: -60 }]);
      addWire({ part: sw.id, term: 'com' }, { part: c.id, term: 'plus' }, COLOURS[4], [{ x: 160, y: -50 }, { x: 200, y: -50 }, { x: 200, y: 60 }, { x: 170, y: 60 }]);
      addWire({ part: sw.id, term: 't2' }, { part: r2.id, term: 'a' }, COLOURS[5], [{ x: 180, y: -70 }, { x: 220, y: -70 }, { x: 220, y: -80 }]);
      addWire({ part: r2.id, term: 'b' }, { part: d.id, term: 'anode' }, COLOURS[5], [{ x: 420, y: -80 }, { x: 420, y: 30 }, { x: 390, y: 30 }]);
      addWire({ part: c.id, term: 'minus' }, { part: s.id, term: 'minus' }, COLOURS[1], [{ x: 150, y: 170 }, { x: -20, y: 170 }]);
      addWire({ part: d.id, term: 'cathode' }, { part: c.id, term: 'minus' }, COLOURS[1], [{ x: 370, y: 180 }, { x: 150, y: 180 }]);
      addWire({ part: v.id, term: 'pos' }, { part: c.id, term: 'plus' }, COLOURS[4], [{ x: 300, y: 150 }, { x: 200, y: 150 }, { x: 200, y: 60 }, { x: 170, y: 60 }]);
      addWire({ part: v.id, term: 'com' }, { part: c.id, term: 'minus' }, COLOURS[3], [{ x: 260, y: 160 }, { x: 150, y: 160 }]);
    },
    'An nMOS transistor as a switch': function () {
      var s = addPart('supply', 0, 0), r = addPart('resistor', 280, -100, null, 90), d = addPart('led', 330, -50, null, 90, true), m = addPart('nmos', 330, 40, null, 90, true), sw = addPart('slide', 190, 40, null, 270);
      addPart('label', 163, 23, { text: '1' }); addPart('label', 163, 63, { text: '0' }); addPart('label', 256, 30, { text: 'gate' });
      addWire(X(s, 'plus'), X(r, 'a'), COLOURS[0], [{ x: 20, y: 80 }, { x: -90, y: 80 }, { x: -90, y: -170 }, { x: 280, y: -170 }]);
      addWire(X(d, 'cathode'), X(m, 'drain'), COLOURS[5]);
      addWire(X(sw, 'com'), X(m, 'gate'), COLOURS[3]);
      addWire(X(sw, 't2'), X(s, 'plus'), COLOURS[0], [{ x: 245, y: 20 }, { x: 245, y: -150 }, { x: -72, y: -150 }, { x: -72, y: 64 }, { x: 12, y: 64 }]);
      addWire(X(sw, 't1'), X(s, 'minus'), COLOURS[1], [{ x: 245, y: 60 }, { x: 245, y: 105 }, { x: -12, y: 105 }]);
      addWire(X(m, 'source'), X(s, 'minus'), COLOURS[1], [{ x: 290, y: 122 }, { x: -28, y: 122 }]);
    },
    'A pMOS transistor as a switch': function () {
      var s = addPart('supply', 0, 0), m = addPart('pmos', 330, -60, null, 90), r = addPart('resistor', 290, 0, null, 90), d = addPart('led', 340, 50, null, 90, true), sw = addPart('slide', 190, -60, null, 270);
      addPart('label', 163, -77, { text: '1' }); addPart('label', 163, -37, { text: '0' }); addPart('label', 256, -70, { text: 'gate' });
      addWire(X(s, 'plus'), X(m, 'source'), COLOURS[0], [{ x: 20, y: 80 }, { x: -90, y: 80 }, { x: -90, y: -140 }, { x: 290, y: -140 }]);
      addWire(X(sw, 'com'), X(m, 'gate'), COLOURS[3]);
      addWire(X(sw, 't2'), X(s, 'plus'), COLOURS[0], [{ x: 245, y: -80 }, { x: 245, y: -120 }, { x: -72, y: -120 }, { x: -72, y: 64 }, { x: 12, y: 64 }]);
      addWire(X(sw, 't1'), X(s, 'minus'), COLOURS[1], [{ x: 245, y: -40 }, { x: 245, y: 105 }, { x: -12, y: 105 }]);
      addWire(X(d, 'cathode'), X(s, 'minus'), COLOURS[1], [{ x: 300, y: 122 }, { x: -28, y: 122 }]);
    },
    'A CMOS inverter': function () {
      var s = addPart('supply', 0, 0), sw = addPart('slide', 230, 10, null, 270), mp = addPart('pmos', 430, -60, null, 90), mn = addPart('nmos', 430, 80, null, 90, true),
          r = addPart('resistor', 520, 50, { ohms: 330 }, 90), d = addPart('led', 570, 100, { colour: 'green' }, 90, true), v = addPart('meter', 680, -60, { mode: 'V' });
      addPart('label', 203, -7, { text: '1' }); addPart('label', 203, 33, { text: '0' }); addPart('label', 300, -2, { text: 'input' }); addPart('label', 465, -2, { text: 'output' });
      addWire(X(s, 'plus'), X(mp, 'source'), COLOURS[0], [{ x: 20, y: 80 }, { x: -90, y: 80 }, { x: -90, y: -150 }, { x: 390, y: -150 }]);
      addWire(X(sw, 't2'), X(s, 'plus'), COLOURS[0], [{ x: 285, y: -10 }, { x: 285, y: -130 }, { x: -72, y: -130 }, { x: -72, y: 64 }, { x: 12, y: 64 }]);
      addWire(X(sw, 't1'), X(s, 'minus'), COLOURS[1], [{ x: 285, y: 30 }, { x: 285, y: 120 }, { x: -12, y: 120 }]);
      addWire(X(mn, 'source'), X(s, 'minus'), COLOURS[1], [{ x: 390, y: 137 }, { x: -24, y: 137 }]);
      addWire(X(sw, 'com'), X(mp, 'gate'), COLOURS[3], [{ x: 330, y: 10 }, { x: 345, y: -60 }]);
      addWire(X(sw, 'com'), X(mn, 'gate'), COLOURS[3], [{ x: 330, y: 10 }, { x: 345, y: 80 }]);
      addWire(X(mp, 'drain'), X(mn, 'drain'), COLOURS[4], [{ x: 372, y: -25 }, { x: 372, y: 45 }]);
      addWire(X(mp, 'drain'), X(r, 'a'), COLOURS[4], [{ x: 405, y: 10 }]);
      addWire(X(d, 'cathode'), X(s, 'minus'), COLOURS[1], [{ x: 530, y: 154 }, { x: -36, y: 154 }]);
      addWire(X(v, 'pos'), X(r, 'a'), COLOURS[5], [{ x: 700, y: 40 }, { x: 560, y: 40 }]);
      addWire(X(v, 'com'), X(s, 'minus'), COLOURS[1], [{ x: 660, y: 171 }, { x: -48, y: 171 }]);
    },
    'Printing on the display with switches': function () {
      var names = ['rs', 'e', 'd7', 'd6', 'd5', 'd4', 'd3', 'd2', 'd1', 'd0'], lcd = addPart('lcd', 0, 60), s = addPart('supply', -420, -230), sw = [], i, T = function (p, t) { return { part: p.id, term: t }; };
      var pinX = function (n) { return -150 + 20 * Sim.LCD_PINS.indexOf(n); };
      names.forEach(function (n, i) { var x = -280 + 60 * i; sw.push(addPart('slide', x, -220)); addPart('label', x, -250, { text: n === 'rs' ? 'RS' : n === 'e' ? 'E' : n.toUpperCase() }); });
      addPart('label', -420, -280, { text: 'switch to the right = 1' });
      addPart('label', 0, 150, { text: 'Set RS and D7…D0, then move E to 1 and back to 0.   Instructions (RS=0): 0x38, 0x0C, 0x01.   Then RS=1: 0x48 (H), 0x69 (i).' });
      addWire(T(s, 'minus'), T(sw[0], 't1'), COLOURS[1], [{ x: -440, y: -180 }, { x: -300, y: -180 }]);
      addWire(T(s, 'plus'), T(sw[0], 't2'), COLOURS[0], [{ x: -400, y: -170 }, { x: -260, y: -170 }]);
      for (i = 0; i < 9; i++) {
        addWire(T(sw[i], 't1'), T(sw[i + 1], 't1'), COLOURS[1], [{ x: -300 + 60 * i, y: -180 }, { x: -240 + 60 * i, y: -180 }]);
        addWire(T(sw[i], 't2'), T(sw[i + 1], 't2'), COLOURS[0], [{ x: -260 + 60 * i, y: -170 }, { x: -200 + 60 * i, y: -170 }]);
      }
      names.forEach(function (n, i) { var x = -280 + 60 * i, y = -150 + 10 * i; addWire(T(sw[i], 'com'), T(lcd, n), n === 'rs' ? COLOURS[5] : n === 'e' ? COLOURS[6] : i % 2 ? COLOURS[3] : COLOURS[2], [{ x: x, y: y }, { x: pinX(n), y: y }]); });
      addWire(T(s, 'minus'), T(lcd, 'vss'), COLOURS[1], [{ x: -440, y: -40 }, { x: -150, y: -40 }]);
      addWire(T(lcd, 'v0'), T(lcd, 'vss'), COLOURS[1], [{ x: -110, y: -30 }, { x: -150, y: -30 }]);
      addWire(T(lcd, 'rw'), T(lcd, 'v0'), COLOURS[1], [{ x: -70, y: -30 }, { x: -110, y: -30 }]);
      addWire(T(s, 'plus'), T(lcd, 'vdd'), COLOURS[0], [{ x: -400, y: -50 }, { x: -130, y: -50 }]);
      addWire(T(sw[9], 't2'), T(lcd, 'a'), COLOURS[0], [{ x: 280, y: -170 }, { x: 320, y: -170 }, { x: 320, y: -30 }, { x: 130, y: -30 }]);
      addWire(T(sw[9], 't1'), T(lcd, 'k'), COLOURS[1], [{ x: 240, y: -180 }, { x: 340, y: -180 }, { x: 340, y: -20 }, { x: 150, y: -20 }]);
    },
    'A NAND gate chip on a breadboard': function () {
      var bb = addPart('breadboard', 0, 0), s = addPart('supply', -300, -60), H = function (n) { return { part: bb.id, term: n }; }, T = function (p, t) { return { part: p.id, term: t }; };
      addPart('chip', -10, -10, { kind: '7400' });                                   // pins 1-7 in row f, columns 12-18; pins 14-8 in row e
      addPart('slide', -130, -70); addPart('slide', -80, -70);                        // legs in row c: columns 1, 3, 5 and 6, 8, 10
      addPart('resistor', 20, 30); addPart('led', 50, 0);                             // from column 14 (pin 3) to column 22; LED from 22 (anode) to 20
      addPart('label', -130, -135, { text: 'A' }); addPart('label', -80, -135, { text: 'B' }); addPart('label', 60, 125, { text: 'the LED shows NOT (A AND B)' });
      addWire(T(s, 'plus'), H('tp1'), COLOURS[0], [{ x: -280, y: 0 }, { x: -200, y: 0 }, { x: -200, y: -100 }]);
      addWire(T(s, 'minus'), H('tm1'), COLOURS[1], [{ x: -320, y: 10 }, { x: -190, y: 10 }, { x: -190, y: -90 }]);
      addWire(H('tp28'), H('bp28'), COLOURS[0]); addWire(H('tm29'), H('bm29'), COLOURS[1]);
      addWire(H('tp11'), H('a12'), COLOURS[0]); addWire(H('j18'), H('bm17'), COLOURS[1]);            // the chip's supply and ground
      addWire(H('e1'), H('bm1'), COLOURS[1]); addWire(H('e5'), H('bp5'), COLOURS[0]);                 // switch A: 0 and 1
      addWire(H('e6'), H('bm7'), COLOURS[1]); addWire(H('e10'), H('bp10'), COLOURS[0]);               // switch B
      addWire(H('e3'), H('g12'), COLOURS[3], [{ x: -130, y: 0 }, { x: -65, y: 0 }, { x: -65, y: 20 }]);
      addWire(H('e8'), H('h13'), COLOURS[2], [{ x: -80, y: -10 }, { x: -55, y: -10 }, { x: -55, y: 30 }]);
      addWire(H('j20'), H('bm20'), COLOURS[1]);
    },
    'A seven-segment display with a DIP switch': function () {
      var s = addPart('supply', -260, -140), d = addPart('dip8', 0, 0), sg = addPart('seg7', 100, 200), T = function (p, t) { return { part: p.id, term: t }; }, rs = [], i;
      var names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'], level = { b: 40, a: 50, f: 60, g: 70, dp: 250, c: 260, d: 270, e: 280 }, col = [0, 5, 4, 2, 3, 6, 5, 7];
      addPart('label', -200, 5, { text: 'switches 1 to 8:  a b c d e f g dp' }); addPart('label', 210, 200, { text: 'up = on' });
      for (i = 0; i < 8; i++) rs.push(addPart('resistor', -110 + 30 * i, -120, { ohms: 220 }, 90));
      addWire(T(s, 'plus'), T(rs[0], 'a'), COLOURS[0], [{ x: -240, y: -80 }, { x: -180, y: -80 }, { x: -180, y: -170 }, { x: -110, y: -170 }]);
      for (i = 0; i < 7; i++) addWire(T(rs[i], 'a'), T(rs[i + 1], 'a'), COLOURS[0], [{ x: -110 + 30 * i, y: -170 }, { x: -80 + 30 * i, y: -170 }]);
      for (i = 0; i < 8; i++) {
        var px = -40 + 10 * i, tp = sg.x + Parts.seg7.terms[names[i]].x, L = level[names[i]];
        addWire(T(rs[i], 'b'), T(d, 'a' + (i + 1)), COLOURS[4], [{ x: -110 + 30 * i, y: -60 }, { x: px, y: -30 }]);
        addWire(T(d, 'b' + (i + 1)), T(sg, names[i]), COLOURS[col[i]], [{ x: px, y: L }, { x: tp, y: L }]);
      }
      addWire(T(sg, 'com2'), T(s, 'minus'), COLOURS[1], [{ x: 100, y: 300 }, { x: -280, y: 300 }]);
    },
    'A potentiometer and a buzzer': function () {
      var s = addPart('supply', 0, 0), pot = addPart('pot', 160, -60, { ohms: 1000, pos: 0.2 }), r = addPart('resistor', 280, -20), d = addPart('led', 380, 0), b = addPart('button', 160, 100), z = addPart('buzzer', 300, 110), T = function (p, t) { return { part: p.id, term: t }; };
      addPart('label', 160, -100, { text: 'drag the knob to dim the LED' }); addPart('label', 160, 60, { text: 'hold to buzz' });
      addWire(T(s, 'plus'), T(pot, 't1'), COLOURS[0], [{ x: 20, y: 60 }, { x: 80, y: 60 }, { x: 80, y: 0 }, { x: 140, y: 0 }]);
      addWire(T(pot, 'wiper'), T(r, 'a'), COLOURS[4], [{ x: 160, y: 10 }, { x: 220, y: 10 }, { x: 220, y: -20 }]);
      addWire(T(r, 'b'), T(d, 'anode'), COLOURS[4], [{ x: 420, y: -20 }, { x: 420, y: 70 }, { x: 390, y: 70 }]);
      addWire(T(d, 'cathode'), T(s, 'minus'), COLOURS[1], [{ x: 370, y: 200 }, { x: -20, y: 200 }]);
      addWire(T(s, 'plus'), T(b, 'a'), COLOURS[0], [{ x: 20, y: 70 }, { x: 90, y: 70 }, { x: 90, y: 150 }, { x: 140, y: 150 }]);
      addWire(T(b, 'b'), T(z, 'plus'), COLOURS[5], [{ x: 180, y: 160 }, { x: 310, y: 160 }]);
      addWire(T(z, 'minus'), T(s, 'minus'), COLOURS[1], [{ x: 290, y: 190 }, { x: -20, y: 190 }]);
    },
    'The delay of a logic gate': function () {
      var s = addPart('supply', 0, 0), sw = addPart('slide', 170, -40), u = addPart('chip', 380, -40, { kind: '7404' }),
          sc = addPart('scope', 230, 330, { tdiv: 1e-8, vdiv: 2, level: 2.5, src: '1', edge: 'rise' });
      addPart('label', 170, -90, { text: 'flip the switch' }); addPart('label', 470, -70, { text: 'output' });
      addPart('label', 230, -170, { text: 'The inverter answers 9 ns later: one division of the screen.' });
      addWire(X(s, 'plus'), X(u, 'p14'), COLOURS[0], [{ x: 50, y: 40 }, { x: 50, y: -140 }, { x: 350, y: -140 }]);
      addWire(X(s, 'minus'), X(u, 'p7'), COLOURS[1], [{ x: -20, y: 140 }, { x: 460, y: 140 }, { x: 460, y: -20 }]);
      addWire(X(s, 'plus'), X(sw, 't2'), COLOURS[0], [{ x: 90, y: 40 }, { x: 90, y: -80 }, { x: 190, y: -80 }]);
      addWire(X(s, 'minus'), X(sw, 't1'), COLOURS[1], [{ x: -20, y: 90 }, { x: 120, y: 90 }, { x: 120, y: -10 }]);
      addWire(X(sw, 'com'), X(u, 'p1'), COLOURS[3], [{ x: 170, y: 20 }, { x: 350, y: 20 }]);
      addWire(X(u, 'p1'), X(sc, 'ch1'), COLOURS[4], [{ x: 350, y: 60 }, { x: 170, y: 60 }]);
      addWire(X(u, 'p2'), X(sc, 'ch2'), COLOURS[3], [{ x: 360, y: 100 }, { x: 230, y: 100 }]);
      addWire(X(s, 'minus'), X(sc, 'gnd'), COLOURS[1], [{ x: -20, y: 170 }, { x: 290, y: 170 }]);
    },
    'A glitch in a logic circuit': function () {
      var s = addPart('supply', 0, 0), sw = addPart('slide', 170, -40, { pos: 1 }), iv = addPart('chip', 380, -40, { kind: '7404' }),
          og = addPart('chip', 380, 80, { kind: '7432' }), sc = addPart('scope', 230, 430, { tdiv: 1e-8, vdiv: 2, level: 2.5, src: '2', edge: 'fall' });
      addPart('label', 170, -90, { text: 'A' }); addPart('label', 490, 90, { text: 'Y = A + NOT A' });
      addPart('label', 230, -170, { text: 'Y should always be 1. Flip the switch down and look at the dip.' });
      addWire(X(s, 'plus'), X(iv, 'p14'), COLOURS[0], [{ x: 50, y: 40 }, { x: 50, y: -140 }, { x: 350, y: -140 }]);
      addWire(X(s, 'plus'), X(og, 'p14'), COLOURS[0], [{ x: 70, y: 40 }, { x: 70, y: -120 }, { x: 330, y: -120 }, { x: 330, y: 70 }]);
      addWire(X(s, 'minus'), X(iv, 'p7'), COLOURS[1], [{ x: -20, y: 140 }, { x: 460, y: 140 }, { x: 460, y: -20 }]);
      addWire(X(s, 'minus'), X(og, 'p7'), COLOURS[1], [{ x: -20, y: 160 }, { x: 480, y: 160 }, { x: 480, y: 100 }]);
      addWire(X(s, 'plus'), X(sw, 't2'), COLOURS[0], [{ x: 90, y: 40 }, { x: 90, y: -80 }, { x: 190, y: -80 }]);
      addWire(X(s, 'minus'), X(sw, 't1'), COLOURS[1], [{ x: -20, y: 90 }, { x: 120, y: 90 }, { x: 120, y: -10 }]);
      addWire(X(sw, 'com'), X(iv, 'p1'), COLOURS[3], [{ x: 170, y: 20 }, { x: 350, y: 20 }]);
      addWire(X(sw, 'com'), X(og, 'p1'), COLOURS[3], [{ x: 170, y: 180 }, { x: 350, y: 180 }, { x: 350, y: 120 }]);
      addWire(X(iv, 'p2'), X(og, 'p2'), COLOURS[2], [{ x: 360, y: 40 }]);
      addWire(X(og, 'p1'), X(sc, 'ch1'), COLOURS[4], [{ x: 350, y: 220 }, { x: 170, y: 220 }]);
      addWire(X(og, 'p3'), X(sc, 'ch2'), COLOURS[3], [{ x: 430, y: 100 }, { x: 430, y: 250 }, { x: 230, y: 250 }]);
      addWire(X(s, 'minus'), X(sc, 'gnd'), COLOURS[1], [{ x: -20, y: 260 }, { x: 290, y: 260 }]);
    },
    'A ring of three inverters': function () {
      var s = addPart('supply', 0, 0), u = addPart('chip', 300, -60, { kind: '7404' }),
          sc = addPart('scope', 250, 260, { tdiv: 2e-8, vdiv: 2, level: 2.5, src: '1', edge: 'rise' });
      addPart('label', 250, -230, { text: 'Three inverters in a ring, each 9 ns slow.' });
      addPart('label', 250, -200, { text: 'Nothing switches it on and off: it cannot settle, so it oscillates.' });
      addWire(X(s, 'plus'), X(u, 'p14'), COLOURS[0], [{ x: 70, y: 40 }, { x: 70, y: -160 }, { x: 270, y: -160 }]);
      addWire(X(s, 'minus'), X(u, 'p7'), COLOURS[1], [{ x: -20, y: 150 }, { x: 390, y: 150 }, { x: 390, y: -40 }]);
      addWire(X(u, 'p2'), X(u, 'p3'), COLOURS[2], [{ x: 280, y: 0 }, { x: 290, y: 0 }]);
      addWire(X(u, 'p4'), X(u, 'p5'), COLOURS[2], [{ x: 300, y: 30 }, { x: 310, y: 30 }]);
      addWire(X(u, 'p6'), X(u, 'p1'), COLOURS[2], [{ x: 320, y: 60 }, { x: 270, y: 60 }]);
      addWire(X(u, 'p1'), X(sc, 'ch1'), COLOURS[4], [{ x: 270, y: 90 }, { x: 190, y: 90 }]);
      addWire(X(u, 'p3'), X(sc, 'ch2'), COLOURS[3], [{ x: 290, y: 110 }]);
      addWire(X(s, 'minus'), X(sc, 'gnd'), COLOURS[1], [{ x: -20, y: 130 }, { x: 310, y: 130 }]);
    },
    'A square wave through an inverter': function () {
      var s = addPart('supply', 0, 0), g = addPart('gen', 0, 260, { wave: 'square', freq: 2e6, lo: 0, hi: 5 }),
          u = addPart('chip', 380, -40, { kind: '7404' }), sc = addPart('scope', 700, 330, { tdiv: 1e-8, vdiv: 2, level: 2.5, src: '1', edge: 'rise' });
      addPart('label', 380, -170, { text: 'The output answers every edge 9 ns later.' });
      addWire(X(s, 'plus'), X(u, 'p14'), COLOURS[0], [{ x: 50, y: 40 }, { x: 50, y: -140 }, { x: 350, y: -140 }]);
      addWire(X(s, 'minus'), X(u, 'p7'), COLOURS[1], [{ x: -20, y: 140 }, { x: 460, y: 140 }, { x: 460, y: -20 }]);
      addWire(X(g, 'gnd'), X(s, 'minus'), COLOURS[1], [{ x: -20, y: 360 }, { x: -120, y: 360 }, { x: -120, y: 40 }]);
      addWire(X(g, 'out'), X(u, 'p1'), COLOURS[3], [{ x: 120, y: 310 }, { x: 120, y: 20 }, { x: 350, y: 20 }]);
      addWire(X(u, 'p1'), X(sc, 'ch1'), COLOURS[4], [{ x: 350, y: 60 }, { x: 640, y: 60 }]);
      addWire(X(u, 'p2'), X(sc, 'ch2'), COLOURS[3], [{ x: 360, y: 100 }, { x: 700, y: 100 }]);
      addWire(X(s, 'minus'), X(sc, 'gnd'), COLOURS[1], [{ x: -20, y: 120 }, { x: 760, y: 120 }]);
    },
    'Charging a capacitor, on the scope': function () {
      var g = addPart('gen', 0, 0, { wave: 'square', freq: 1000, lo: 0, hi: 5 }), r = addPart('resistor', 200, -60, { ohms: 10000 }),
          c = addPart('capacitor', 320, 0, { farads: 1e-8 }), sc = addPart('scope', 250, 250, { tdiv: 2e-4, vdiv: 2, level: 2.5, src: '1', edge: 'rise' });
      addPart('label', 200, -120, { text: 'The capacitor fills and empties through the resistor: 10 kΩ x 10 nF = 100 µs.' });
      addWire(X(g, 'out'), X(r, 'a'), COLOURS[0], [{ x: 80, y: 50 }, { x: 80, y: -60 }]);
      addWire(X(r, 'b'), X(c, 'plus'), COLOURS[4], [{ x: 330, y: -60 }]);
      addWire(X(c, 'minus'), X(g, 'gnd'), COLOURS[1], [{ x: 310, y: 70 }, { x: -60, y: 70 }, { x: -60, y: 50 }]);
      addWire(X(g, 'out'), X(sc, 'ch1'), COLOURS[4], [{ x: 60, y: 50 }, { x: 60, y: 90 }, { x: 190, y: 90 }]);
      addWire(X(c, 'plus'), X(sc, 'ch2'), COLOURS[3], [{ x: 350, y: 40 }, { x: 350, y: 90 }, { x: 250, y: 90 }]);
      addWire(X(g, 'gnd'), X(sc, 'gnd'), COLOURS[1], [{ x: -20, y: 80 }, { x: 310, y: 80 }]);
    },
    'A transistor whose gate fills slowly': function () {
      var s = addPart('supply', 0, 0), g = addPart('gen', 0, 200, { wave: 'square', freq: 1e5, lo: 0, hi: 5 }),
          rg = addPart('resistor', 180, 200, { ohms: 10000 }), m = addPart('nmos', 300, 100), rd = addPart('resistor', 420, 40, { ohms: 1000 }, 90),
          sc = addPart('scope', 330, 450, { tdiv: 5e-7, vdiv: 2, level: 1.5, src: '1', edge: 'rise' });
      addPart('label', 230, -90, { text: 'The gate is a capacitor of about 50 pF. Through 10 kΩ it takes' });
      addPart('label', 230, -65, { text: 'half a microsecond to fill, and the drain falls only when it passes 1.5 V.' });
      addWire(X(g, 'gnd'), X(s, 'minus'), COLOURS[1], [{ x: -20, y: 290 }, { x: -100, y: 290 }, { x: -100, y: 40 }]);
      addWire(X(g, 'out'), X(rg, 'a'), COLOURS[3], [{ x: 100, y: 250 }, { x: 100, y: 200 }]);
      addWire(X(rg, 'b'), X(m, 'gate'), COLOURS[4], [{ x: 300, y: 200 }]);
      addWire(X(m, 'source'), X(g, 'gnd'), COLOURS[1], [{ x: 280, y: 270 }, { x: -20, y: 270 }]);
      addWire(X(m, 'drain'), X(rd, 'b'), COLOURS[2], [{ x: 420, y: 140 }]);
      addWire(X(rd, 'a'), X(s, 'plus'), COLOURS[0], [{ x: 420, y: -40 }, { x: 60, y: -40 }, { x: 60, y: 40 }]);
      addWire(X(rg, 'b'), X(sc, 'ch1'), COLOURS[4], [{ x: 220, y: 260 }, { x: 270, y: 260 }]);
      addWire(X(rd, 'b'), X(sc, 'ch2'), COLOURS[2], [{ x: 450, y: 80 }, { x: 450, y: 260 }, { x: 330, y: 260 }]);
      addWire(X(m, 'source'), X(sc, 'gnd'), COLOURS[1], [{ x: 280, y: 285 }, { x: 390, y: 285 }]);
    }
  };
  function example(name) { if (running) setRunning(false); checkpoint(); doc = { parts: [], wires: [], next: 1 }; sel.clear(); EXAMPLES[name](); doc.wires.forEach(function (w) { w.curved = true; }); changed(); fit(); }
  Object.keys(EXAMPLES).forEach(function (n) { var o = document.createElement('option'); o.textContent = n; $('examples').appendChild(o); });
  $('examples').onchange = function () { if (this.value) example(this.value); this.value = ''; };

  // ---------- start ----------
  var saved = null; try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (e) { }
  if (saved && Array.isArray(saved.parts) && saved.parts.length) { try { load(saved); undo.length = 0; } catch (e) { example('LED with a resistor'); undo.length = 0; } }
  else { example('LED with a resistor'); undo.length = 0; }
  // A link that ends in #example=<the name of an example> opens that example: the list of the book's circuits uses it.
  // The circuit that was on the workplane is not lost, Undo brings it back. The name is then taken out of the address,
  // so that reloading the page does not put the example over later work.
  function openLinked() {
    var m = /^#example=(.+)$/.exec(location.hash), name = null;
    if (m) { try { name = decodeURIComponent(m[1]); } catch (e) { } }
    if (name && Object.prototype.hasOwnProperty.call(EXAMPLES, name)) {
      example(name);
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { }
    }
  }
  openLinked();
  window.addEventListener('hashchange', openLinked);
  render();
  // The circuit as a picture of its own (an SVG document), for figures.
  function svgExport() {
    var keep = new Set(sel); sel.clear(); render();
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, grow = function (x, y) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    doc.parts.forEach(function (p) { var b = partBox(p), m = (p.type === 'led' || p.type === 'bulb' || p.type === 'buzzer') ? 26 : 4; grow(b[0] - m, b[1] - m); grow(b[2] + m, b[3] + m); });
    doc.wires.forEach(function (w) { w.bends.forEach(function (b) { grow(b.x - 6, b.y - 6); grow(b.x + 6, b.y + 6); }); });
    var css = '.hit,.term,.wire-hit,.selbox{fill:none;stroke:none}.wire-case,.wire{fill:none;stroke-linecap:round;stroke-linejoin:round}.wire-case{stroke:#000;stroke-opacity:.45;stroke-width:6}.wire{stroke-width:4}text{font-family:"DejaVu Sans",Arial,sans-serif}';
    var out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + [x0, y0, x1 - x0, y1 - y0].join(' ') + '" width="' + (x1 - x0) + '" height="' + (y1 - y0) + '"><defs><filter id="blur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="7"/></filter><style>' + css + '</style></defs>' +
      world.innerHTML.replace(/<circle class="term"[^>]*>.*?<\/circle>/g, '').replace(/<title>.*?<\/title>/g, '') + '</svg>';
    sel = keep; render(); return out;
  }
  window.Bench = { svg: svgExport, build: function (fn) { if (running) setRunning(false); doc = { parts: [], wires: [], next: 1 }; sel.clear(); fn(addPart, addWire, COLOURS); doc.wires.forEach(function (w) { w.curved = true; }); changed(); fit(); }, doc: function () { return doc; }, result: function () { return result; }, sel: function () { return Array.from(sel); }, view: function () { return view; },
                   example: example, run: setRunning, setView: function (v) { view = v; render(); }, termPos: termPos, fit: fit, undoDepth: function () { return undo.length; },
                   advance: function (sec) { for (var i = 0; i < Math.round(sec / 0.02); i++) advance(0.02); render(); }, state: function () { return st; } };
})();
