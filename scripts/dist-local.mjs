// Construction LOCALE de test (sans dépôt GitHub configuré) : même configuration que package.json,
// mais sans fichier de mise à jour (publish désactivé). En CI, le dépôt est détecté et publish est actif.
import { build, Platform } from 'electron-builder';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
// la configuration de package.json est chargée par electron-builder ; on ne remplace que « publish »
await build({ targets: Platform.WINDOWS.createTarget(), config: { publish: null }, publish: 'never' });
console.log('Construction locale terminée : dossier release/' + pkg.version);
