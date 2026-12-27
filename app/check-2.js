// Second launch: the lecture is still there, and open.
const x = [...document.querySelectorAll('#blocks .blk')], r = document.querySelector('header.bar').getBoundingClientRect();
const out = { title: document.querySelector('#dtitle').value, blocks: x.length, math: document.querySelectorAll('#blocks .katex').length, wide: document.documentElement.scrollWidth <= innerWidth, bar: [r.top, r.bottom], size: [innerWidth, innerHeight] };
if (window.Capacitor && r.top < 20) out.bar = 'FAILED: the top bar is under the clock'; // (every device in use has a status bar at least this tall)
return JSON.stringify(out);
