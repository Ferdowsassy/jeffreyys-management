import {chromium} from '@playwright/test';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';

const svg = await readFile(resolve('public/logo.svg'), 'utf8');
const browser = await chromium.launch({headless: true});
const page = await browser.newPage();

async function png(size, pad = 0) {
  const inner = size - pad * 2;
  await page.setViewportSize({width: size, height: size});
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#f6efe0;width:${size}px;height:${size}px;display:grid;place-items:center"><div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
  return page.screenshot({type: 'png', omitBackground: false});
}

await mkdir(resolve('public/icons'), {recursive: true});
await writeFile(resolve('public/icons/icon-192.png'), await png(192));
await writeFile(resolve('public/icons/icon-512.png'), await png(512));
await writeFile(resolve('public/icons/apple-touch-icon.png'), await png(180));
await writeFile(resolve('public/icons/maskable-512.png'), await png(512, 64));
const favicon = await png(32);
await writeFile(resolve('public/icons/favicon-32.png'), favicon);

function icoFromPng(pngBytes, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry[0] = size;
  entry[1] = size;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngBytes.length, 8);
  entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, pngBytes]);
}
await writeFile(resolve('public/favicon.ico'), icoFromPng(favicon, 32));
await browser.close();
console.log('Rendered Jeffrey\'s App icons');
