import { copyFileSync, readFileSync, statSync } from 'node:fs';
const html = readFileSync('dist/index.html', 'utf8');
const external = html.match(/<(script|link)[^>]+(src|href)=["'](?!data:)[^"']+["']/g);
if (external) { console.error('External references found:', external); process.exit(1); }
copyFileSync('dist/index.html', 'hexhaven-3d.html');
console.log(`hexhaven-3d.html written (${(statSync('hexhaven-3d.html').size / 1024).toFixed(0)} KiB, no external refs)`);
