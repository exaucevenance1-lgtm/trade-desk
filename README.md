# TRADE DESK

Assistant de trading pour Windows 10/11 : calcul de position et de risque, graphiques, alertes, sessions de marché,
calendrier économique, journal. **Aucun ordre n'est jamais envoyé à un courtier.**

Configuré par défaut pour un compte **Exness Standard Cent** (solde en USC) et les actifs **XAUUSDc** (or) et **BTCUSDc**.
Entièrement gratuit : bibliothèques open source et sources de données gratuites (voir `ARCHITECTURE.md`).

## État d'avancement

| Étape | Contenu | État |
|---|---|---|
| 1 | Architecture, moteur de calcul (position, devises, risque, sessions) + tests | ✅ |
| 2 | Interface : Dashboard, Calculateur (+ fenêtre F2), Charts, Sessions — flux DÉMO | ✅ |
| 3 | Prix réels : MT5 (Exness), Binance, Yahoo ; reconnexion ; page Markets ; outils de dessin | ✅ |
| 4 | Alertes de prix et de session, notifications Windows, sons (dont sons personnels), barre système, SQLite | ✅ |
| 5 | Calendrier économique, journal (stats, graphiques, CSV), positions suivies, risk manager, paramètres (comptes, thème, clés API), sauvegarde / restauration | ✅ |
| 6 | GitHub Actions (CI + Release), installateur `.exe`, version portable, mises à jour automatiques — voir **GITHUB.md** | ✅ |

## Installation et publication

Tout est expliqué dans **[GITHUB.md](GITHUB.md)** : créer le dépôt, envoyer le code, publier une version, installer, mettre à jour.

## Commandes

```powershell
npm install
npm test            # tests unitaires (calculs, sessions, indicateurs)
npm run typecheck   # vérification TypeScript
npm run dev         # lance l'application Electron en développement
npm run smoke       # compile, démarre Electron (mode démo puis réel) et vérifie rendu, IPC, isolation, sources
npm run preview:web # aperçu de l'interface dans un navigateur (flux démo)
```

Premier `npm install` avec npm 11 : les scripts d'installation sont bloqués. Pour télécharger le binaire Electron :

```powershell
node node_modules/electron/install.js
```

## Sources de prix (gratuites)

| Source | Actifs | Nature | Condition |
|---|---|---|---|
| MetaTrader 5 (pont Python `bridge/mt5_bridge.py`, lecture seule) | XAUUSD, BTCUSD, ETHUSD, XAGUSD, Forex, indices, Brent | TEMPS RÉEL (prix du courtier) | Terminal MT5 ouvert et connecté, Python + `pip install MetaTrader5` |
| Binance (WebSocket public) | BTCUSDT, ETHUSDT | TEMPS RÉEL (bourse Binance ≠ courtier) | Internet |
| Yahoo Finance (non officiel, usage personnel) | GC=F et repli Forex / indices si MT5 absent | DIFFÉRÉ | Internet |

Si MT5 se déconnecte, les symboles qui ont une autre source basculent automatiquement dessus et reviennent sur MT5 à la reconnexion.
L'or au comptant (XAUUSD) n'est **jamais** remplacé par le contrat à terme GC=F, ni le BTCUSD du courtier par le BTCUSDT de Binance.
Le mode **Démo** (barre d'état) affiche des prix générés, signalés partout en violet.

## Alertes

- 6 types : prix atteint, passage au-dessus, passage en dessous, retour dans une zone, variation journalière en %, volatilité (amplitude sur N minutes).
- Notification Windows, son, bandeau dans l'application ; expiration ; une fois ou répétée avec délai minimal ; historique enregistré.
- Rappels de sessions (ex. 60/30/15/5 min avant l'ouverture de Londres) avec heure d'été automatique.
- Sons : 5 sons intégrés (synthétisés) + **vos propres sons** (MP3, WAV, OGG, M4A, AAC, FLAC, 3 Mo max), importés via « Mes sons » ou le bouton d'import de l'éditeur. Ils sont copiés dans le dossier de données de l'application.
- Fermer la fenêtre la réduit dans la barre système : les alertes continuent tant que le flux de prix est disponible. « Quitter » depuis l'icône arrête tout.
- Données locales : `%APPDATA%/TRADE DESK/tradedesk.sqlite` (mode WAL, résiste à une fermeture brutale).

## Données et confidentialité

- Tout est stocké localement : `%APPDATA%/TRADE DESK/` (base `tradedesk.sqlite`, `sounds/`, `screenshots/`, `backups/`).
- **Sauvegarde** (Paramètres → Sauvegarde) : un fichier `.tdbackup` avec toutes les données, sauf les clés API. Une **restauration** fait d'abord une copie de sécurité de la base actuelle.
- **Clés API** : chiffrées par Windows (DPAPI), jamais affichées ni sauvegardées en clair. Aucune n'est nécessaire avec les sources actuelles.
- **Calendrier économique** : export hebdomadaire gratuit de ForexFactory (semaine en cours, sans valeur publiée, requêtes limitées : mise à jour au plus une fois par heure).

## Raccourcis clavier

| Raccourci | Action |
|---|---|
| Ctrl K | Recherche globale (actifs, pages) |
| F2 | Calculateur rapide depuis n'importe quelle page |
| F3 | Nouvelle alerte de prix (aussi : clic droit sur un graphique → « Créer une alerte à ce prix ») |
| Alt 1 … Alt 9 | Pages de la barre latérale |
| Ctrl B | Réduire / déployer la barre latérale |
| Ctrl I | Inverser BUY / SELL (calculateur) |
| Ctrl Maj C | Copier les résultats du calcul |
| Alt H / Échap | Outil ligne horizontale / curseur (graphiques) |
| Clic droit sur un graphique | Supprimer le dernier tracé / tout effacer |

## Licences et attributions

Graphiques : TradingView Lightweight Charts™ (Apache 2.0) — © TradingView, Inc. https://www.tradingview.com/
Icônes : Material Symbols Rounded (Apache 2.0). Police : Roboto (Google Fonts, Apache 2.0).
Drapeaux : flag-icons (MIT). Carte du monde : Natural Earth via world-atlas (ISC), topojson-client (ISC).
