import { copyFileSync, readFileSync, renameSync, statSync } from 'node:fs';
// Vite emits dist/app.html (from the app.html entry); publish it as the self-contained game.
renameSync('dist/app.html', 'dist/index.html');
const html = readFileSync('dist/index.html', 'utf8');
const external = html.match(/<(script|link)[^>]+(src|href)=["'](?!data:)[^"']+["']/g);
if (external) { console.error('External references found:', external); process.exit(1); }
copyFileSync('dist/index.html', 'hexhaven-3d.html');
// Root index.html = the playable game, for GitHub Pages "Deploy from a branch".
copyFileSync('dist/index.html', 'index.html');
console.log(`hexhaven-3d.html + index.html written (${(statSync('hexhaven-3d.html').size / 1024).toFixed(0)} KiB, no external refs)`);
