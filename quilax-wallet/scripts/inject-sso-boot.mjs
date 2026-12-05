import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexPath = path.join(root, 'dist', 'index.html');

if (!fs.existsSync(indexPath)) {
  console.error('inject-sso-boot: dist/index.html missing');
  process.exit(1);
}

let html = fs.readFileSync(indexPath, 'utf8');
if (html.includes('sso-boot.js')) {
  console.log('inject-sso-boot: already present');
  process.exit(0);
}

const tag = '    <script src="/sso-boot.js"></script>\n';
if (html.includes('<title>Quilax Wallet</title>')) {
  html = html.replace(
    '<title>Quilax Wallet</title>',
    `<title>Quilax Wallet</title>\n${tag}`
  );
} else if (html.includes('</head>')) {
  html = html.replace('</head>', `${tag}</head>`);
} else {
  console.error('inject-sso-boot: could not find injection point');
  process.exit(1);
}

fs.writeFileSync(indexPath, html);
console.log('inject-sso-boot: injected /sso-boot.js into dist/index.html');
