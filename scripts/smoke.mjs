// Lance l'application compilée et vérifie le rapport imprimé par le processus principal.
// Usage : node scripts/smoke.mjs [démo|réel]
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mode = process.argv[2] === 'réel' || process.argv[2] === 'reel' ? 'réel' : 'démo';
// dossier de données jetable : le test ne touche jamais aux alertes ni aux réglages de l'utilisateur
const userData = mkdtempSync(join(tmpdir(), 'tradedesk-smoke-'));
// son personnel de test : vrai fichier WAV (0,3 s, 660 Hz) déposé dans la bibliothèque de sons
function wav(seconds = 0.3, f = 660, rate = 22050) {
  const n = Math.floor(seconds * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * f * i) / rate) * 8000), 44 + i * 2);
  return b;
}
const customSound = mode === 'réel' ? 'perso:Test.wav' : 'carillon';
mkdirSync(join(userData, 'sounds'), { recursive: true });
writeFileSync(join(userData, 'sounds', 'Test.wav'), wav());
// 3e argument facultatif : chemin d'un TRADE DESK.exe installé (test de l'installateur)
const exe = process.argv[3];
const r = spawnSync(exe ?? electron, exe ? [] : ['.'], {
  env: { ...process.env, TRADEDESK_SMOKE: '1', TRADEDESK_MODE: mode, TRADEDESK_SMOKE_WAIT: mode === 'réel' ? '15000' : '4000',
    TRADEDESK_SMOKE_ALERT: '1', TRADEDESK_USERDATA: userData, TRADEDESK_SMOKE_SOUND: customSound,
    TRADEDESK_SMOKE_REPORT: join(userData, 'rapport.txt') },
  encoding: 'utf8', timeout: 120000,
});
// la version portable ne transmet pas la console : le rapport est aussi lu dans un fichier
const reportFile = join(userData, 'rapport.txt');
const line = existsSync(reportFile) ? readFileSync(reportFile, 'utf8') : (r.stdout || '').split('\n').find((l) => l.startsWith('SMOKE '));
rmSync(userData, { recursive: true, force: true });
if (!line) { console.error('ÉCHEC : aucun rapport.\n', r.stdout, r.stderr); process.exit(1); }
const rep = JSON.parse(line.slice(6));
const price = /XAUUSD[\s\S]{0,80}\d[\s  ]\d{3},\d{2}/;
const checks = [
  ['pont IPC exposé (window.tradeDesk)', rep.pont === true],
  ['aucun accès Node dans l’interface', rep.nodeDansRenderer === false],
  ['tableau de bord rendu', /market overview/i.test(rep.texte)],
];
if (mode === 'démo') {
  checks.push(['cotations reçues par IPC (prix XAUUSD affiché)', price.test(rep.texte)], ['mode démo signalé', rep.texte.includes('DÉMO')]);
} else {
  checks.push(['mode réel actif', rep.statut.mode === 'réel'],
    ['pas de bandeau « mode démonstration »', !rep.texte.includes('Mode démonstration')],
    ['au moins un prix TEMPS RÉEL affiché', rep.texte.includes('TEMPS RÉEL')],
    ['or et BTC servis par MT5', rep.symboles.filter(([s, ok, src]) => ['XAUUSD', 'BTCUSD'].includes(s) && ok && /^MT5/.test(src)).length === 2],
    ['BTCUSDT servi par Binance', rep.symboles.some(([s, ok, src]) => s === 'BTCUSDT' && ok && /^Binance/.test(src))]);
}
const al = rep.alerte;
checks.push(
  ['alerte déclenchée et enregistrée en base', al.evenements.some((m) => m.includes('BTCUSD varie'))],
  ['alerte « une fois » désactivée après déclenchement', al.alerte?.active === false && al.alerte?.triggerCount === 1],
  ['notification Windows envoyée', al.notificationsWindows.some((n) => n.title === 'Alerte BTCUSD')],
  [`son joué par l’interface (${customSound})`, al.sonJoue?.name === customSound],
  ['bandeau affiché dans l’application', al.toast === true],
);
console.log(`Mode : ${mode}${exe ? ` — application installée : ${exe}` : ''}`);
for (const p of rep.statut.providers) console.log(`  source ${p.id.padEnd(8)} ${p.state.padEnd(12)} ${p.detail}${p.error ? ' — ' + p.error : ''}`);
for (const [s, ok, src, nat] of rep.symboles) console.log(`  ${s.padEnd(8)} ${ok ? '✓' : '✗'} ${src ?? 'aucune source'}${nat ? ' [' + nat + ']' : ''}`);
for (const [n, ok] of checks) console.log(`${ok ? '✓' : '✗'} ${n}`);
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
