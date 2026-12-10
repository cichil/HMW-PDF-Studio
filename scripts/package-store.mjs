import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const storeConfigPath = path.join(rootDir, 'microsoft-store.json');

let fileConfig = {};
if (fs.existsSync(storeConfigPath)) {
  try {
    fileConfig = JSON.parse(fs.readFileSync(storeConfigPath, 'utf-8'));
  } catch (err) {
    console.error('[HMW Store Build] Gagal membaca microsoft-store.json:', err.message);
    process.exit(1);
  }
}

const identityName =
  process.env.MS_STORE_IDENTITY_NAME ||
  fileConfig.identityName ||
  'HMWStudios.HMWPDFStudio';
const publisher =
  process.env.MS_STORE_PUBLISHER ||
  fileConfig.publisher ||
  'CN=00000000-0000-0000-0000-000000000000';
const publisherDisplayName =
  process.env.MS_STORE_PUBLISHER_DISPLAY_NAME ||
  fileConfig.publisherDisplayName ||
  'HMW Studios';
const displayName =
  process.env.MS_STORE_DISPLAY_NAME ||
  fileConfig.displayName ||
  'HMW PDF Studio';

console.log('==============================================================');
console.log(' HMW PDF Studio — Microsoft Store (AppX / MSIX) Packager');
console.log('--------------------------------------------------------------');
console.log(` Identity Name         : ${identityName}`);
console.log(` Publisher             : ${publisher}`);
console.log(` Publisher Display Name: ${publisherDisplayName}`);
console.log(` Display Name          : ${displayName}`);
console.log('==============================================================');

if (publisher.includes('00000000-0000-0000-0000-000000000000')) {
  console.log(
    '[CATATAN] Anda masih menggunakan Publisher placeholder di microsoft-store.json.\n' +
      '          Paket .appx tetap akan dibangun untuk pengujian lokal/validasi struktur.\n' +
      '          Sebelum unggah ke Partner Center, salin 3 nilai dari halaman "Product identity"\n' +
      '          di Partner Center ke file microsoft-store.json lalu jalankan ulang perintah ini.\n'
  );
}

console.log('[1/2] Membangun bundle aplikasi (renderer & Electron)...');
execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });

console.log('[2/2] Memaketkan berkas AppX Microsoft Store...');
const cliPath = path.join(rootDir, 'node_modules', 'electron-builder', 'cli.js');
const args = [
  cliPath,
  '--win',
  'appx',
  `-c.appx.identityName=${identityName}`,
  `-c.appx.publisher=${publisher}`,
  `-c.appx.publisherDisplayName=${publisherDisplayName}`,
  `-c.appx.displayName=${displayName}`,
];

const res = spawnSync(process.execPath, args, {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  },
});

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}

console.log('\n[SELESAI] Paket Microsoft Store (.appx) berhasil dibuat di folder release/ !');
