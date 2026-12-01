// Inlines the shared gamification engine (app-palestra-deploy/gamification.js) between the GM markers of index.html.
// Usage: node scripts/inline-gamification.js [path/to/gamification.js]
const fs = require('fs');
const path = require('path');
const src = process.argv[2] || path.join(__dirname, '..', '..', 'app-palestra-deploy', 'gamification.js');
const engine = fs.readFileSync(src, 'utf8');
const m = engine.match(/\/\*GM-START\*\/([\s\S]*?)\/\*GM-END\*\//);
if (!m) throw new Error('markers not found in engine');
const idxPath = path.join(__dirname, '..', 'index.html');
let html = fs.readFileSync(idxPath, 'utf8');
const re = /\/\*GM-START\*\/[\s\S]*?\/\*GM-END\*\//;
if (!re.test(html)) throw new Error('markers not found in index.html');
html = html.replace(re, () => '/*GM-START*/' + m[1] + '/*GM-END*/');
fs.writeFileSync(idxPath, html);
console.log('engine inlined', m[1].length, 'bytes');
