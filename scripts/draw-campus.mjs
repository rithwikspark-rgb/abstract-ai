// Original pen-and-ink campus illustration. Rebuild with node scripts/draw-campus.mjs.
import { writeFileSync } from 'node:fs';
let seed = 71;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
const use = (id, x, y, s = 1) => `<use href="#${id}" transform="translate(${x} ${y}) scale(${s})"/>`;
const ink = '#29345a',
  mid = '#838abe',
  light = '#dcdef2',
  paper = '#fcfbff';
function tree(id, w, h, shade) {
  const fill = shade ? '#9199c8' : '#c0c6e4';
  let patches = '';
  for (let i = 0; i < 80; i++) {
    let a = rnd() * Math.PI * 2,
      r = Math.sqrt(rnd()) * 0.85;
    let x = Math.cos(a) * r * w,
      y = Math.sin(a) * r * h;
    const radius = Math.round(w * (0.1 + rnd() * 0.25));
    patches += `<circle cx="${Math.round(x)}" cy="${Math.round(y)}" r="${radius}" fill="${x + rnd() * w > 0.85 * w || y > h * 0.35 ? (shade ? ink : mid) : rnd() > 0.5 ? fill : light}" stroke="none"/>`;
  }
  return `<g id="${id}"><path d="M0 0v-${h + 26}" stroke-width="3"/> <g transform="translate(0 -${h + 14})">
 ${patches}
 <path d="M0 ${h + 6}V-${Math.round(h * 0.55)}m0 ${Math.round(h * 0.85)}l-${w * 0.62} -${h * 0.7}m${w * 0.62} ${h * 0.9}l${w * 0.65} -${h * 0.7}" stroke-width="1.65" fill="none"/>
 ${seq(38, () => `<path stroke="${rnd() > 0.3 ? ink : paper}" d="M${Math.round((rnd() - 0.5) * w * 1.6)} ${Math.round((rnd() - 0.5) * h * 1.6)}q2-3 4-1t3-2" fill="none" stroke-width=".85"/>`)}
 </g></g>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240" viewBox="0 0 640 240" fill="none">
<defs>
 <pattern id="hatch" patternUnits="userSpaceOnUse" width="4" height="4"><path d="M-1 1 1-1M0 4 4 0M3 5 5 3" stroke="${mid}" stroke-width=".86"/></pattern>
 <pattern id="shingle" patternUnits="userSpaceOnUse" width="5" height="4"><path d="M0 0h5M1 0v2" stroke="${ink}" stroke-width=".87"/></pattern>
 <pattern id="dots" patternUnits="userSpaceOnUse" width="5" height="5"><circle fill="${mid}" cx="1" cy="1" r=".9"/></pattern>
 <g id="window"><path d="M-6 0v-17a6 6 0 1 1 12 0V0Z" fill="${ink}"/><path d="M-3 0v-17a3 3 0 1 1 6 0V0M0-21V0M-5-13H5M-5-7H5" stroke="${light}" stroke-width=".85"/><path d="M-8 1H8M-8-15a8 8 0 1 1 16 0" stroke-width="1.4"/></g>
 <g id="column"><path d="M-4 0v-42H4V0Z" fill="${paper}"/><path d="M1 0v-42h3V0" fill="url(#hatch)"/><path d="M-1-1v-40M2-1v-40M-5-39H5" stroke-width=".7"/><path d="M-6-42H6v-4H-6ZM-6 0H6v-4H-6Z" fill="${light}"/></g>
 <g id="wing">
   <path d="M0-50 18-68H157L163-50Z" fill="${mid}"/><path d="M0-50 18-68H157L163-50Z" fill="url(#shingle)"/>
   <path d="M4 0v-52h157V0" fill="${paper}"/><path d="M3-48h158v5H3Z" fill="url(#hatch)"/>
   <path d="M-1-51h162v-4H-1ZM4-7h157v5H4Z" fill="${light}"/>
   ${seq(7, (i) => use('window', 15 + i * 22, -12))}
   ${seq(6, (i) => `<path d="M${26 + i * 22} -10v-32m-3 0h6" stroke-width="1.5"/>`)}
   <g transform="translate(57)">
    <path d="M-28 0V-72H28V0Z" fill="${light}"/><path d="M-23 0V-63H23V0Z" fill="${paper}"/>
    <path d="M-32-72l32-16 32 16Z" fill="${paper}"/><path d="M-21-74 0-84 21-74Z" fill="url(#hatch)"/>
    <path d="M-31-69h62v4h-62ZM-30-7h60v6h-60Z" fill="${mid}"/>
    ${use('window', 0, -13, 1.6)}${use('column', -17, -8, 1.17)}${use('column', 17, -8, 1.17)}
   </g>
 </g>
 <g id="cypress"><path d="M0 0v-18" stroke-width="3"/><path d="M0-10C-12-10-13-43-1-91 8-70 15-10 0-10" fill="#6675a7"/><path d="M0-11V-78L-8-25Z" fill="${light}" stroke="none"/><path d="M0-5V-67M0-22l6-11m-6-3-4-9m4-2 3-9" stroke-width="1.3"/></g>
 ${tree('elm', 25, 24, true)}${tree('oak', 35, 32, false)}
 <g id="bird" stroke-width="2.2"><path d="M0 0q9 0 11 6 3-7 11-9"/></g>
 <g id="cloud" fill="${paper}" stroke="${mid}"><path d="M0 0h97q-1-9-14-8-5-15-21-11-5-21-24-12-7 3-7 15-13-6-18 8Q2-9 0 0"/><path d="M10 4h66M23 8h19m6 0h21M36-20q0-9 11-10"/></g>
</defs>
<g stroke="${ink}" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5">
 <circle cx="393" cy="115" r="89" fill="#ffdfa0" stroke="none"/>
 <circle cx="393" cy="115" r="96" stroke="#dba759" stroke-width="1" stroke-dasharray="1 6"/>
 <path d="M60 194Q145 90 239 160T444 144Q550 110 597 198" fill="url(#dots)" stroke="none"/>
 ${use('cloud', 108, 112, 0.89)}${use('cloud', 444, 99, 0.84)}${use('cloud', 514, 132, 0.43)}${use('cloud', 225, 65, 0.46)}
 <path d="M75 125h45m8 0h18m315-11h55m-17-6h49M173 73h45m-28-6h12" stroke="${mid}"/>
 ${use('bird', 184, 55, 0.72)}${use('bird', 209, 32, 1.03)}${use('bird', 239, 45, 0.5)}
 ${use('bird', 482, 56, 0.7)}${use('bird', 504, 44, 0.46)}
 ${seq(46, () => `<circle cx="${Math.floor(80 + rnd() * 490)}" cy="${Math.floor(32 + rnd() * 114)}" r="${rnd() > 0.65 ? 1.3 : 0.75}" fill="${mid}" stroke="none"/>`)}
 <path d="M72 211h506M133 221h116m155 0h114M105 216h39m370 0h35" stroke-width="1.5"/>
 <g transform="translate(320 210)" stroke-width="1.6">
  ${use('wing', -201, 0)}<g transform="scale(-1 1)">${use('wing', -201, 0)}</g>
  <path d="M-39-90v-50h78v50" fill="${paper}"/>
  <path d="M-35-128H35v28H-35Z" fill="url(#hatch)"/>
  ${seq(5, (i) => use('window', -26 + i * 13, -104, 0.81))}
  <path d="M-42-136h84v5h-84ZM-41-103h82v7h-82Z" fill="${light}"/>
  <path d="M0-196v15m-6 2h12v9H-6Z" fill="${paper}"/>
  <circle cy="-196" r="2.4" fill="${ink}"/>
  <path d="M-37-137Q-35-169 0-175Q35-169 37-137Z" fill="${light}"/>
  <path d="M0-175Q35-169 37-137H0Z" fill="url(#hatch)"/>
  ${seq(7, (i) => `<path d="M0-175Q${(i - 3) * 9} -166 ${(i - 3) * 10} -137"/>`)}
  <path d="M-39-139h78v4h-78ZM-6-173h12v3H-6Z" fill="${ink}"/>
  <path d="M-56 0V-75H56V0Z" fill="${paper}"/>
  <path d="M-55-8v-55H55v55Z" fill="url(#hatch)"/>
  ${seq(5, (i) => use('window', -39 + i * 19.5, -16, 1.2))}
  <path d="M-9-8v-31a9 9 0 0 1 18 0v31Z" fill="${ink}"/><path d="M0-48v39m-9-29H9" stroke="${light}"/>
  ${seq(6, (i) => use('column', -50 + i * 20, -10, 1.1))}
  <path d="M-65-70 0-105l65 35Z" fill="${paper}" stroke-width="2.5"/>
  <path d="M-50-74 0-100 50-74Z" fill="url(#hatch)"/>
  <circle cy="-85" r="9" fill="${paper}"/><path d="M0-91v6l4 2" stroke-width="1.7"/>
  <path d="M-63-69H63v5H-63ZM-60-62H60v3H-60Z" fill="${light}"/>
  ${seq(4, (i) => `<path d="M-${58 + i * 4} ${-10 + i * 4}h${116 + i * 8}v4h-${116 + i * 8}Z" fill="${paper}"/>`)}
 </g>
 ${use('cypress', 129, 210, 1.18)}${use('cypress', 113, 210, 0.8)}
 ${use('cypress', 511, 210, 1.13)}${use('cypress', 532, 210, 1.31)}
 ${use('oak', 82, 211, 0.9)}${use('elm', 116, 210, 0.77)}${use('oak', 575, 210, 0.95)}${use('elm', 535, 211, 0.67)}
 ${use('elm', 145, 210, 0.54)}${use('elm', 234, 210, 0.46)}${use('elm', 399, 210, 0.4)}${use('elm', 498, 210, 0.48)}
 <path d="M38 211h199m163 0h202M247 224h142m-151 6h43m9 0h70m15 0h38" stroke-width="1.8"/>
</g>
</svg>`;
writeFileSync('public/campus.svg', svg);
