/* Logica della notifica di sessione, estratta da index.html. Nessun token, nessuna rete. */
const fs = require('fs');
const vm = require('vm');
const html = fs.readFileSync(require('path').join(__dirname, '../../index.html'), 'utf8');

function grab(name) {
  const start = html.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('missing ' + name);
  let i = html.indexOf('{', start);
  let depth = 0;
  for (; i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}') {
      depth--;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error('unclosed ' + name);
}

const src = grab('sessionSnapshot') + '\n' + grab('sleepDurationIt');
const ctx = { data: { workouts: [] }, selected: 'A', drafts: {} };
vm.createContext(ctx);
vm.runInContext(src + '\nthis.sessionSnapshot = sessionSnapshot; this.sleepDurationIt = sleepDurationIt;', ctx);

let failed = 0;
function check(name, ok) {
  if (!ok) { failed++; console.log('FAIL ' + name); }
  else console.log('PASS ' + name);
}

function ex(name, sets) {
  return { name: name, skipped: false, sets: sets };
}
function set(flags) {
  return Object.assign({ done: false, saved: false, queued: false }, flags);
}

ctx.drafts.A = [ex('Panca piana', [set({ done: true }), set({}), set({}), set({})])];
let s = ctx.sessionSnapshot();
check('next set after the first done', s.active && s.exercise === 'Panca piana' && s.set === 2 && s.of === 4 && s.save === false);

ctx.drafts.A = [ex('Panca piana', [set({ saved: true }), set({ saved: true }), set({ done: true }), set({ done: true })])];
s = ctx.sessionSnapshot();
check('all done but not saved asks to save', s.active && s.save === true && s.exercise === 'Panca piana');

ctx.drafts.A = [ex('Panca piana', [set({ saved: true }), set({ saved: true })])];
s = ctx.sessionSnapshot();
check('fully saved session is inactive', s.active === false);

ctx.drafts.A = [ex('Panca piana', [set({}), set({})])];
s = ctx.sessionSnapshot();
check('nothing started stays quiet', s.active === false);

ctx.drafts.A = [
  ex('Squat', [set({ done: true })]),
  { name: 'Salto', skipped: true, sets: [set({})] },
  ex('Panca piana', [set({}), set({}), set({})])
];
s = ctx.sessionSnapshot();
check('skips a skipped exercise', s.active && s.exercise === 'Panca piana' && s.set === 1 && s.of === 3);

check('duration matches the native sentence', ctx.sleepDurationIt(90) === '1 ora e 30 minuti' && ctx.sleepDurationIt(60) === '1 ora' && ctx.sleepDurationIt(7) === '7 minuti');

if (failed) process.exit(1);
