# The circuit bench

A circuit simulator that runs in the browser with no build step: `sim.js` solves the circuit,
`parts.js` draws the parts and says where their terminals are, `app.js` is the editor, and
`font.js` holds the character shapes of the display. Open `index.html`.

## How the circuit is solved

Nodal analysis. Wires merge terminals into nodes, every part is made of conductances, current
sources and diodes, and the unknowns are the node voltages; diodes and transistors are solved by
Newton's method. Time moves in steps, and over a step of *h* seconds a capacitor of *C* farads
behaves as a conductance *C*/*h* beside a current source that remembers its voltage (backward
Euler). `Sim.step(doc, rt, state, h)` does one step and gives back what every part shows.

When the circuit is touched while it runs, it is solved again for that instant without the clock
moving on. A capacitor then holds its voltage as it would for the first nanosecond: firmly against
a resistor, but not against a switch that shorts it, which in a real circuit would give a spike of
current far too short to matter.

## The gate of a transistor

The MOSFETs have capacitance between the gate and the source (40 pF) and between the gate and the
drain (10 pF), the 50 pF or so of input capacitance of a small MOSFET such as the 2N7000. Driven
from a switch the gate fills at once, as on a real one; driven through a resistor it fills slowly,
and the transistor switches only when the gate passes the threshold of 1.5 V. Through 10 kΩ that
takes a few hundred nanoseconds, and the scope shows the gate stalling near the threshold while the
drain swings (the Miller effect, which makes turning off slower than turning on). From the 50 Ω of
the signal generator, a CMOS inverter answers in about 5 ns.

## The delay of a logic gate

A gate does not answer at once. Each chip carries the typical propagation delay of its Texas
Instruments datasheet at 4.5 V and 25 °C: 9 ns for the 74HC00, 74HC02 and 74HC04, 10 ns for the
74HC08 and 74HC32, 12 ns for the 74HC86. When a gate's inputs change, the new output is put into a
queue to happen one delay later; the simulator never steps over the moment at which it comes due.

Every change travels, however short it is, so a pulse narrower than the delay comes out of the gate
just as narrow. That is what lets the bench show a glitch: with a 74HC04 and a 74HC32 wired as
*Y* = *A* + NOT *A*, *Y* dips for 9 ns, exactly as the timing diagram in the book's chapter on the
timing of combinational circuits draws it.

Output resistance is 75 Ω, so with the 50 pF of the datasheet the edge takes the 8 ns of transition
time that the datasheet states; drive more capacitance and the edge is slower, as on a real chip.

**When the supply comes up** the gates do not all come to life at the same instant. Each one begins
to watch its inputs a little after the one before it, 1.5 delays apart, so that only one change at
a time sets off round a loop. Without that, two perfectly alike gates of a latch would answer each
other for ever and never settle, and a ring of inverters would run at the wrong harmonic. The
editor plays this waking out before the clock starts, so that at time zero the circuit is already
alive; after it, every change takes exactly the delay of the datasheet.

What the model does not have is the amplitude of a real gate: a pulse too narrow for the output to
reach the other rail would come out small or not at all in a real chip, and here it comes out in
full.

## The oscilloscope

Two channels and a ground clip; each input is 1 MΩ to the clip, so it hardly disturbs the circuit.
The screen is 10 divisions across and 8 down, channel 1 resting on the line 4.5 divisions down and
channel 2 on the line at 7.5, so that two signals of a few volts do not lie on top of one another.

The sweep starts where the chosen channel last crossed the trigger level in the chosen direction,
and that moment is put in the middle of the screen, so that what led up to it can be seen too. If
no crossing is far enough back, the screen shows the last samples taken and says *no trigger*. The
frequency in the corner is measured from the crossings. **HOLD** stops the scope taking new
pictures; the circuit goes on running.

While a scope is on the workplane the simulation slows down: whatever its screen holds, a hundred
nanoseconds or ten seconds, the sweep crosses it in about a second of real time, and the simulator
takes 25 steps to a division. The status line says by how much time has been slowed.

## The signal generator

A square, sine or triangular wave between a low and a high level, 1 Hz to 10 MHz in steps of 1, 2
and 5, with 50 Ω of output resistance as a real generator has. The simulator lands a step exactly
on each edge of a square wave.

## Trying it without a browser

`sim.js` is a plain CommonJS module as well, so a circuit can be built and stepped from Node:

```js
const Sim = require('./sim.js');
const doc = { parts: [...], wires: [...] };          // the same shape the editor saves
const st = Sim.newState();
let r = Sim.step(doc, {}, st, 0);
while (st.t < 1e-6) {
  let h = 1e-10;
  if (r.next > st.t && r.next - st.t < h) h = r.next - st.t;   // stop where a gate changes
  r = Sim.step(doc, {}, st, h);
  console.log(st.t, r.voltage('u1', 'p2'));
}
```

`r.next` is the time of the next change a gate or a generator has waiting, and `Sim.scopeView`
works out what a scope would show from the samples it has taken.
