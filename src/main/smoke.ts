/**
 * Test de démarrage automatisé (npm run smoke) : vérifie le rendu, le pont IPC, les sources et, si demandé,
 * la chaîne complète d'une alerte (cotation → déclenchement → historique SQLite → notification → son).
 * Variables : TRADEDESK_SMOKE=1, TRADEDESK_SMOKE_WAIT (ms), TRADEDESK_SMOKE_ALERT=1, TRADEDESK_SHOTS="dossier|pages".
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, type BrowserWindow } from 'electron';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function runSmoke(win: BrowserWindow, notified: () => { title: string; body: string }[]) {
  win.webContents.once('did-finish-load', () => setTimeout(async () => {
    const js = <T>(code: string) => win.webContents.executeJavaScript(code) as Promise<T>;
    await js(`localStorage.setItem('tradedesk:page', '"dashboard"'); location.reload();`);
    await wait(3000);
    const report: Record<string, unknown> = await js(`(async () => ({
      pont: typeof window.tradeDesk === 'object',
      nodeDansRenderer: typeof require !== 'undefined' || typeof process !== 'undefined',
      titre: document.title,
      texte: document.body.innerText,
      statut: await window.tradeDesk.status(),
      symboles: (await window.tradeDesk.symbols()).map((s) => [s.symbol, s.available, s.source, s.nature]),
    }))()`);

    if (process.env.TRADEDESK_SMOKE_ALERT === '1') {
      // alerte « variation ≥ 0,0001 % » sur BTCUSD : se déclenche à la première cotation qui bouge
      await js(`window.tradeDesk.alerts.save({ id: 'smoke-1', symbol: 'BTCUSD', kind: 'change', pct: 0.0001, direction: 'both',
        sound: ${JSON.stringify(process.env.TRADEDESK_SMOKE_SOUND ?? 'carillon')}, notify: ['windows', 'sound', 'app'], expiresAt: null, repeat: 'once', cooldownMin: 0, active: true,
        createdAt: 0, lastTriggeredAt: null, triggerCount: 0 })`);
      // le bandeau reste 4,5 s : on le guette pendant toute l'attente
      let toastSeen = false;
      for (let i = 0; i < 40 && !toastSeen; i++) { await wait(200); toastSeen = await js<boolean>(`document.body.innerText.includes('Alerte BTCUSD')`); }
      await wait(1500);
      report.alerte = await js(`(async () => ({
        evenements: (await window.tradeDesk.alerts.events(10)).map((e) => e.message),
        alerte: (await window.tradeDesk.alerts.list()).find((a) => a.id === 'smoke-1'),
        sonJoue: window.__tdLastSound ?? null,
      }))()`);
      (report.alerte as Record<string, unknown>).toast = toastSeen;
      (report.alerte as Record<string, unknown>).notificationsWindows = notified();
    }
    console.log('SMOKE ' + JSON.stringify(report));
    // la version portable ne transmet pas la console : rapport aussi écrit dans un fichier
    if (process.env.TRADEDESK_SMOKE_REPORT) writeFileSync(process.env.TRADEDESK_SMOKE_REPORT, 'SMOKE ' + JSON.stringify(report), 'utf8');

    const shots = process.env.TRADEDESK_SHOTS;
    if (shots) {
      const [dir, pages] = shots.split('|');
      for (const p of pages.split(',')) {
        // « page+clair » : capture en thème clair
        const [page, theme] = p.split('+');
        await js(`localStorage.setItem('tradedesk:page', ${JSON.stringify(JSON.stringify(page))}); localStorage.setItem('tradedesk:theme', ${JSON.stringify(JSON.stringify(theme === 'clair' ? 'clair' : 'sombre'))}); location.reload();`);
        await wait(7000);
        writeFileSync(join(dir, `${p}.png`), (await win.webContents.capturePage()).toPNG());
        console.log('SHOT ' + p);
      }
    }
    // diagnostic facultatif : expression JS évaluée dans la page, résultat imprimé
    if (process.env.TRADEDESK_SMOKE_EVAL) console.log('EVAL ' + JSON.stringify(await js(process.env.TRADEDESK_SMOKE_EVAL)));
    app.exit(0);
  }, Number(process.env.TRADEDESK_SMOKE_WAIT ?? 4000)));
}
