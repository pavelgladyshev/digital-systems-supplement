# Digital Systems from the Ground Up: companion material

The web page of the book is in `docs/` and is served at
https://pavelgladyshev.github.io/digital-systems-supplement/

- `docs/index.html`: the page
- `docs/sample-chapters.pdf`: the sample chapters (Chapters 1 and 19 between the book's covers), built in
  the book's repository by its `print/sample.sh` and copied here
- `docs/circuit-bench/`: the circuit simulator of the first chapters (plain JavaScript, no build step);
  open `docs/circuit-bench/index.html` in a browser to use it from a copy of this repository.
  A link that ends in `#example=` and the name of one of its examples, for instance
  `circuit-bench/#example=A%20CMOS%20inverter`, opens the simulator with that example.
  `sim.js` solves the circuit, `parts.js` draws the parts and `app.js` is the editor. The logic
  chips carry the propagation delays of their datasheets, and the oscilloscope and the signal
  generator make those few nanoseconds visible; `docs/circuit-bench/README.md` says how
- `docs/circuits/`: the circuits of the book, chapter by chapter: a list (`index.html`), the Logisim
  files, the same files as one ZIP archive, and the whole of Ríomhaire beag on one A3 sheet
  (`beag-harvard-a3.pdf`)

Everything in `docs/circuits/` is written by a script of the book's repository,
`tools/supplement/publish.py`, from the book's own folder of circuits and from its last build, so
that the chapter and figure numbers of the list are those of the book. Do not edit those files
here: change the book, build it, and run the script again.

Copyright (c) 2026 Pavel Gladyshev. All rights reserved.
