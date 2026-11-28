// Extrait de CHANGELOG.md la section de la version de package.json → build/release-notes.md (notes de la Release).
import { readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const log = readFileSync('CHANGELOG.md', 'utf8');
const start = log.indexOf(`## [${version}]`);
if (start < 0) { console.error(`CHANGELOG.md ne contient pas de section « ## [${version}] ».`); process.exit(1); }
const next = log.indexOf('\n## [', start + 1);
const section = log.slice(start, next < 0 ? undefined : next).split('\n').slice(1).join('\n').trim();
const footer = `\n\n---\n**Installation** : téléchargez \`TRADE-DESK-Setup-${version}.exe\`, double-cliquez, suivez les étapes.\n` +
  `Version sans installation : \`TRADE-DESK-Portable-${version}.exe\`.\n` +
  'Windows peut afficher « Windows a protégé votre ordinateur » (application non signée) : « Informations complémentaires » → « Exécuter quand même ».\n' +
  'TRADE DESK est un assistant : il n’envoie jamais d’ordre à un courtier.';
writeFileSync('build/release-notes.md', section + footer, 'utf8');
console.log(`Notes de la version ${version} écrites dans build/release-notes.md`);
