// Copies the website into www/ for the app, with what differs there: its own settings, fonts inside the app, room for the status bar, no tldraw.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, renameSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url)), SITE = join(HERE, '..'), OUT = join(HERE, 'www');
rmSync(OUT, { recursive: true, force: true }); mkdirSync(join(OUT, 'fonts'), { recursive: true });
for (const d of ['css', 'fonts', 'js', 'ep', 'pdfjs']) cpSync(join(SITE, d), join(OUT, d), { recursive: true });
cpSync(join(SITE, 'vendor'), join(OUT, 'vendor'), { recursive: true, filter: f => !/tldraw/.test(f) }); // (its key is for the website; the notebook's own pen draws here)
for (const f of ['index.html', 'icon-180.png', 'icon-192.png']) copyFileSync(join(SITE, f), join(OUT, f));
copyFileSync(join(HERE, 'config.js'), join(OUT, 'config.js'));

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const face = (pkg, base, name, weight, style, file) => [['latin-ext', EXT], ['latin', LATIN]].map(([set, range]) => {
  const f = base + '-' + set + '-' + file + '-' + style + '.woff2'; copyFileSync(join(HERE, 'node_modules', pkg, 'files', f), join(OUT, 'fonts', f));
  return `@font-face{font-family:'${name}';font-style:${style};font-weight:${weight};font-display:block;src:url(../fonts/${f}) format('woff2');unicode-range:${range}}`; }).join('\n');
const css = [];
for (const st of ['normal', 'italic']) css.push(face('@fontsource-variable/source-serif-4', 'source-serif-4', 'Source Serif 4', '200 900', st, 'opsz'));
for (const [w, st] of [[400, 'normal'], [500, 'normal'], [600, 'normal'], [400, 'italic']]) css.push(face('@fontsource/ibm-plex-sans', 'ibm-plex-sans', 'IBM Plex Sans', w, st, w));
for (const w of [400, 500]) css.push(face('@fontsource/ibm-plex-mono', 'ibm-plex-mono', 'IBM Plex Mono', w, 'normal', w));
css.push('body{background:var(--paper)}.app{box-sizing:border-box;padding-top:env(safe-area-inset-top,0px)}'); // the page runs under the status bar
writeFileSync(join(OUT, 'css/in-app.css'), css.join('\n') + '\n');
for (const f of readdirSync(join(OUT, 'css'))) { const p = join(OUT, 'css', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/env\(safe-area-inset-(\w+),\s*0px\)/g, 'var(--safe-$1,$&)')); } // Notebook.swift sets --safe-*: env() comes late

// (iOS doesn't know that .mjs is JavaScript)
for (const f of ['pdf.min', 'pdf.worker.min']) renameSync(join(OUT, 'pdfjs', f + '.mjs'), join(OUT, 'pdfjs', f + '.js'));
const pdf = readFileSync(join(OUT, 'js/pdf.js'), 'utf8'); if (!/pdfjs\/[\w.]+\.mjs/.test(pdf)) throw new Error('js/pdf.js no longer loads pdfjs/*.mjs');
writeFileSync(join(OUT, 'js/pdf.js'), pdf.replace(/(pdfjs\/[\w.]+)\.mjs/g, '$1.js'));

let html = readFileSync(join(SITE, 'index.html'), 'utf8'); const n = html.length;
html = html.replace(/<link rel="preconnect"[^>]*>\s*/, '').replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis[^>]*>\s*/, '').replace(/<link rel="manifest"[^>]*>/, '').replace('</head>', '<link rel="stylesheet" href="css/in-app.css">\n</head>');
if (html.length >= n || /https:\/\/fonts/.test(html)) throw new Error('index.html no longer looks as build.js expects');
writeFileSync(join(OUT, 'index.html'), html);
