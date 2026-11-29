/* Circuit solver for the circuit bench prototype.
   Nodal analysis: wires are ideal and merge terminals into nodes; every part is made of
   conductances, current sources and diodes (a battery is a current source beside its internal
   resistance), so the only unknowns are the node voltages. Diodes and transistors are solved by
   Newton's method. Time moves in steps: over a step of h seconds a capacitor C behaves as a
   conductance C/h beside a current source that remembers its voltage (the backward Euler method). */
(function (root) {
  'use strict';
  var GMIN = 1e-9;                       // tiny conductance from every node to ground
  var CAP_HOLD = 1e5;                    // how firmly a capacitor holds its voltage when the circuit is solved for an instant

  var LED = {                            // forward voltage at 15 mA, emission coefficient x thermal voltage
    red:    { vf: 2.0, css: '#e3262d' },
    yellow: { vf: 2.1, css: '#f2c20c' },
    green:  { vf: 2.2, css: '#2fb344' },
    blue:   { vf: 3.1, css: '#2a62f0' },
    white:  { vf: 3.2, css: '#f4f4ee' }
  };
  var NVT = 0.05, LED_MAX = 0.030, LED_FULL = 0.020;
  function ledIs(colour) { return 0.015 * Math.exp(-(LED[colour] || LED.red).vf / NVT); }

  var SOURCES = {                        // volts, internal resistance, current that counts as a short circuit
    coin:   { v: 3, r: 2,    max: 0.5 },
    batt9:  { v: 9, r: 1.5,  max: 1.0 },
    supply: { v: 5, r: 0.05, max: 3.0 }
  };
  var BULB = { r: 30, vRated: 3, vMax: 4.5 };
  var R_WATTS = 0.25;
  var BUZZER = { r: 250, vMin: 1.5, vFull: 5, vMax: 15 };      // a buzzer with its own oscillator: it sounds when it has voltage
  // A small-signal MOSFET: threshold, gain, slope in saturation, and the capacitance of its gate to
  // the source and to the drain. Together they make the 50 pF or so of input capacitance of a small
  // MOSFET such as the 2N7000 or BS170; it is why a gate driven through a resistor switches late.
  var MOS = { vt: 1.5, k: 0.1, lambda: 0.02, max: 0.5, cgs: 40e-12, cgd: 10e-12 };
  // The oscilloscope. Its screen is 10 divisions across and 8 down; the sweep asks the simulator
  // for 20 samples in every division, and the samples of the last few screens are kept.
  var SCOPE = {
    rin: 1e6, divX: 10, divY: 8, perDiv: 25, keep: 9000,
    tdiv: [1e-8, 2e-8, 5e-8, 1e-7, 2e-7, 5e-7, 1e-6, 2e-6, 5e-6, 1e-5, 2e-5, 5e-5, 1e-4, 2e-4, 5e-4,
           1e-3, 2e-3, 5e-3, 1e-2, 2e-2, 5e-2, 1e-1, 2e-1, 5e-1, 1],
    vdiv: [0.2, 0.5, 1, 2, 5]
  };
  // The signal generator: 50 Ω of output resistance, as a real one has, and a square, sine or
  // triangular wave that swings between a low and a high level.
  var GEN = { rout: 50, freq: (function () { var f = [], e, m; for (e = 0; e <= 7; e++) [1, 2, 5].forEach(function (m) { f.push(m * Math.pow(10, e)); }); return f; })() };
  function genV(p, t) {                     // the voltage the generator wants to put out at time t
    var f = Math.max(+p.props.freq || 1, 1e-9), lo = +p.props.lo || 0, hi = p.props.hi === undefined ? 5 : +p.props.hi,
        ph = (t * f) % 1, k;
    if (ph < 0) ph += 1;
    if (p.props.wave === 'sine') k = 0.5 - 0.5 * Math.cos(2 * Math.PI * ph);
    else if (p.props.wave === 'triangle') k = ph < 0.5 ? 2 * ph : 2 - 2 * ph;
    else k = ph < Math.min(0.99, Math.max(0.01, (+p.props.duty || 50) / 100)) ? 1 : 0;
    return lo + (hi - lo) * k;
  }
  function genNext(doc, st) {               // the next edge of a square wave, which a step must land on
    var next = Infinity;
    doc.parts.forEach(function (p) {
      if (p.type !== 'gen' || (p.props.wave && p.props.wave !== 'square')) return;
      var T = 1 / Math.max(+p.props.freq || 1, 1e-9), d = Math.min(0.99, Math.max(0.01, (+p.props.duty || 50) / 100)), k = Math.floor(st.t / T);
      [k * T + d * T, (k + 1) * T, (k + 1) * T + d * T].forEach(function (e) { if (e > st.t + 1e-15 && e < next) next = e; });
    });
    return next;
  }
  var LCD_PINS = ['vss', 'vdd', 'v0', 'rs', 'rw', 'e', 'd0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'a', 'k'];
  var LCD_IN = ['rs', 'rw', 'e', 'd0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'];

  // Logic chips, 14 pins, pin 7 ground and pin 14 the supply. A gate is a list of pins, the output last.
  // tpd is the propagation delay in seconds: the typical value of the Texas Instruments datasheet at
  // 4.5 V and 25 °C, with a load of 50 pF. An output changes that long after the input that caused it.
  var Q = [[1, 2, 3], [4, 5, 6], [9, 10, 8], [12, 13, 11]];
  var CHIPS = {
    '7400': { name: 'NAND gates', gates: Q, tpd: 9e-9, f: function (a, b) { return !(a && b); } },
    '7402': { name: 'NOR gates', gates: [[2, 3, 1], [5, 6, 4], [8, 9, 10], [11, 12, 13]], tpd: 9e-9, f: function (a, b) { return !(a || b); } },
    '7404': { name: 'NOT gates', gates: [[1, 2], [3, 4], [5, 6], [9, 8], [11, 10], [13, 12]], tpd: 9e-9, f: function (a) { return !a; } },
    '7408': { name: 'AND gates', gates: Q, tpd: 10e-9, f: function (a, b) { return a && b; } },
    '7432': { name: 'OR gates', gates: Q, tpd: 10e-9, f: function (a, b) { return a || b; } },
    '7486': { name: 'XOR gates', gates: Q, tpd: 12e-9, f: function (a, b) { return a !== b; } }
  };
  var CHIP_PINS = []; for (var cp = 1; cp <= 14; cp++) CHIP_PINS.push('p' + cp);
  // Output resistance of a gate. With the 50 pF of the datasheet it gives a transition time
  // (10 to 90 per cent) of 2.2 x 75 x 50 pF = 8.3 ns, which is the 8 ns the datasheets state.
  var CHIP_ROUT = 75;
  // The breadboard: 30 columns of holes a-e and f-j, each column of five joined inside, and four rails.
  var BB_GROUPS = (function () {
    var g = [], c, r;
    for (c = 1; c <= 30; c++) { g.push('abcde'.split('').map(function (x) { return x + c; })); g.push('fghij'.split('').map(function (x) { return x + c; })); }
    ['tp', 'tm', 'bp', 'bm'].forEach(function (rail) { r = []; for (c = 1; c <= 29; c++) if (c % 6) r.push(rail + c); g.push(r); });
    return g;
  })();

  var SEGS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];
  function mosEls(n, pol) {               // the transistor itself and the two capacitances of its gate
    return [{ k: 'M', g: n('gate'), d: n('drain'), s: n('source'), p: pol },
            { k: 'C', a: n('gate'), b: n('source'), c: MOS.cgs }, { k: 'C', a: n('gate'), b: n('drain'), c: MOS.cgd }];
  }
  function dipModel(n) {                 // n separate on-off switches; switch i joins pins a(i) and b(i)
    var terms = [], i; for (i = 1; i <= n; i++) terms.push('a' + i); for (i = 1; i <= n; i++) terms.push('b' + i);
    return { terms: terms, stamp: function (p, node) { var els = []; for (var i = 1; i <= n; i++) if ((p.props.on || [])[i - 1]) els.push({ k: 'G', a: node('a' + i), b: node('b' + i), g: 1e3 }); return els; } };
  }
  // Each model: terms, and stamp(part, node, runtime, state) -> list of elements
  //   {k:'G', a, b, g}            conductance
  //   {k:'I', a, b, i}            current i flows inside the element from a to b (comes out at b)
  //   {k:'D', a, b, is}           diode, anode a, cathode b
  var MODELS = {
    resistor: { terms: ['a', 'b'], stamp: function (p, n) {
      return [{ k: 'G', a: n('a'), b: n('b'), g: 1 / Math.max(+p.props.ohms || 0, 1e-3) }]; } },
    bulb: { terms: ['a', 'b'], stamp: function (p, n) {
      return [{ k: 'G', a: n('a'), b: n('b'), g: 1 / BULB.r }]; } },
    led: { terms: ['anode', 'cathode'], stamp: function (p, n) {
      return [{ k: 'D', a: n('anode'), b: n('cathode'), is: ledIs(p.props.colour) }]; } },
    slide: { terms: ['t1', 'com', 't2'], stamp: function (p, n) {
      return [{ k: 'G', a: n('com'), b: n(p.props.pos ? 't2' : 't1'), g: 1e3 }]; } },
    button: { terms: ['a', 'b'], stamp: function (p, n, rt) {
      return rt && rt.pressed && rt.pressed[p.id] ? [{ k: 'G', a: n('a'), b: n('b'), g: 1e3 }] : []; } },
    capacitor: { terms: ['plus', 'minus'], stamp: function (p, n) {
      return [{ k: 'C', a: n('plus'), b: n('minus'), c: Math.max(+p.props.farads || 0, 1e-12) }]; } },
    nmos: { terms: ['source', 'gate', 'drain'], stamp: function (p, n) { return mosEls(n, 1); } },
    pmos: { terms: ['source', 'gate', 'drain'], stamp: function (p, n) { return mosEls(n, -1); } },
    lcd: { terms: LCD_PINS, stamp: function (p, n) {
      var els = [{ k: 'G', a: n('vdd'), b: n('vss'), g: 1 / 5000 },                       // the chip takes about 1 mA
                 { k: 'G', a: n('a'), b: n('_bl'), g: 1 / 100 }, { k: 'D', a: n('_bl'), b: n('k'), is: ledIs('white') },   // backlight
                 { k: 'G', a: n('v0'), b: n('vss'), g: 1e-7 }];
      LCD_IN.forEach(function (t) { els.push({ k: 'G', a: n(t), b: n('vss'), g: 1e-7 }); });   // an input left open reads 0
      return els; } },
    breadboard: { terms: [], groups: function () { return BB_GROUPS; }, stamp: function () { return []; } },
    chip: { terms: CHIP_PINS, stamp: function (p, n, rt, st) {
      var c = CHIPS[p.props.kind] || CHIPS['7400'], cs = st.chip[p.id], els = [{ k: 'G', a: n('p14'), b: n('p7'), g: 1e-6 }];
      c.gates.forEach(function (g, i) {
        g.slice(0, -1).forEach(function (pin) { els.push({ k: 'G', a: n('p' + pin), b: n('p7'), g: 1e-7 }); });       // an input left open reads 0
        if (cs && cs.on) els.push({ k: 'G', a: n('p' + g[g.length - 1]), b: n(cs.out[i] ? 'p14' : 'p7'), g: 1 / CHIP_ROUT });
      });
      return els; } },
    // seven-segment display: eight red LEDs with one common pin (on both sides of the package)
    seg7: { terms: ['g', 'f', 'com1', 'a', 'b', 'e', 'd', 'com2', 'c', 'dp'], groups: function () { return [['com1', 'com2']]; }, stamp: function (p, n) {
      var anode = p.props.common === 'anode';
      return SEGS.map(function (t) { return anode ? { k: 'D', a: n('com1'), b: n(t), is: ledIs('red') } : { k: 'D', a: n(t), b: n('com1'), is: ledIs('red') }; }); } },
    // potentiometer: its track is split in two at the wiper; pos 0 puts the wiper at terminal 1
    pot: { terms: ['t1', 'wiper', 't2'], stamp: function (p, n) {
      var r = Math.max(+p.props.ohms || 0, 1), k = Math.max(0, Math.min(1, +p.props.pos || 0));
      return [{ k: 'G', a: n('t1'), b: n('wiper'), g: 1 / Math.max(k * r, 1) }, { k: 'G', a: n('wiper'), b: n('t2'), g: 1 / Math.max((1 - k) * r, 1) }]; } },
    buzzer: { terms: ['plus', 'minus'], stamp: function (p, n) { return [{ k: 'G', a: n('plus'), b: n('minus'), g: 1 / BUZZER.r }]; } },
    meter: { terms: ['pos', 'com'], stamp: function (p, n) {
      var m = p.props.mode;
      if (m === 'A') return [{ k: 'G', a: n('pos'), b: n('com'), g: 100 }];
      if (m === 'R') return [{ k: 'G', a: n('pos'), b: n('com'), g: 1e-3 },
                             { k: 'I', a: n('com'), b: n('pos'), i: 1e-3 }];
      return [{ k: 'G', a: n('pos'), b: n('com'), g: 1e-7 }]; } },
    // Oscilloscope: two inputs and a ground clip. Each input is 1 MΩ to the ground clip, as the
    // input of a real scope is, so that it hardly disturbs the circuit it watches.
    scope: { terms: ['ch1', 'ch2', 'gnd'], stamp: function (p, n) {
      return [{ k: 'G', a: n('ch1'), b: n('gnd'), g: 1 / SCOPE.rin }, { k: 'G', a: n('ch2'), b: n('gnd'), g: 1 / SCOPE.rin }]; } },
    // Signal generator: a voltage that follows the wave, behind 50 Ω of output resistance.
    gen: { terms: ['out', 'gnd'], source: true, ref: 'gnd', stamp: function (p, n, rt, st) {
      var v = genV(p, st.tsolve === undefined ? st.t : st.tsolve);
      return [{ k: 'G', a: n('out'), b: n('gnd'), g: 1 / GEN.rout },
              { k: 'I', a: n('gnd'), b: n('out'), i: v / GEN.rout }]; } }
  };
  MODELS.dip4 = dipModel(4); MODELS.dip8 = dipModel(8);
  Object.keys(SOURCES).forEach(function (t) {
    MODELS[t] = { terms: ['plus', 'minus'], source: true, stamp: function (p, n) {
      var s = SOURCES[t], v = t === 'supply' ? (+p.props.volts || 0) : s.v;
      return [{ k: 'G', a: n('plus'), b: n('minus'), g: 1 / s.r },
              { k: 'I', a: n('minus'), b: n('plus'), i: v / s.r }]; } };
  });

  function gauss(A, b) {
    var n = b.length, i, j, k;
    for (i = 0; i < n; i++) {
      var p = i;
      for (j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
      if (Math.abs(A[p][i]) < 1e-300) continue;
      var t = A[i]; A[i] = A[p]; A[p] = t; var tb = b[i]; b[i] = b[p]; b[p] = tb;
      for (j = i + 1; j < n; j++) {
        var f = A[j][i] / A[i][i];
        if (f === 0) continue;
        for (k = i; k < n; k++) A[j][k] -= f * A[i][k];
        b[j] -= f * b[i];
      }
    }
    var x = new Array(n);
    for (i = n - 1; i >= 0; i--) {
      var s = b[i];
      for (k = i + 1; k < n; k++) s -= A[i][k] * x[k];
      x[i] = Math.abs(A[i][i]) < 1e-300 ? 0 : s / A[i][i];
    }
    return x;
  }

  function diodeI(is, v) {               // current and slope, made linear above 10 A so exp cannot overflow
    var vmax = NVT * Math.log(10 / is);
    if (v > vmax) { var g0 = 10 / NVT; return { i: 10 + g0 * (v - vmax), g: g0 }; }
    var e = Math.exp(v / NVT);
    return { i: is * (e - 1), g: is * e / NVT };
  }

  // Current from drain to source of a MOSFET whose source is taken as 0 V, and its slopes.
  // p = 1 for nMOS, -1 for pMOS (the same device with every voltage turned round). The device is
  // symmetric: whichever end is lower acts as the source.
  function mosI(p, vg, vd) {
    var G = p * vg, D = p * vd, rev = D < 0, vgs = rev ? G - D : G, vds = rev ? -D : D, vov = vgs - MOS.vt, i = 0, gm = 0, gds = 0, l = 1 + MOS.lambda * vds;
    if (vov > 0) {
      if (vds < vov) { i = MOS.k * (vov * vds - vds * vds / 2) * l; gm = MOS.k * vds * l; gds = MOS.k * (vov - vds) * l + MOS.k * (vov * vds - vds * vds / 2) * MOS.lambda; }
      else { i = MOS.k / 2 * vov * vov * l; gm = MOS.k * vov * l; gds = MOS.k / 2 * vov * vov * MOS.lambda; }
    }
    return rev ? { i: -p * i, gg: -gm, gd: gm + gds } : { i: p * i, gg: gm, gd: gds };
  }

  function newState() { return { t: 0, woke: 0, cap: {}, warm: {}, lcd: {}, chip: {}, scope: {} }; }
  // Works out what each gate of a chip wants its output to be, and puts the change into a queue to
  // happen one propagation delay later. What the chip actually drives, cs.out, is set by chipFire
  // when that time comes. Every change makes the journey: a pulse shorter than the delay comes out
  // just as short, which is how a glitch travels through a gate.
  // When the supply comes up the gates do not all come to life at the same instant, and in a
  // circuit that feeds back on itself, such as a latch or a ring of inverters, which one is first
  // decides what the circuit settles into. So each gate begins to watch its inputs a little after
  // the one before it, far enough apart that only one change at a time travels round a loop; after
  // that first moment every change takes exactly the delay of the datasheet. Without this a latch
  // whose two gates are perfectly alike would never settle, and a ring would oscillate too fast.
  var WAKE = 1.5;
  function chipEval(p, st, V, t) {
    var c = CHIPS[p.props.kind] || CHIPS['7400'], gnd = V('p7'), vcc = V('p14') - gnd,
        cs = st.chip[p.id] || (st.chip[p.id] = { on: false, out: [], want: [], q: [], wake: [], lv: {} });
    var on = vcc >= 1.5;
    if (on !== cs.on) {                                                  // the supply came or went
      cs.on = on; cs.lv = {}; cs.out = []; cs.want = []; cs.q = []; cs.wake = [];
      if (on) c.gates.forEach(function (g, i) { cs.wake[i] = t + (++st.woke) * WAKE * c.tpd; });
    }
    if (!on) return;
    c.gates.forEach(function (g, i) {
      if (t < cs.wake[i]) return;                                        // this gate is not awake yet
      var ins = g.slice(0, -1).map(function (pin) { var u = V('p' + pin) - gnd; if (u > 0.6 * vcc) cs.lv[pin] = 1; else if (u < 0.4 * vcc) cs.lv[pin] = 0; else if (cs.lv[pin] === undefined) cs.lv[pin] = 0; return cs.lv[pin]; });
      var o = c.f.apply(null, ins) ? 1 : 0;
      if (cs.want[i] === o) return;
      cs.want[i] = o;
      var q = cs.q[i] || (cs.q[i] = []);
      if (q.length < 64) q.push({ at: t + c.tpd, val: o });
    });
  }
  function chipFire(st, t) {               // carry out the changes whose time has come
    Object.keys(st.chip).forEach(function (id) {
      var cs = st.chip[id];
      (cs.q || []).forEach(function (q, i) { while (q.length && q[0].at <= t + 1e-18) cs.out[i] = q.shift().val; });
    });
  }
  function chipNext(st) {                  // the next moment at which a gate changes or wakes up
    var next = Infinity;
    Object.keys(st.chip).forEach(function (id) {
      var cs = st.chip[id];
      (cs.q || []).forEach(function (q) { if (q.length && q[0].at < next) next = q[0].at; });
      if (cs.on) (cs.wake || []).forEach(function (w) { if (w > st.t && w < next) next = w; });
    });
    return next;
  }
  function scopeSample(p, st, V) {
    var s = st.scope[p.id] || (st.scope[p.id] = { t: [], a: [], b: [] }), g = V('gnd');
    s.t.push(st.t); s.a.push(V('ch1') - g); s.b.push(V('ch2') - g);
    if (s.t.length > SCOPE.keep + 500) { var n = s.t.length - SCOPE.keep; s.t.splice(0, n); s.a.splice(0, n); s.b.splice(0, n); }
    return s;
  }
  function solve(doc, rt) { return step(doc, rt, newState(), 0); }      // one moment, capacitors left out

  function step(doc, rt, st, h) {
    st = st || newState(); h = h || 0;
    // 1. nodes: union-find over terminals joined by wires
    var parent = {};
    function find(x) { if (parent[x] === undefined) parent[x] = x; while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    doc.parts.forEach(function (p) {
      var m = MODELS[p.type]; if (!m) return; m.terms.forEach(function (t) { find(p.id + ':' + t); });
      if (m.groups) m.groups(p).forEach(function (g) { var r0 = find(p.id + ':' + g[0]); for (var i = 1; i < g.length; i++) parent[find(p.id + ':' + g[i])] = r0; });
    });
    doc.wires.forEach(function (w) {
      var a = w.from.part + ':' + w.from.term, b = w.to.part + ':' + w.to.term;
      if (parent[a] === undefined || parent[b] === undefined) return;
      parent[find(a)] = find(b);
    });
    var index = {}, count = 0;
    function node(key) { var r = find(key); if (index[r] === undefined) index[r] = count++; return index[r]; }
    function volt(key) { var i = index[find(key)]; return i === undefined ? 0 : v[i]; }      // a point that no part touches is at 0
    // 2. elements. A logic chip drives its outputs with the values that its delays have already
    //    brought about; a step never jumps over the moment at which one of them changes.
    var ne = Math.min(chipNext(st), genNext(doc, st));
    if (h > 0 && ne > st.t && ne < st.t + h) h = ne - st.t;
    chipFire(st, st.t + h);
    st.tsolve = st.t + h;                  // the step is solved for the moment it ends
    var els, ground, N, v = [], ok, diodes, mos;
    {
    els = []; ground = -1;
    doc.parts.forEach(function (p) {
      var m = MODELS[p.type]; if (!m) return;
      var n = function (t) { return node(p.id + ':' + t); };
      m.terms.forEach(n);
      if (m.source && ground < 0) ground = n(m.ref || 'minus');
      m.stamp(p, n, rt, st).forEach(function (e, j) { e.part = p.id; e.key = p.id + '#' + j; els.push(e); });
    });
    if (ground < 0) ground = 0;
    N = count; v = new Array(N).fill(0); diodes = els.filter(function (e) { return e.k === 'D'; }); mos = els.filter(function (e) { return e.k === 'M'; });
    diodes.forEach(function (d) { var w = st.warm[d.key]; d.vd = w ? w[0] : 0; d.vcrit = NVT * Math.log(NVT / (Math.SQRT2 * d.is)); });
    mos.forEach(function (m) { var w = st.warm[m.key]; m.x = w ? w[0] : 0; m.y = w ? w[1] : 0; });
    // 3. Newton iterations (one pass is enough when there are no diodes)
    ok = N === 0;
    for (var it = 0; it < 600 && N > 0; it++) {
      var A = [], b = new Array(N).fill(0), i;
      for (i = 0; i < N; i++) { A.push(new Array(N).fill(0)); A[i][i] = GMIN; }
      var addG = function (x, y, g) { A[x][x] += g; A[y][y] += g; A[x][y] -= g; A[y][x] -= g; };
      els.forEach(function (e) {
        if (e.k === 'G') addG(e.a, e.b, e.g);
        else if (e.k === 'I') { b[e.a] -= e.i; b[e.b] += e.i; }
        else if (e.k === 'D') { var d = diodeI(e.is, e.vd), g = d.g + GMIN, ieq = d.i - d.g * e.vd; addG(e.a, e.b, g); b[e.a] -= ieq; b[e.b] += ieq; }
        else if (e.k === 'C') {
          // Over a step, C/h beside the voltage it remembers (0 V if it has never been charged). Solved
          // for an instant (h = 0), it holds that voltage as it would for the first nanosecond: firmly
          // against a resistor, but not against a switch that shorts it.
          var vp = st.cap[e.key] || 0, gc = h > 0 ? e.c / h : Math.min(e.c / 1e-9, CAP_HOLD);
          addG(e.a, e.b, gc); b[e.a] += gc * vp; b[e.b] -= gc * vp; }
        else if (e.k === 'M') {
          var m = mosI(e.p, e.x, e.y), im = m.i - m.gg * e.x - m.gd * e.y; addG(e.d, e.s, GMIN);
          A[e.d][e.g] += m.gg; A[e.d][e.d] += m.gd; A[e.d][e.s] -= m.gg + m.gd; b[e.d] -= im;
          A[e.s][e.g] -= m.gg; A[e.s][e.d] -= m.gd; A[e.s][e.s] += m.gg + m.gd; b[e.s] += im;
        }
      });
      for (i = 0; i < N; i++) { A[ground][i] = 0; A[i][ground] = 0; } A[ground][ground] = 1; b[ground] = 0;
      v = gauss(A, b);
      var worst = 0;
      diodes.forEach(function (d) {
        var vn = v[d.a] - v[d.b], vo = d.vd; worst = Math.max(worst, Math.abs(vn - vo));
        if (vn > d.vcrit && Math.abs(vn - vo) > 2 * NVT) {
          if (vo > 0) { var arg = 1 + (vn - vo) / NVT; vn = arg > 0 ? vo + NVT * Math.log(arg) : d.vcrit; }
          else vn = NVT * Math.log(vn / NVT);
        }
        d.vd = vn;
      });
      mos.forEach(function (m) {
        var xn = v[m.g] - v[m.s], yn = v[m.d] - v[m.s]; worst = Math.max(worst, Math.abs(xn - m.x), Math.abs(yn - m.y));
        m.x += Math.max(-1, Math.min(1, xn - m.x)); m.y += Math.max(-1, Math.min(1, yn - m.y));
      });
      if ((!diodes.length && !mos.length) || worst < 1e-7) { ok = true; break; }
    }
    diodes.forEach(function (d) { st.warm[d.key] = [d.vd]; }); mos.forEach(function (m) { st.warm[m.key] = [m.x, m.y]; });
    }
    if (h > 0) { els.forEach(function (e) { if (e.k === 'C') st.cap[e.key] = v[e.a] - v[e.b]; }); st.t += h; }
    // Now that the voltages are known, each gate looks at its inputs and queues what its output
    // will do one propagation delay later; the scopes write down what they see.
    doc.parts.forEach(function (p) {
      if (p.type === 'chip') chipEval(p, st, function (t) { return volt(p.id + ':' + t); }, st.t);
      else if (p.type === 'scope' && !p.props.hold) scopeSample(p, st, function (t) { return volt(p.id + ':' + t); });
    });
    // 4. results for each part
    var res = {}, warnings = [];
    if (!ok) warnings.push('The simulator could not settle this circuit');
    function V(p, t) { return volt(p.id + ':' + t); }
    doc.parts.forEach(function (p) {
      var r = {}, name = p.name || p.type, u, i;
      switch (p.type) {
        case 'resistor':
          u = V(p, 'a') - V(p, 'b'); i = u / Math.max(+p.props.ohms || 0, 1e-3);
          r = { v: u, i: i, p: Math.abs(u * i) };
          if (r.p > R_WATTS) { r.burnt = true; warnings.push(name + ': ' + fmt(r.p, 'W') + ' of heat, more than a ' + fmt(R_WATTS, 'W') + ' resistor can take'); }
          break;
        case 'bulb':
          u = V(p, 'a') - V(p, 'b'); r = { v: u, i: u / BULB.r };
          r.bright = Math.min(1, Math.pow(Math.abs(u) / BULB.vRated, 2));
          if (Math.abs(u) > BULB.vMax) { r.burnt = true; warnings.push(name + ': ' + fmt(Math.abs(u), 'V') + ' across a ' + BULB.vRated + ' V bulb'); }
          break;
        case 'led':
          u = V(p, 'anode') - V(p, 'cathode'); i = diodeI(ledIs(p.props.colour), u).i;
          r = { v: u, i: i, bright: Math.max(0, Math.min(1, i / LED_FULL)) };
          if (i > LED_MAX) { r.burnt = true; warnings.push(name + ': current ' + fmt(i, 'A') + ', more than the ' + fmt(LED_MAX, 'A') + ' the LED can take'); }
          break;
        case 'capacitor': r = { v: V(p, 'plus') - V(p, 'minus') }; break;
        case 'nmos': case 'pmos':
          i = mosI(p.type === 'nmos' ? 1 : -1, V(p, 'gate') - V(p, 'source'), V(p, 'drain') - V(p, 'source')).i; r = { i: i, vgs: V(p, 'gate') - V(p, 'source') };
          if (Math.abs(i) > MOS.max) { r.burnt = true; warnings.push(name + ': ' + fmt(Math.abs(i), 'A') + ' through a small transistor'); }
          break;
        case 'seg7':
          r = { seg: {}, sig: '' };
          SEGS.forEach(function (t) {
            var u = p.props.common === 'anode' ? V(p, 'com1') - V(p, t) : V(p, t) - V(p, 'com1'), ii = diodeI(ledIs('red'), u).i;
            r.seg[t] = Math.max(0, Math.min(1, ii / LED_FULL)); r.sig += r.seg[t].toFixed(2);
            if (ii > LED_MAX && !r.burnt) { r.burnt = true; warnings.push(name + ': current ' + fmt(ii, 'A') + ' in segment ' + t + ', more than the ' + fmt(LED_MAX, 'A') + ' it can take'); }
          });
          break;
        case 'pot': r = { v: V(p, 't1') - V(p, 't2') }; r.p = r.v * r.v / Math.max(+p.props.ohms || 0, 1);
          if (r.p > 0.5) { r.burnt = true; warnings.push(name + ': ' + fmt(r.p, 'W') + ' of heat in the potentiometer'); }
          break;
        case 'buzzer':
          u = V(p, 'plus') - V(p, 'minus'); r = { v: u, i: u / BUZZER.r, sound: u < BUZZER.vMin ? 0 : Math.min(1, u / BUZZER.vFull) }; r.sig = r.sound.toFixed(1);
          if (Math.abs(u) > BUZZER.vMax) { r.burnt = true; r.sound = 0; warnings.push(name + ': ' + fmt(Math.abs(u), 'V') + ' is too much for the buzzer'); }
          break;
        case 'chip': r = { on: !!(st.chip[p.id] && st.chip[p.id].on), out: st.chip[p.id] ? st.chip[p.id].out.slice() : [] }; break;
        case 'gen': r = { v: V(p, 'out') - V(p, 'gnd') }; break;
        case 'scope':
          var sb = st.scope[p.id], last = sb ? sb.t.length - 1 : -1;
          r = { buf: sb, now: st.t, v1: last >= 0 ? sb.a[last] : 0, v2: last >= 0 ? sb.b[last] : 0 };
          r.sig = p.props.hold ? 'hold' + (sb ? sb.t.length : 0) : (sb ? sb.t.length : 0) + ':' + r.v1.toFixed(3) + ':' + r.v2.toFixed(3);
          break;
        case 'lcd': r = lcdStep(p, st, function (t) { return V(p, t); }); break;
        case 'meter':
          u = V(p, 'pos') - V(p, 'com');
          if (p.props.mode === 'A') r = { value: u * 100, unit: 'A' };
          else if (p.props.mode === 'R') { i = 1e-3 - u * 1e-3; r = (i < 1e-7 || u / i > 2e7) ? { value: Infinity, unit: 'Ω' } : { value: Math.max(0, u / i), unit: 'Ω' }; }
          else r = { value: u, unit: 'V' };
          r.text = isFinite(r.value) ? fmt(Math.abs(r.value) < 5e-7 ? 0 : r.value, r.unit) : 'O.L';
          break;
        default:
          if (SOURCES[p.type]) {
            var s = SOURCES[p.type], e = p.type === 'supply' ? (+p.props.volts || 0) : s.v;
            u = V(p, 'plus') - V(p, 'minus'); i = (e - u) / s.r; r = { v: u, i: i };
            if (Math.abs(i) > s.max) { r.burnt = true; warnings.push(name + ': short circuit, ' + fmt(Math.abs(i), 'A') + ' flows from the source'); }
          }
      }
      res[p.id] = r;
    });
    var nc = chipNext(st);
    return { ok: ok, t: st.t, next: Math.min(nc, genNext(doc, st)), nextChip: nc, parts: res, warnings: warnings, voltage: function (partId, term) { return volt(partId + ':' + term); } };
  }

  // The HD44780 controller: it takes in RS and the eight data bits when E falls from 1 to 0.
  function lcdNew() { var dd = []; for (var i = 0; i < 128; i++) dd.push(0x20); return { e: 0, lv: {}, dd: dd, cg: new Array(64).fill(0), ac: 0, cgm: false, inc: 1, sh: 0, d: 0, c: 0, b: 0, n: 0, off: 0, rev: 0 }; }
  function lcdStep(p, st, V) {
    var vss = V('vss'), s = st.lcd[p.id], powered = V('vdd') - vss >= 2.7;
    if (!powered) { delete st.lcd[p.id]; s = null; }
    else {
      if (!s) s = st.lcd[p.id] = lcdNew();
      LCD_IN.forEach(function (t) { var u = V(t) - vss; if (u >= 2.2) s.lv[t] = 1; else if (u <= 0.6) s.lv[t] = 0; else if (s.lv[t] === undefined) s.lv[t] = 0; });
      if (s.e && !s.lv.e && !s.lv.rw) { var db = 0; for (var i = 0; i < 8; i++) db |= s.lv['d' + i] << i; if (s.lv.rs) lcdData(s, db); else lcdInstr(s, db); s.rev++; }
      s.e = s.lv.e;
    }
    var bl = diodeI(ledIs('white'), V('_bl') - V('k')).i, r = { powered: powered, back: Math.max(0, Math.min(1, bl / 0.015)) };
    if (!s) return r;
    r.contrast = Math.max(0, Math.min(1, (2 - (V('v0') - vss)) / 1.5)); r.on = !!s.d; r.rev = s.rev; r.cg = s.cg;
    r.blink = s.d && s.b ? Math.floor(st.t / 0.4) % 2 : 0; r.cursor = null; r.rows = [[], []];
    for (var c = 0; c < 16; c++) {
      var a0 = s.n ? ((c + s.off) % 40 + 40) % 40 : ((c + s.off) % 80 + 80) % 80, a1 = 0x40 + a0;
      r.rows[0].push(s.dd[a0]); r.rows[1].push(s.n ? s.dd[a1] : 0x20);
      if (!s.cgm && s.ac === a0) r.cursor = { row: 0, col: c, line: !!s.c, block: !!s.b }; else if (!s.cgm && s.n && s.ac === a1) r.cursor = { row: 1, col: c, line: !!s.c, block: !!s.b };
    }
    r.text = r.rows.map(function (row) { return row.map(function (x) { return x >= 0x20 && x < 0x7f ? String.fromCharCode(x) : '?'; }).join(''); });
    return r;
  }
  function lcdMove(s, by) {
    var a = s.ac + by;
    if (s.n) { if (a < 0) a = 0x67; else if (a > 0x67) a = 0; else if (a > 0x27 && a < 0x40) a = by > 0 ? 0x40 : 0x27; }
    else a = (a % 80 + 80) % 80;
    s.ac = a;
  }
  function lcdData(s, db) {
    if (s.cgm) { s.cg[s.cga] = db & 0x1f; s.cga = (s.cga + 1) & 63; return; }
    s.dd[s.ac] = db; lcdMove(s, s.inc); if (s.sh) s.off += s.inc;
  }
  function lcdInstr(s, db) {
    if (db & 0x80) { s.cgm = false; s.ac = db & 0x7f; if (s.n) { if (s.ac > 0x67) s.ac = 0x67; else if (s.ac > 0x27 && s.ac < 0x40) s.ac = 0x27; } else if (s.ac > 79) s.ac = 79; }
    else if (db & 0x40) { s.cgm = true; s.cga = db & 0x3f; }
    else if (db & 0x20) { s.n = (db >> 3) & 1; }                                   // function set: one or two lines
    else if (db & 0x10) { var right = db & 4; if (db & 8) s.off += right ? -1 : 1; else lcdMove(s, right ? 1 : -1); }
    else if (db & 0x08) { s.d = (db >> 2) & 1; s.c = (db >> 1) & 1; s.b = db & 1; }      // display, cursor, blinking
    else if (db & 0x04) { s.inc = db & 2 ? 1 : -1; s.sh = db & 1; }                  // entry mode
    else if (db & 0x02) { s.ac = 0; s.off = 0; s.cgm = false; }                      // home
    else if (db & 0x01) { for (var i = 0; i < 128; i++) s.dd[i] = 0x20; s.ac = 0; s.off = 0; s.inc = 1; s.cgm = false; }   // clear
  }

  // What the oscilloscope shows: the window of time on its screen, the samples in it, the moment
  // it triggered and the frequency it measures. The sweep starts where the chosen channel last
  // crossed the trigger level in the chosen direction, and that moment is put in the middle of the
  // screen; if no crossing is far enough back, the screen simply shows the last samples taken.
  function scopeView(buf, props) {
    var span = (+props.tdiv || 1e-6) * SCOPE.divX, lvl = +props.level || 0,
        src = props.src === '2' ? 'b' : 'a', fall = props.edge === 'fall';
    var out = { span: span, t0: 0, t1: span, a: [], b: [], trig: null, freq: null, n: 0 };
    if (!buf || !buf.t.length) return out;
    var T = buf.t, S = buf[src], end = T[T.length - 1], i, cross = [];
    for (i = 1; i < T.length; i++) {
      var p = S[i - 1], q = S[i];
      if (fall ? (p >= lvl && q < lvl) : (p < lvl && q >= lvl)) cross.push(T[i - 1] + (lvl - p) / ((q - p) || 1) * (T[i] - T[i - 1]));
    }
    if (cross.length > 1) { var d = cross[cross.length - 1] - cross[0]; if (d > 0) out.freq = (cross.length - 1) / d; }
    for (i = cross.length - 1; i >= 0; i--) if (cross[i] + span / 2 <= end) {
      if (cross[i] - span / 2 >= T[0]) { out.trig = cross[i]; out.t0 = cross[i] - span / 2; }
      break;
    }
    if (out.trig === null) out.t0 = end - span;
    out.t1 = out.t0 + span;
    var lo = 0, hi = T.length - 1, mid;                       // the first sample at or after t0
    while (lo < hi) { mid = (lo + hi) >> 1; if (T[mid] < out.t0) lo = mid + 1; else hi = mid; }
    var from = Math.max(0, lo - 1), to = T.length - 1;
    while (to > from && T[to - 1] > out.t1) to--;
    var n = to - from + 1;
    out.n = n;
    if (n <= 1200) {                                          // few enough samples to draw them all
      for (i = from; i <= to; i++) { out.a.push(T[i], buf.a[i]); out.b.push(T[i], buf.b[i]); }
    } else {                                                  // too many: keep the lowest and the highest of each column, so that a glitch still shows
      var cols = 600, k;
      for (k = 0; k < cols; k++) {
        var i0 = from + Math.floor(n * k / cols), i1 = from + Math.floor(n * (k + 1) / cols) - 1;
        if (i1 < i0) continue;
        ['a', 'b'].forEach(function (ch) {
          var mn = Infinity, mx = -Infinity, tmn = T[i0], tmx = T[i0], j;
          for (j = i0; j <= i1; j++) { var y = buf[ch][j]; if (y < mn) { mn = y; tmn = T[j]; } if (y > mx) { mx = y; tmx = T[j]; } }
          if (tmn <= tmx) out[ch].push(tmn, mn, tmx, mx); else out[ch].push(tmx, mx, tmn, mn);
        });
      }
    }
    return out;
  }

  function fmt(x, unit) {                 // 3 significant figures with a metric prefix
    if (!isFinite(x)) return '∞ ' + unit;
    var a = Math.abs(x), pre = '', k = 1;
    if (a === 0) return '0 ' + unit;
    if (a >= 1e6) { pre = 'M'; k = 1e6; } else if (a >= 1e3) { pre = 'k'; k = 1e3; }
    else if (a >= 1) { } else if (a >= 1e-3) { pre = 'm'; k = 1e-3; } else if (a >= 1e-6) { pre = 'µ'; k = 1e-6; } else { pre = 'n'; k = 1e-9; }
    var s = (x / k).toPrecision(3);
    if (s.indexOf('e') >= 0) s = String(+s);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s + ' ' + pre + unit;
  }

  var api = { solve: solve, step: step, newState: newState, fmt: fmt, scopeView: scopeView, genV: genV, MODELS: MODELS, LED: LED, SOURCES: SOURCES, BULB: BULB, MOS: MOS, LCD_PINS: LCD_PINS, CHIPS: CHIPS, BB_GROUPS: BB_GROUPS, SEGS: SEGS, SCOPE: SCOPE, GEN: GEN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Sim = api;
})(this);
