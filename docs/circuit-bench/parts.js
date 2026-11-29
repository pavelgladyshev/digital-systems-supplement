/* The parts: how each one looks, where its terminals are, and what can be set on it.
   All drawings are made here from simple shapes. Coordinates are in workplane units, the
   origin is the centre of the part, and every terminal sits on the 10-unit grid. */
(function (root) {
  'use strict';
  var LEAD = '#a9adb3', LEAD_DARK = '#7d8187';
  var BAND = ['#151515', '#7a4a21', '#d42a2a', '#f58a1f', '#f5d90a', '#2ea043', '#2456d8', '#8e3fc4', '#8a8a8a', '#fafafa'];
  var GOLD = '#c9a227', SILVER = '#c4c7cc';

  function line(x1, y1, x2, y2, c, w) { return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + (c || LEAD) + '" stroke-width="' + (w || 3) + '" stroke-linecap="round"/>'; }
  function burst(x, y, title) {            // the sign shown on a part that is being destroyed
    var pts = [], n = 10, i, a, r;
    for (i = 0; i < n * 2; i++) { a = Math.PI * i / n; r = i % 2 ? 9 : 19; pts.push((x + r * Math.sin(a)).toFixed(1) + ',' + (y - r * Math.cos(a)).toFixed(1)); }
    return '<g class="burst"><title>' + (title || 'This part is being destroyed') + '</title><polygon points="' + pts.join(' ') + '" fill="#ffb300" stroke="#d1260f" stroke-width="2" stroke-linejoin="round"/>' +
      '<polygon points="' + pts.map(function (p) { var q = p.split(','); return (x + (q[0] - x) * 0.55).toFixed(1) + ',' + (y + (q[1] - y) * 0.55).toFixed(1); }).join(' ') + '" fill="#fff3c2"/>' +
      '<text x="' + x + '" y="' + (y + 5) + '" text-anchor="middle" font-size="14" font-weight="700" fill="#d1260f">!</text></g>';
  }
  function bands(ohms) {
    if (!(ohms >= 0.1)) return [0, 0, 0];
    var e = Math.floor(Math.log10(ohms)) - 1, d = Math.round(ohms / Math.pow(10, e));
    if (d >= 100) { d = 10; e++; }
    return [Math.floor(d / 10), d % 10, e];
  }

  var Parts = {
    resistor: {
      name: 'Resistor', prefix: 'R', box: [-40, -10, 40, 10], defaults: { ohms: 220 },
      terms: { a: { x: -40, y: 0, label: 'Terminal 1' }, b: { x: 40, y: 0, label: 'Terminal 2' } },
      draw: function (p, r) {
        var b = bands(+p.props.ohms), m = b[2] === -1 ? GOLD : b[2] === -2 ? SILVER : (BAND[b[2]] || '#151515'), s = '';
        s += line(-40, 0, 40, 0);
        s += '<path d="M-22,-6 C-22,-10 -14,-10 -12,-7 H12 C14,-10 22,-10 22,-6 V6 C22,10 14,10 12,7 H-12 C-14,10 -22,10 -22,6 Z" fill="#dcc394" stroke="#9c8250" stroke-width="1"/>';
        s += '<rect x="-17" y="-8.4" width="4" height="16.8" fill="' + BAND[b[0]] + '"/><rect x="-8" y="-7" width="4" height="14" fill="' + BAND[b[1]] + '"/>';
        s += '<rect x="0" y="-7" width="4" height="14" fill="' + m + '"/><rect x="13" y="-8.4" width="4" height="16.8" fill="' + GOLD + '"/>';
        if (r && r.burnt) s += burst(0, -16, 'Too much power for this resistor');
        return s;
      }
    },
    led: {
      name: 'LED', prefix: 'D', box: [-16, -22, 16, 50], defaults: { colour: 'red' },
      terms: { cathode: { x: -10, y: 40, label: 'Cathode (−), the shorter leg' }, anode: { x: 10, y: 50, label: 'Anode (+), the longer leg' } },
      draw: function (p, r) {
        var c = (root.Sim.LED[p.props.colour] || root.Sim.LED.red).css, b = r && r.bright ? r.bright : 0, s = '';
        if (b > 0.01) s += '<circle cx="0" cy="-6" r="' + (16 + 16 * b) + '" fill="' + c + '" opacity="' + (0.25 + 0.6 * b).toFixed(2) + '" filter="url(#blur)"/>';
        s += line(-10, 12, -10, 40) + line(10, 12, 10, 50);
        s += '<path d="M-12,8 V-8 A12,12 0 0 1 12,-8 V8 Z" fill="' + c + '" fill-opacity="' + (0.55 + 0.45 * b).toFixed(2) + '" stroke="#000" stroke-opacity="0.35" stroke-width="1"/>';
        s += '<path d="M-12,8 H15 V13 H-12 Z" fill="' + c + '" fill-opacity="0.8" stroke="#000" stroke-opacity="0.35" stroke-width="1"/>';   // rim, flat on the cathode side
        s += '<path d="M-7,-6 A8,8 0 0 1 -1,-15" fill="none" stroke="#fff" stroke-opacity="0.7" stroke-width="2" stroke-linecap="round"/>';
        if (b > 0.01) s += '<ellipse cx="0" cy="-4" rx="8" ry="10" fill="#fff" opacity="' + (0.75 * b).toFixed(2) + '"/>';
        if (r && r.burnt) s += burst(0, -26, 'Too much current: the LED is destroyed');
        return s;
      }
    },
    bulb: {
      name: 'Light bulb', prefix: 'L', box: [-18, -34, 18, 30], defaults: {},
      terms: { a: { x: -10, y: 30, label: 'Terminal 1' }, b: { x: 10, y: 30, label: 'Terminal 2' } },
      draw: function (p, r) {
        var b = r && r.bright ? r.bright : 0, s = '';
        if (b > 0.01) s += '<circle cx="0" cy="-14" r="' + (20 + 16 * b) + '" fill="#ffd54a" opacity="' + (0.2 + 0.65 * b).toFixed(2) + '" filter="url(#blur)"/>';
        s += line(-10, 16, -10, 30) + line(10, 16, 10, 30);
        s += '<circle cx="0" cy="-14" r="17" fill="#fffbe6" fill-opacity="' + (0.55 + 0.45 * b).toFixed(2) + '" stroke="#9aa0a6" stroke-width="1.2"/>';
        s += '<path d="M-5,2 V-8 l2.5,-5 l2.5,5 l2.5,-5 l2.5,5 V2" fill="none" stroke="' + (b > 0.05 ? '#ff9d00' : '#7d8187') + '" stroke-width="1.4"/>';
        if (b > 0.01) s += '<circle cx="0" cy="-14" r="15" fill="#ffe27a" opacity="' + (0.8 * b).toFixed(2) + '"/>';
        s += '<rect x="-9" y="2" width="18" height="14" rx="2" fill="#b9bdc4" stroke="#7d8187"/>' + line(-9, 7, 9, 7, '#7d8187', 1) + line(-9, 11, 9, 11, '#7d8187', 1);
        if (r && r.burnt) s += burst(0, -40, 'Too much voltage for this bulb');
        return s;
      }
    },
    coin: {
      name: 'Coin cell, 3 V', prefix: 'BAT', box: [-30, -24, 30, 24], defaults: {},
      terms: { minus: { x: -30, y: 0, label: 'Negative (−)' }, plus: { x: 30, y: 0, label: 'Positive (+)' } },
      draw: function (p, r) {
        var s = line(-30, 0, -20, 0, '#333', 4) + line(30, 0, 20, 0, '#c62828', 4);
        s += '<circle cx="0" cy="0" r="22" fill="#cfd3d8" stroke="#8d9299" stroke-width="1.5"/><circle cx="0" cy="0" r="18" fill="none" stroke="#aab0b7" stroke-width="1"/>';
        s += '<text x="0" y="-3" text-anchor="middle" font-size="11" fill="#555" font-weight="700">3 V</text><text x="12" y="10" text-anchor="middle" font-size="12" fill="#c62828" font-weight="700">+</text><text x="-12" y="9" text-anchor="middle" font-size="13" fill="#333" font-weight="700">−</text>';
        if (r && r.burnt) s += burst(0, -24, 'Short circuit');
        return s;
      }
    },
    batt9: {
      name: '9 V battery', prefix: 'BAT', box: [-24, -40, 24, 46], defaults: {},
      terms: { minus: { x: -10, y: -40, label: 'Negative (−)' }, plus: { x: 10, y: -40, label: 'Positive (+)' } },
      draw: function (p, r) {
        var s = '<rect x="-24" y="-26" width="48" height="72" rx="4" fill="#23272e" stroke="#111"/><rect x="-24" y="-26" width="48" height="22" rx="4" fill="#c08a2b"/><rect x="-24" y="-10" width="48" height="6" fill="#c08a2b"/>';
        s += '<polygon points="-16,-26 -4,-26 -5,-36 -15,-36" fill="#b9bdc4" stroke="#7d8187"/><rect x="5" y="-36" width="10" height="10" rx="5" fill="#b9bdc4" stroke="#7d8187"/>';
        s += line(-10, -36, -10, -40, LEAD_DARK) + line(10, -36, 10, -40, LEAD_DARK);
        s += '<text x="0" y="24" text-anchor="middle" font-size="16" font-weight="700" fill="#f1f1f1">9 V</text><text x="-10" y="-11" text-anchor="middle" font-size="12" font-weight="700" fill="#23272e">−</text><text x="10" y="-11" text-anchor="middle" font-size="12" font-weight="700" fill="#23272e">+</text>';
        if (r && r.burnt) s += burst(0, -4, 'Short circuit');
        return s;
      }
    },
    supply: {
      name: 'Power supply', prefix: 'PS', box: [-40, -30, 40, 44], defaults: { volts: 5 },
      terms: { minus: { x: -20, y: 40, label: 'Negative (−)' }, plus: { x: 20, y: 40, label: 'Positive (+)' } },
      draw: function (p, r) {
        var s = '<rect x="-40" y="-30" width="80" height="58" rx="5" fill="#e9ecef" stroke="#868e96"/><rect x="-30" y="-22" width="60" height="24" rx="2" fill="#16241b"/>';
        s += '<text x="26" y="-4" text-anchor="end" font-size="17" font-family="ui-monospace,Menlo,Consolas,monospace" fill="#69f08c">' + (+p.props.volts || 0).toFixed(1) + ' V</text>';
        s += line(-20, 26, -20, 40, LEAD_DARK) + line(20, 26, 20, 40, LEAD_DARK);
        s += '<circle cx="-20" cy="16" r="7" fill="#222" stroke="#000"/><circle cx="20" cy="16" r="7" fill="#d42a2a" stroke="#8f1616"/>';
        s += '<text x="-20" y="20" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">−</text><text x="20" y="20" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">+</text>';
        if (r && r.burnt) s += burst(0, -36, 'Short circuit');
        return s;
      }
    },
    button: {
      name: 'Push button', prefix: 'S', box: [-22, -22, 22, 30], defaults: {},
      terms: { a: { x: -20, y: 30, label: 'Terminal 1' }, b: { x: 20, y: 30, label: 'Terminal 2' } },
      draw: function (p, r, run, pressed) {
        var s = line(-20, 16, -20, 30) + line(20, 16, 20, 30);
        s += '<rect x="-22" y="-22" width="44" height="40" rx="4" fill="#3b4048" stroke="#1d2024"/><circle cx="-15" cy="-15" r="2" fill="#6c7480"/><circle cx="15" cy="-15" r="2" fill="#6c7480"/><circle cx="-15" cy="11" r="2" fill="#6c7480"/><circle cx="15" cy="11" r="2" fill="#6c7480"/>';
        s += pressed ? '<circle cx="0" cy="-2" r="11" fill="#14161a" stroke="#000"/><circle cx="0" cy="-2" r="8" fill="#22262c"/>'
                     : '<circle cx="0" cy="-2" r="13" fill="#14161a" stroke="#000"/><circle cx="-1" cy="-3" r="10" fill="#4a505a"/>';
        return s;
      }
    },
    slide: {
      name: 'Slide switch', prefix: 'S', box: [-26, -14, 26, 30], defaults: { pos: 0 },
      terms: { t1: { x: -20, y: 30, label: 'Terminal 1' }, com: { x: 0, y: 30, label: 'Common' }, t2: { x: 20, y: 30, label: 'Terminal 2' } },
      draw: function (p) {
        var s = line(-20, 12, -20, 30) + line(0, 12, 0, 30) + line(20, 12, 20, 30);
        s += '<rect x="-26" y="-14" width="52" height="28" rx="3" fill="#2a2e35" stroke="#111"/><rect x="-16" y="-6" width="32" height="12" rx="2" fill="#0d0f12"/>';
        s += '<rect x="' + (p.props.pos ? 0 : -16) + '" y="-9" width="16" height="18" rx="2" fill="#d9dde3" stroke="#7d8187"/>';
        return s;
      }
    },
    meter: {
      name: 'Multimeter', prefix: 'M', box: [-44, -56, 44, 70], defaults: { mode: 'V' },
      terms: { com: { x: -20, y: 70, label: 'COM, the black probe' }, pos: { x: 20, y: 70, label: 'The red probe' } },
      draw: function (p, r, run) {
        var m = p.props.mode || 'V', s = line(-20, 46, -20, 70, '#222', 4) + line(20, 46, 20, 70, '#c62828', 4);
        s += '<rect x="-44" y="-56" width="88" height="110" rx="9" fill="#e8590c"/><rect x="-38" y="-50" width="76" height="98" rx="6" fill="#343a40"/>';
        s += '<rect x="-32" y="-44" width="64" height="26" rx="2" fill="#c9d6c0" stroke="#222"/>';
        s += '<text x="28" y="-25" text-anchor="end" font-size="14" font-family="ui-monospace,Menlo,Consolas,monospace" fill="#1b241a">' + (run && r && r.text ? r.text : '') + '</text>';
        [['V', -22, 'Voltage'], ['A', 0, 'Current'], ['R', 22, 'Resistance']].forEach(function (b) {
          var on = b[0] === m;
          s += '<g data-act="mode:' + b[0] + '" class="act"><title>' + b[2] + '</title><rect x="' + (b[1] - 9) + '" y="-10" width="18" height="16" rx="3" fill="' + (on ? '#ffd43b' : '#868e96') + '" stroke="#111"/>' +
               '<text x="' + b[1] + '" y="2" text-anchor="middle" font-size="11" font-weight="700" fill="#111">' + (b[0] === 'R' ? 'Ω' : b[0]) + '</text></g>';
        });
        s += '<circle cx="-20" cy="34" r="7" fill="#111" stroke="#000"/><circle cx="20" cy="34" r="7" fill="#c62828" stroke="#7a1414"/><circle cx="-20" cy="34" r="3" fill="#444"/><circle cx="20" cy="34" r="3" fill="#5a0e0e"/>';
        s += '<text x="-20" y="22" text-anchor="middle" font-size="7" fill="#ced4da">COM</text><text x="20" y="22" text-anchor="middle" font-size="7" fill="#ced4da">VΩA</text>';
        return s;
      }
    }
  };
  function mosfet(kind) {
    return {
      name: kind === 'nmos' ? 'nMOS transistor' : 'pMOS transistor', prefix: 'T', box: [-24, -26, 24, 40], defaults: {},
      terms: { source: { x: -20, y: 40, label: 'Source' }, gate: { x: 0, y: 40, label: 'Gate' }, drain: { x: 20, y: 40, label: 'Drain' } },
      draw: function (p, r) {
        var s = '<polyline points="-8,0 -8,8 -20,22 -20,40" fill="none" stroke="' + LEAD + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>' + line(0, 0, 0, 40) +
                '<polyline points="8,0 8,8 20,22 20,40" fill="none" stroke="' + LEAD + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>';
        s += '<path d="M-15,2 V-20 Q-15,-25 -10,-25 H10 Q15,-25 15,-20 V2 Z" fill="#1d1f23" stroke="#000"/><path d="M-15,-20 Q-15,-25 -10,-25 H10 Q15,-25 15,-20 Z" fill="#3a3d44"/>';
        s += '<text x="0" y="-8" text-anchor="middle" font-size="8" font-weight="700" fill="' + (kind === 'nmos' ? '#8ec5ff' : '#ffb3a1') + '">' + (kind === 'nmos' ? 'nMOS' : 'pMOS') + '</text>';
        s += '<text x="-12" y="36" text-anchor="middle" font-size="7" fill="#555">S</text><text x="7" y="36" text-anchor="middle" font-size="7" fill="#555">G</text><text x="27" y="36" text-anchor="middle" font-size="7" fill="#555">D</text>';
        if (r && r.burnt) s += burst(0, -30, 'Too much current for this transistor');
        return s;
      }
    };
  }
  Parts.nmos = mosfet('nmos'); Parts.nmos.flipped = true;      // put down mirrored: drain, gate, source from left to right
  Parts.pmos = mosfet('pmos');
  Parts.capacitor = {
    name: 'Capacitor', prefix: 'C', box: [-15, -34, 15, 40], defaults: { farads: 0.001 },
    terms: { minus: { x: -10, y: 40, label: 'Negative (−), the side with the stripe' }, plus: { x: 10, y: 40, label: 'Positive (+)' } },
    draw: function (p) {
      var s = line(-10, 12, -10, 40) + line(10, 12, 10, 40);
      s += '<rect x="-15" y="-34" width="30" height="48" rx="4" fill="#1f3a6b" stroke="#12223f"/><rect x="-15" y="-34" width="10" height="48" rx="3" fill="#cfd6e4"/>';
      s += '<text x="-10" y="-16" text-anchor="middle" font-size="9" font-weight="700" fill="#1f3a6b">−</text><text x="-10" y="2" text-anchor="middle" font-size="9" font-weight="700" fill="#1f3a6b">−</text>';
      s += '<rect x="-15" y="-34" width="30" height="5" rx="2" fill="#aab3c4" stroke="#12223f" stroke-width="0.6"/>';
      s += '<text x="5" y="-8" text-anchor="middle" font-size="6.5" fill="#fff">' + root.Sim.fmt(+p.props.farads || 0, 'F').replace(' ', '') + '</text>';
      return s;
    }
  };
  Parts.label = {
    name: 'Text label', prefix: 'TXT', defaults: { text: 'Label' }, terms: {}, box: [-20, -10, 20, 8],
    boxOf: function (p) { var w = Math.max(12, String(p.props.text || '').length * 7.4) / 2 + 3; return [-w, -11, w, 7]; },
    draw: function (p) { return '<text x="0" y="3" text-anchor="middle" font-size="13" fill="#1f2933" style="white-space:pre">' + String(p.props.text || '').replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }) + '</text>'; }
  };
  var PINS = ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'];
  var PIN_HELP = ['VSS: ground', 'VDD: the supply, +5 V', 'V0: contrast (ground gives the darkest characters)', 'RS: 0 for an instruction, 1 for a character', 'RW: 0 to write to the display', 'E: the display reads the other pins when E falls from 1 to 0',
    'D0, data bit 0', 'D1, data bit 1', 'D2, data bit 2', 'D3, data bit 3', 'D4, data bit 4', 'D5, data bit 5', 'D6, data bit 6', 'D7, data bit 7', 'A: backlight plus', 'K: backlight minus'];
  function glyph(code, cg) {                  // 8 rows of 5 bits
    var rows = [], i;
    if (code < 16 && cg) { for (i = 0; i < 8; i++) rows.push(cg[(code & 7) * 8 + i] || 0); return rows; }
    if (code === 0xff) return [31, 31, 31, 31, 31, 31, 31, 31];
    if (code < 0x20 || code > 0x7e) return [0, 0, 0, 0, 0, 0, 0, 0];
    for (i = 0; i < 7; i++) rows.push(parseInt(root.Font.substr((code - 32) * 14 + i * 2, 2), 16));
    rows.push(0); return rows;
  }
  Parts.lcd = {
    name: 'Display, 16×2', prefix: 'LCD', box: [-170, -70, 170, 62], defaults: {},
    terms: (function () { var t = {}; root.Sim.LCD_PINS.forEach(function (n, i) { t[n] = { x: -150 + 20 * i, y: -70, label: PIN_HELP[i] }; }); return t; })(),
    draw: function (p, r) {
      var s = '', i, on = r && r.powered, back = r ? r.back || 0 : 0;
      for (i = 0; i < 16; i++) s += line(-150 + 20 * i, -70, -150 + 20 * i, -52, '#c9a227', 3);
      s += '<rect x="-170" y="-56" width="340" height="118" rx="5" fill="#1d6b45" stroke="#0f3d27"/>';
      for (i = 0; i < 16; i++) s += '<circle cx="' + (-150 + 20 * i) + '" cy="-48" r="3.5" fill="#d9c27a" stroke="#8a7426"/><text x="' + (-150 + 20 * i) + '" y="-36" text-anchor="middle" font-size="6.5" fill="#e8f5ec">' + PINS[i] + '</text>';
      s += '<circle cx="-160" cy="52" r="4" fill="#f4f4f4" stroke="#0f3d27"/><circle cx="160" cy="52" r="4" fill="#f4f4f4" stroke="#0f3d27"/>';
      s += '<rect x="-154" y="-30" width="308" height="80" rx="3" fill="#15171a"/>';
      var mix = function (a, b) { return Math.round(a + (b - a) * back); };
      s += '<rect x="-148" y="-24" width="296" height="68" rx="2" fill="rgb(' + mix(88, 196) + ',' + mix(104, 226) + ',' + mix(52, 74) + ')"/>';
      if (!on) return s;
      var ink = (0.12 + 0.82 * r.contrast).toFixed(2), d = '', cell = '';
      for (var row = 0; row < 2; row++) for (var col = 0; col < 16; col++) {
        var x0 = -143 + col * 18, y0 = -19 + row * 31, g = r.on ? glyph(r.rows[row][col], r.cg) : [0, 0, 0, 0, 0, 0, 0, 0], cu = r.on && r.cursor && r.cursor.row === row && r.cursor.col === col ? r.cursor : null;
        cell += 'M' + x0 + ',' + y0 + 'h15v24h-15z';
        if (cu && cu.line) g = g.slice(0, 7).concat([31]);
        if (cu && cu.block && r.blink) g = [31, 31, 31, 31, 31, 31, 31, 31];
        for (var y = 0; y < 8; y++) for (var x = 0; x < 5; x++) if (g[y] >> (4 - x) & 1) d += 'M' + (x0 + x * 3) + ',' + (y0 + y * 3) + 'h2.6v2.6h-2.6z';
      }
      s += '<path d="' + cell + '" fill="#14220e" fill-opacity="' + (0.05 + 0.05 * r.contrast).toFixed(2) + '"/>';
      if (d) s += '<path d="' + d + '" fill="#14220e" fill-opacity="' + ink + '"/>';
      return s;
    }
  };
  // A logic chip in a 14-pin package: pins 1 to 7 along the bottom from the left, 8 to 14 back along the top.
  function pinRole(kind, n) {
    var c = root.Sim.CHIPS[kind] || root.Sim.CHIPS['7400'], role = n === 7 ? 'ground' : n === 14 ? 'the supply, +5 V' : '';
    c.gates.forEach(function (g, i) { var k = g.indexOf(n); if (k < 0) return; role = k === g.length - 1 ? 'output of gate ' + (i + 1) : 'input ' + (g.length === 2 ? '' : 'AB'[k] + ' ') + 'of gate ' + (i + 1); });
    return 'Pin ' + n + ': ' + role;
  }
  Parts.chip = {
    name: 'Logic chip', prefix: 'U', box: [-40, -13, 40, 23], defaults: { kind: '7400' }, termR: 4.5,
    terms: (function () { var t = {}; for (var n = 1; n <= 14; n++) (function (n) { t['p' + n] = { x: n <= 7 ? -30 + 10 * (n - 1) : 30 - 10 * (n - 8), y: n <= 7 ? 20 : -10, label: function (p) { return pinRole(p.props.kind, n); } }; })(n); return t; })(),
    draw: function (p) {
      var s = '', i, kind = root.Sim.CHIPS[p.props.kind] ? p.props.kind : '7400';
      for (i = 0; i < 7; i++) s += '<rect x="' + (-32 + 10 * i) + '" y="-10" width="4" height="7" fill="#c3c7cd"/><rect x="' + (-32 + 10 * i) + '" y="13" width="4" height="7" fill="#c3c7cd"/>';
      s += '<rect x="-37" y="-5" width="74" height="20" rx="2" fill="#26282c" stroke="#000"/><path d="M-37,2 A3,3 0 0 1 -37,8 Z" fill="#0c0d0e"/><circle cx="-31" cy="11" r="1.4" fill="#8a8f98"/>';
      s += '<text x="2" y="4" text-anchor="middle" font-size="6.5" font-weight="700" fill="#e6e8eb">74HC' + kind.slice(2) + '</text><text x="2" y="11.5" text-anchor="middle" font-size="5.5" fill="#aeb4bd">' + root.Sim.CHIPS[kind].name + '</text>';
      return s;
    }
  };
  var BBX = function (c) { return -150 + 10 * (c - 1); }, BBY = { a: -60, b: -50, c: -40, d: -30, e: -20, f: 10, g: 20, h: 30, i: 40, j: 50, tp: -100, tm: -90, bp: 80, bm: 90 };
  var RAIL = { tp: 'top + rail', tm: 'top − rail', bp: 'bottom + rail', bm: 'bottom − rail' };
  Parts.breadboard = {
    name: 'Breadboard', prefix: 'BB', box: [-166, -116, 156, 106], defaults: {}, termR: 4.5, board: true,
    terms: (function () {
      var t = {};
      root.Sim.BB_GROUPS.forEach(function (g) { g.forEach(function (n) { var m = /^([a-z]+)(\d+)$/.exec(n); t[n] = { x: BBX(+m[2]), y: BBY[m[1]], label: RAIL[m[1]] ? 'Hole in the ' + RAIL[m[1]] : 'Hole ' + m[1] + m[2] + ', joined to the other four in its column' }; }); });
      return t;
    })(),
    draw: function () {
      if (Parts.breadboard.cache) return Parts.breadboard.cache;
      var s = '<rect x="-166" y="-116" width="322" height="222" rx="6" fill="#f1ede1" stroke="#b9b29c"/><rect x="-160" y="-9" width="310" height="8" rx="2" fill="#dcd6c4"/>', d = '', t = Parts.breadboard.terms, c;
      s += line(-156, -109, 146, -109, '#d42a2a', 1.2) + line(-156, -81, 146, -81, '#2456d8', 1.2) + line(-156, 71, 146, 71, '#d42a2a', 1.2) + line(-156, 99, 146, 99, '#2456d8', 1.2);
      Object.keys(t).forEach(function (n) { d += 'M' + (t[n].x - 2.2) + ',' + (t[n].y - 2.2) + 'h4.4v4.4h-4.4z'; });
      s += '<path d="' + d + '" fill="#3b3d42"/>';
      for (c = 1; c <= 30; c += (c === 1 ? 4 : 5)) s += '<text x="' + BBX(c) + '" y="-66.5" text-anchor="middle" font-size="5.5" fill="#8a836d">' + c + '</text><text x="' + BBX(c) + '" y="61" text-anchor="middle" font-size="5.5" fill="#8a836d">' + c + '</text>';
      'abcdefghij'.split('').forEach(function (r) { s += '<text x="-160" y="' + (BBY[r] + 2) + '" text-anchor="middle" font-size="5.5" fill="#8a836d">' + r + '</text>'; });
      s += '<text x="-160" y="-98" text-anchor="middle" font-size="7" font-weight="700" fill="#d42a2a">+</text><text x="-160" y="-88" text-anchor="middle" font-size="7" font-weight="700" fill="#2456d8">−</text><text x="-160" y="82" text-anchor="middle" font-size="7" font-weight="700" fill="#d42a2a">+</text><text x="-160" y="92" text-anchor="middle" font-size="7" font-weight="700" fill="#2456d8">−</text>';
      return (Parts.breadboard.cache = s);
    }
  };
  function dip(n) {
    var X = function (i) { return 10 * i - 10 * (n / 2); }, terms = {}, i;
    for (i = 0; i < n; i++) { terms['a' + (i + 1)] = { x: X(i), y: -10, label: 'Switch ' + (i + 1) + ', upper pin' }; }
    for (i = 0; i < n; i++) { terms['b' + (i + 1)] = { x: X(i), y: 20, label: 'Switch ' + (i + 1) + ', lower pin' }; }
    return {
      name: 'DIP switch, ' + n, prefix: 'SW', box: [X(0) - 8, -13, X(n - 1) + 8, 23], defaults: { on: new Array(n).fill(0) }, termR: 4.5, terms: terms,
      draw: function (p) {
        var s = '', on = p.props.on || [];
        for (i = 0; i < n; i++) s += '<rect x="' + (X(i) - 2) + '" y="-10" width="4" height="7" fill="#c3c7cd"/><rect x="' + (X(i) - 2) + '" y="13" width="4" height="7" fill="#c3c7cd"/>';
        s += '<rect x="' + (X(0) - 7) + '" y="-5" width="' + (X(n - 1) - X(0) + 14) + '" height="20" rx="2" fill="#c0392b" stroke="#7a1f17"/>';
        for (i = 0; i < n; i++) s += '<g data-act="sw:' + i + '" class="act"><title>Switch ' + (i + 1) + ': ' + (on[i] ? 'on' : 'off') + '</title><rect x="' + (X(i) - 5) + '" y="-5" width="10" height="20" fill="transparent"/>' +
          '<rect x="' + (X(i) - 2.8) + '" y="-2.5" width="5.6" height="15" rx="1" fill="#6d1b14"/><rect x="' + (X(i) - 2.8) + '" y="' + (on[i] ? -2.5 : 6) + '" width="5.6" height="6.5" rx="1" fill="#fafafa" stroke="#888" stroke-width="0.5"/></g>';
        s += '<text x="' + (X(0) - 5.5) + '" y="-0.5" text-anchor="middle" font-size="3.4" fill="#fff">ON</text>';
        return s;
      }
    };
  }
  Parts.dip4 = dip(4); Parts.dip8 = dip(8);
  var SEG_SHAPE = { a: '-10,-26 10,-26 13,-23 10,-20 -10,-20 -13,-23', g: '-10,-3 10,-3 13,0 10,3 -10,3 -13,0', d: '-10,20 10,20 13,23 10,26 -10,26 -13,23',
    f: '-14,-22 -11,-19 -11,-4 -14,-1 -17,-4 -17,-19', b: '14,-22 17,-19 17,-4 14,-1 11,-4 11,-19', e: '-14,1 -11,4 -11,19 -14,22 -17,19 -17,4', c: '14,1 17,4 17,19 14,22 11,19 11,4' };
  Parts.seg7 = {
    name: 'Seven-segment display', prefix: 'DS', box: [-26, -38, 26, 38], defaults: { common: 'cathode' }, termR: 4.5,
    terms: (function () {
      var t = {}, top = ['g', 'f', 'com1', 'a', 'b'], bot = ['e', 'd', 'com2', 'c', 'dp'];
      var lab = function (n) { return n.indexOf('com') === 0 ? function (p) { return 'Common ' + (p.props.common === 'anode' ? 'anode (to +)' : 'cathode (to −)'); } : n === 'dp' ? 'The decimal point' : 'Segment ' + n; };
      top.forEach(function (n, i) { t[n] = { x: -20 + 10 * i, y: -30, label: lab(n) }; }); bot.forEach(function (n, i) { t[n] = { x: -20 + 10 * i, y: 30, label: lab(n) }; });
      return t;
    })(),
    draw: function (p, r) {
      var s = '<rect x="-26" y="-38" width="52" height="76" rx="3" fill="#d3d7dc" stroke="#8d939b"/><rect x="-23" y="-33.5" width="46" height="67" rx="2" fill="#26292e"/>', i, seg = r && r.seg ? r.seg : {}, glow = '';
      for (i = 0; i < 5; i++) s += '<circle cx="' + (-20 + 10 * i) + '" cy="-30" r="2" fill="#9aa0a8"/><circle cx="' + (-20 + 10 * i) + '" cy="30" r="2" fill="#9aa0a8"/>';
      s += '<g transform="translate(-3,0) skewX(-6)">';
      Object.keys(SEG_SHAPE).forEach(function (n) {
        var b = seg[n] || 0; s += '<polygon points="' + SEG_SHAPE[n] + '" fill="' + (b > 0.02 ? 'rgb(' + Math.round(140 + 115 * b) + ',' + Math.round(60 + 70 * b) + ',' + Math.round(55 + 60 * b) + ')' : '#3d4148') + '"/>';
        if (b > 0.02) glow += '<polygon points="' + SEG_SHAPE[n] + '" fill="#ff7a6b" opacity="' + (0.7 * b).toFixed(2) + '"/>';
      });
      s += '</g><circle cx="20" cy="23" r="2.6" fill="' + ((seg.dp || 0) > 0.02 ? 'rgb(' + Math.round(140 + 115 * seg.dp) + ',' + Math.round(60 + 70 * seg.dp) + ',' + Math.round(55 + 60 * seg.dp) + ')' : '#3d4148') + '"/>';
      if (glow) s += '<g transform="translate(-3,0) skewX(-6)" filter="url(#blur)" pointer-events="none">' + glow + '</g>';
      if (r && r.burnt) s += burst(0, -44, 'Too much current: put a resistor in series with every segment');
      return s;
    }
  };
  Parts.pot = {
    name: 'Potentiometer', prefix: 'RV', box: [-22, -22, 22, 40], defaults: { ohms: 10000, pos: 0.5 },
    terms: { t1: { x: -20, y: 40, label: 'Terminal 1, one end of the track' }, wiper: { x: 0, y: 40, label: 'Wiper, the sliding contact' }, t2: { x: 20, y: 40, label: 'Terminal 2, the other end of the track' } },
    draw: function (p, r) {
      var a = -135 + 270 * Math.max(0, Math.min(1, +p.props.pos || 0)), s = line(-20, 18, -20, 40) + line(0, 18, 0, 40) + line(20, 18, 20, 40);
      s += '<rect x="-22" y="-22" width="44" height="42" rx="4" fill="#2b62b8" stroke="#173a73"/><circle cx="0" cy="-1" r="16" fill="#e9ecef" stroke="#868e96"/>';
      s += '<path d="M-11.3,10.3 A16,16 0 1 1 11.3,10.3" fill="none" stroke="#adb5bd" stroke-width="1" transform="translate(0,-1) scale(1.18) translate(0,0)"/>';
      s += '<g transform="translate(0,-1) rotate(' + a.toFixed(1) + ')"><circle r="11" fill="#f8f9fa" stroke="#495057"/><rect x="-1.6" y="-11" width="3.2" height="11" rx="1.2" fill="#d42a2a"/></g>';
      if (r && r.burnt) s += burst(0, -28, 'Too much power for this potentiometer');
      return s;
    }
  };
  Parts.buzzer = {
    name: 'Buzzer', prefix: 'BZ', box: [-22, -22, 22, 30], defaults: {},
    terms: { minus: { x: -10, y: 30, label: 'Negative (−)' }, plus: { x: 10, y: 30, label: 'Positive (+)' } },
    draw: function (p, r) {
      var s = line(-10, 12, -10, 30) + line(10, 12, 10, 30), on = r && r.sound > 0;
      if (on) s += '<g fill="none" stroke="#e8590c" stroke-width="2" stroke-linecap="round" opacity="' + (0.4 + 0.6 * r.sound).toFixed(2) + '"><path d="M22,-14 A24,24 0 0 1 22,10"/><path d="M28,-20 A32,32 0 0 1 28,16"/><path d="M-22,-14 A24,24 0 0 0 -22,10"/><path d="M-28,-20 A32,32 0 0 0 -28,16"/></g>';
      s += '<circle cx="0" cy="-2" r="20" fill="#1f2125" stroke="#000"/><circle cx="0" cy="-2" r="15" fill="none" stroke="#3b3f46" stroke-width="1.5"/><circle cx="0" cy="-2" r="3.5" fill="#000"/>';
      s += '<text x="11" y="-10" text-anchor="middle" font-size="9" font-weight="700" fill="#e9ecef">+</text>';
      if (r && r.burnt) s += burst(0, -28, 'Too much voltage for this buzzer');
      return s;
    }
  };
  // The oscilloscope. Its screen is 10 divisions across and 8 down, 26 units to a division; the
  // zero of channel 1 is the line 4.5 divisions down and the zero of channel 2 the line at 7.5,
  // so that two signals of a few volts do not lie on top of one another.
  var SC = { x0: -130, y0: -112, d: 26, w: 260, h: 208 }, Z1 = SC.y0 + 4.5 * SC.d, Z2 = SC.y0 + 7.5 * SC.d;
  var CH1 = '#ffd43b', CH2 = '#4dd6e8';
  function scTime(s) { return s >= 1 ? s + ' s' : root.Sim.fmt(s, 's'); }
  function trace(view, ch, zero, vdiv, colour) {
    var a = view[ch], d = '', i, x, y, top = SC.y0 - 4, bot = SC.y0 + SC.h + 4, span = view.t1 - view.t0 || 1;
    for (i = 0; i < a.length; i += 2) {
      x = SC.x0 + (a[i] - view.t0) / span * SC.w;
      y = zero - a[i + 1] / vdiv * SC.d;
      if (y < top) y = top; else if (y > bot) y = bot;                  // a trace that runs off the screen is clipped, as on a real scope
      d += (i ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1);
    }
    return d ? '<path d="' + d + '" fill="none" stroke="' + colour + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' : '';
  }
  Parts.scope = {
    name: 'Oscilloscope', prefix: 'SC', box: [-160, -150, 160, 142], defaults: { tdiv: 1e-6, vdiv: 2, level: 2.5, src: '1', edge: 'rise', hold: 0 },
    terms: { ch1: { x: -60, y: -150, label: 'Channel 1, the yellow trace' }, ch2: { x: 0, y: -150, label: 'Channel 2, the blue trace' }, gnd: { x: 60, y: -150, label: 'The ground clip: both channels are measured against it' } },
    draw: function (p, r, run) {
      var tdiv = +p.props.tdiv || 1e-6, vdiv = +p.props.vdiv || 2, hold = !!(+p.props.hold), i, s = '';
      var mono = ' font-family="ui-monospace,Menlo,Consolas,monospace"', read = function (x, y, c, t, a) {
        return '<text x="' + x + '" y="' + y + '"' + (a ? ' text-anchor="' + a + '"' : '') + ' font-size="10"' + mono + ' fill="' + c + '">' + t + '</text>'; };
      s += line(-60, -150, -60, -140, CH1, 4) + line(0, -150, 0, -140, CH2, 4) + line(60, -150, 60, -140, '#222', 4);
      s += '<rect x="-160" y="-144" width="320" height="286" rx="8" fill="#d9dde3" stroke="#8d939b"/>';
      s += '<rect x="-146" y="-136" width="292" height="252" rx="5" fill="#1b2026"/>';
      s += '<text x="-60" y="-127" text-anchor="middle" font-size="8" fill="' + CH1 + '">1</text><text x="0" y="-127" text-anchor="middle" font-size="8" fill="' + CH2 + '">2</text><text x="60" y="-127" text-anchor="middle" font-size="8" fill="#aeb4bd">⏚</text>';
      s += '<rect x="' + SC.x0 + '" y="' + SC.y0 + '" width="' + SC.w + '" height="' + SC.h + '" fill="#0b1410"/>';
      var grid = '';
      for (i = 1; i < 10; i++) grid += 'M' + (SC.x0 + i * SC.d) + ',' + SC.y0 + 'v' + SC.h;
      for (i = 1; i < 8; i++) grid += 'M' + SC.x0 + ',' + (SC.y0 + i * SC.d) + 'h' + SC.w;
      s += '<path d="' + grid + '" stroke="#2e4a3c" stroke-width="0.6" fill="none"/>';
      s += '<path d="M' + SC.x0 + ',' + Z1 + 'h' + SC.w + 'M' + SC.x0 + ',' + Z2 + 'h' + SC.w + '" stroke="#3f6a55" stroke-width="0.9" stroke-dasharray="3 3"/>';
      s += '<text x="' + (SC.x0 + 3) + '" y="' + (Z1 - 3) + '" font-size="8" fill="' + CH1 + '">1</text><text x="' + (SC.x0 + 3) + '" y="' + (Z2 - 3) + '" font-size="8" fill="' + CH2 + '">2</text>';
      var view = run && r && r.buf ? root.Sim.scopeView(r.buf, p.props) : null;
      if (view) {
        s += '<clipPath id="scopeclip' + (p.id || 'g') + '"><rect x="' + SC.x0 + '" y="' + SC.y0 + '" width="' + SC.w + '" height="' + SC.h + '"/></clipPath>';
        s += '<g clip-path="url(#scopeclip' + (p.id || 'g') + ')">';
        if (view.trig !== null) s += '<path d="M0,' + SC.y0 + 'v' + SC.h + '" stroke="#5d7f6d" stroke-width="0.8" stroke-dasharray="2 4"/>';
        s += trace(view, 'b', Z2, vdiv, CH2) + trace(view, 'a', Z1, vdiv, CH1);
        s += '</g>';
        var ly = (p.props.src === '2' ? Z2 : Z1) - (+p.props.level || 0) / vdiv * SC.d;
        ly = Math.max(SC.y0 + 2, Math.min(SC.y0 + SC.h - 2, ly));
        s += '<path d="M' + (SC.x0 + SC.w) + ',' + ly + 'l7,-4v8z" fill="#ff8c42"/>';     // the level at which the sweep is triggered
      }
      s += read(SC.x0, -118, '#9fb3a8', scTime(tdiv) + '/div');
      s += read(SC.x0 + 78, -118, '#9fb3a8', vdiv + ' V/div');
      if (run && r) {
        s += read(SC.x0 + 150, -118, CH1, '1: ' + r.v1.toFixed(2) + ' V') + read(SC.x0 + 212, -118, CH2, '2: ' + r.v2.toFixed(2) + ' V');
        if (view && view.freq) s += read(SC.x0 + SC.w - 3, SC.y0 + 12, '#7fa38f', root.Sim.fmt(view.freq, 'Hz'), 'end');
        if (view && view.trig === null) s += read(SC.x0 + 4, SC.y0 + 12, '#7fa38f', 'no trigger');
        if (hold) s += read(SC.x0 + 4, SC.y0 + SC.h - 5, '#ffd43b', 'held');
      }
      [['time:-1', -128, 'Slower sweep', '◂'], ['time:1', -106, 'Faster sweep', '▸'],
       ['volts:-1', -50, 'Fewer volts to a division', '◂'], ['volts:1', -28, 'More volts to a division', '▸']].forEach(function (b) {
        s += '<g data-act="' + b[0] + '" class="act"><title>' + b[2] + '</title><rect x="' + b[1] + '" y="104" width="20" height="17" rx="3" fill="#868e96" stroke="#111"/>' +
             '<text x="' + (b[1] + 10) + '" y="117" text-anchor="middle" font-size="11" font-weight="700" fill="#111">' + b[3] + '</text></g>';
      });
      s += '<text x="-107" y="134" text-anchor="middle" font-size="8" fill="#495057">TIME</text><text x="-29" y="134" text-anchor="middle" font-size="8" fill="#495057">VOLTS</text>';
      s += '<g data-act="hold" class="act"><title>' + (hold ? 'Take new pictures again' : 'Freeze the picture on the screen') + '</title><rect x="20" y="104" width="52" height="17" rx="3" fill="' + (hold ? '#ffd43b' : '#868e96') + '" stroke="#111"/>' +
           '<text x="46" y="117" text-anchor="middle" font-size="9" font-weight="700" fill="#111">' + (hold ? 'HOLD' : 'RUN') + '</text></g>';
      return s;
    }
  };
  // The signal generator. Its face has the frequency, three waves to choose from and two buttons
  // that step the frequency through 1, 2, 5, 10 and so on.
  function waveGlyph(kind, c, w) {
    var d = kind === 'sine' ? 'M-7,3 C-5,-5 -2,-5 0,0 C2,5 5,5 7,-3'
          : kind === 'triangle' ? 'M-7,3 L-3.5,-3 L0,3 L3.5,-3 L7,3'
          : 'M-7,3 V-3 H0 V3 H7 V-3';
    return '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="' + (w || 1.6) + '" stroke-linejoin="round" stroke-linecap="round"/>';
  }
  Parts.gen = {
    name: 'Signal generator', prefix: 'G', box: [-70, -50, 70, 50], defaults: { wave: 'square', freq: 1000, lo: 0, hi: 5, duty: 50 },
    terms: { gnd: { x: -20, y: 50, label: 'The ground terminal (−)' }, out: { x: 20, y: 50, label: 'The output (+), behind 50 Ω' } },
    draw: function (p) {
      var wave = p.props.wave || 'square', s = '';
      s += line(-20, 34, -20, 50, '#222', 4) + line(20, 34, 20, 50, '#c62828', 4);
      s += '<rect x="-70" y="-50" width="140" height="84" rx="5" fill="#e9ecef" stroke="#868e96"/>';
      s += '<rect x="-62" y="-44" width="124" height="24" rx="2" fill="#16241b"/>';
      s += '<g transform="translate(-48,-32)">' + waveGlyph(wave, '#69f08c') + '</g>';
      s += '<text x="58" y="-26" text-anchor="end" font-size="14" font-family="ui-monospace,Menlo,Consolas,monospace" fill="#69f08c">' + root.Sim.fmt(+p.props.freq || 0, 'Hz') + '</text>';
      ['square', 'sine', 'triangle'].forEach(function (k, i) {
        var x = -62 + 20 * i, on = k === wave;
        s += '<g data-act="wave:' + k + '" class="act"><title>A ' + k + ' wave</title><rect x="' + x + '" y="-12" width="18" height="18" rx="3" fill="' + (on ? '#ffd43b' : '#adb5bd') + '" stroke="#111"/>' +
             '<g transform="translate(' + (x + 9) + ',-3) scale(0.85)">' + waveGlyph(k, '#111', 1.8) + '</g></g>';
      });
      [['freq:-1', 10, 'Lower frequency', '◂'], ['freq:1', 34, 'Higher frequency', '▸']].forEach(function (b) {
        s += '<g data-act="' + b[0] + '" class="act"><title>' + b[2] + '</title><rect x="' + b[1] + '" y="-12" width="20" height="18" rx="3" fill="#adb5bd" stroke="#111"/>' +
             '<text x="' + (b[1] + 10) + '" y="2" text-anchor="middle" font-size="11" font-weight="700" fill="#111">' + b[3] + '</text></g>';
      });
      s += '<text x="-20" y="28" text-anchor="middle" font-size="8" fill="#495057">⏚</text><text x="20" y="28" text-anchor="middle" font-size="8" fill="#495057">OUT</text>';
      s += '<text x="-44" y="22" text-anchor="middle" font-size="7" fill="#868e96">' + (+p.props.lo || 0) + ' to ' + (p.props.hi === undefined ? 5 : +p.props.hi) + ' V</text>';
      return s;
    }
  };
  Parts.order = ['coin', 'batt9', 'supply', 'gen', 'resistor', 'pot', 'capacitor', 'led', 'bulb', 'buzzer', 'button', 'slide', 'nmos', 'pmos', 'dip4', 'dip8', 'meter', 'scope', 'seg7', 'lcd', 'label', 'breadboard', 'chip:7400', 'chip:7402', 'chip:7404', 'chip:7408', 'chip:7432', 'chip:7486'];
  if (typeof module !== 'undefined' && module.exports) module.exports = Parts; else root.Parts = Parts;
})(this);
