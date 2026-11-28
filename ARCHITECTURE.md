# TRADE DESK — Architecture (étape 1)

Date : 28/11/2026. Document de référence : tout module doit respecter les règles ci-dessous.

## 0. Contexte de l'utilisateur (contraintes permanentes)

| Contrainte | Conséquence dans l'application |
|---|---|
| Compte **Exness Standard Cent** (solde en **USC** = cents de dollar) | Profil de compte « Cent » par défaut : solde saisi en USC, équivalent en $ toujours affiché à côté (÷ 100). |
| Actifs prioritaires : **or (XAUUSDc)** et **Bitcoin (BTCUSDc)** | Ces deux actifs sont en tête du Dashboard, de la watchlist par défaut et du calculateur. Les autres marchés restent disponibles. |
| **Tout gratuit** | Uniquement des bibliothèques open source et des sources de données gratuites. Aucune API payante. Aucune signature de code payante. |
| Pas d'envoi d'ordres | L'application est un assistant : aucune fonction d'exécution d'ordre n'existe dans le code. |

## 1. Existant inspecté

- Le dossier `Claude projet` ne contenait **aucun projet TRADE DESK** : création de `trade-desk/`.
- Projet voisin `trading-analyste/` (Python) : spécifications Exness déjà vérifiées et **réutilisées** :
  - `config/XAUUSDm.json` (confirmé depuis MT5 le 26/11/2026) : contrat 100, tick 0,001, valeur du tick 0,1 $/lot, volume 0,01 → 200, pas 0,01.
  - `config/XAUUSDc.json` : mêmes valeurs, statut **« À VÉRIFIER »** (aucun compte Cent connecté).
- Vérifié aujourd'hui en lecture seule dans le terminal MT5 démo (Exness-MT5Trial9) : **BTCUSDm** contrat 1, tick 0,01, valeur du tick 0,01 $/lot, 2 décimales, volume 0,01 → 200.
- Outils présents : Node 26.4, npm 11.17, git 2.55, Python 3.14 + paquet `MetaTrader5`, terminal MT5 ouvert. **Absent : GitHub CLI (`gh`)** → la mise en ligne GitHub se fera via git + interface web (documenté à l'étape 6).

### Règle de calcul du compte Cent (centre d'aide Exness, déjà utilisée dans trading-analyste)
1 lot cent = 0,01 lot standard. MT5 affiche la même taille de contrat (100 pour l'or), mais le résultat est crédité en **USC** :
sur XAUUSDc, 1 lot × 1 $ de mouvement = 100 USC = **1 $ réel**. Sur BTCUSDc (contrat 1), 1 lot × 1 $ = 1 USC = 0,01 $.

> Les spécifications **BTCUSDc** ne sont pas confirmées (les sources tierces se contredisent ; Exness n'a pas de démo Cent).
> L'application l'affiche « À VÉRIFIER » tant que l'utilisateur n'a pas recopié la fiche MT5 (clic droit → Spécification).

## 2. Choix technologiques (tous gratuits, licences vérifiées)

| Rôle | Choix | Licence |
|---|---|---|
| Application de bureau | Electron + electron-vite | MIT |
| Interface | React 19 + TypeScript + Tailwind CSS 4 | MIT |
| Icônes | Material Symbols Rounded (paquet npm `material-symbols`, embarqué hors ligne) | Apache 2.0 |
| Police | Roboto / Roboto Mono (Google Fonts via `@fontsource`, embarquées hors ligne) | OFL / Apache 2.0 |
| Graphiques | TradingView **Lightweight Charts** v5 | Apache 2.0 — **obligation : mention d'attribution TradingView visible** (option `attributionLogo` laissée active + page « À propos ») |
| Base locale | SQLite (`node:sqlite` intégré à Electron/Node ; repli `better-sqlite3` si besoin) | domaine public / MIT |
| Tests | Vitest | MIT |
| Installateur | electron-builder (NSIS `.exe` + version portable) | MIT |
| CI | GitHub Actions, runner `windows-latest` | gratuit pour dépôt public ; quota gratuit 2 000 min/mois en privé (Windows compte ×2) |

Pas de signature de code (payante) : Windows SmartScreen affichera « Éditeur inconnu » au premier lancement. C'est documenté, pas caché.

## 3. Sources de données gratuites (testées le 28/11/2026)

| Source | Actifs | Type réel | Clé | Résultat du test |
|---|---|---|---|---|
| **MT5 local (pont Python `MetaTrader5`, lecture seule)** | XAUUSDm / XAUUSDc, BTCUSDm / BTCUSDc, tout symbole du compte | **Temps réel du courtier** (prix exacts sur lesquels l'utilisateur trade) | non (terminal déjà connecté) | ✅ `initialize()` OK, fiches lues |
| **Binance WebSocket public** (`wss://stream.binance.com`, repli `data-api.binance.vision`) | BTCUSDT, ETHUSDT… | Temps réel (bourse Binance, ≠ prix Exness) | non | ✅ REST répond |
| Coinbase REST public | BTC-USD | Temps réel (spot Coinbase) | non | ✅ |
| Yahoo Finance (non officiel) | indices, pétrole, actions, GC=F | **Différé** (≥ 10–15 min selon bourse), usage personnel, peut cesser sans préavis | non | ✅ |
| gold-api.com | XAU spot | **Indicatif** : `updatedAt` = heure de la requête, pas du dernier prix (valeur ronde 3650,0 un samedi) | non | ⚠️ jamais affiché « temps réel » |
| Frankfurter (taux BCE) | conversions EUR/USD… | Taux de référence quotidien | non | ✅ (redirection à suivre) |
| XOF | — | **Parité fixe 1 EUR = 655,957 XOF** (exacte, pas besoin d'API) | — | — |
| Calendrier économique (`nfs.faireconomy.media` export ForexFactory) | événements de la semaine, impact, prévision, précédent | pas de « valeur réelle » dans l'export ; conditions d'usage non publiées → usage personnel, cache 1 h, attribution | non | ✅ 200 |

Toute donnée porte un **badge de nature** : `TEMPS RÉEL` / `DIFFÉRÉ` / `HISTORIQUE` / `INDICATIF` / `DÉMO`, plus la source et l'heure du dernier tick.
Sans fournisseur actif, le mode **DÉMO** est affiché en bandeau permanent et les prix générés sont marqués.

## 4. Modules et responsabilités

```
trade-desk/
├─ src/
│  ├─ core/                 ← LOGIQUE MÉTIER PURE (aucune dépendance Electron/React), testée par Vitest
│  │  ├─ money.ts           arrondis, pas de volume, formatage déterministe
│  │  ├─ currency.ts        conversions (USD, USC, EUR, XOF, JPY…) → résultat « incomplet » si un taux manque
│  │  ├─ instruments.ts     fiches instruments (contrat, tick, décimales, volumes, devises, statut de vérification)
│  │  ├─ position.ts        calculateur de position (BUY/SELL, lots, P/L, R:R, frais, marge, avertissements)
│  │  ├─ risk.ts            limites (trade / jour / semaine / positions / exposition), simulateur de pertes, break-even
│  │  ├─ sessions.ts        horaires de marchés via fuseaux IANA (heure d'été automatique), jours fériés configurables
│  │  ├─ indicators.ts      SMA, EMA, RSI, MACD, Bollinger, ATR, VWAP
│  │  ├─ alerts.ts          évaluation des conditions d'alerte (franchissement, zone, %, volatilité)
│  │  └─ journal.ts         statistiques (win rate, profit factor, drawdown…) à partir des trades enregistrés
│  ├─ main/                 ← PROCESSUS PRINCIPAL Electron
│  │  ├─ index.ts           fenêtre, barre système (tray), démarrage avec Windows
│  │  ├─ ipc.ts             canaux IPC déclarés + validation de chaque message
│  │  ├─ db/                SQLite (journal, alertes, profils, réglages) en mode WAL (pas de perte à la fermeture)
│  │  ├─ feeds/             connecteurs interchangeables : `Provider` + mt5, binance, yahoo ; `FeedManager` (routage, repli, démo)
│  │  ├─ alerts-service.ts  surveillance continue (même fenêtre réduite) + notifications Windows + sons
│  │  └─ secrets.ts         clés API chiffrées par `safeStorage` (DPAPI Windows), jamais en clair
│  ├─ preload/index.ts      pont `contextBridge` minimal et typé
│  └─ renderer/             ← INTERFACE React (pages, composants, thème)
├─ bridge/mt5_bridge.py     pont MT5 lecture seule (ticks + fiches symboles en JSON sur stdout) — aucune fonction d'ordre
├─ tests/                   tests unitaires avec cas de référence calculés à la main
└─ .github/workflows/       build Windows + Release
```

Sécurité Electron : `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP stricte, IPC en liste blanche avec validation,
navigation externe bloquée. Clés API : `safeStorage` ; `.gitignore` exclut toute donnée utilisateur.

## 5. Ordre de développement

1. ✅ Architecture + moteur de calcul (position, devises, risque) + tests — **cette étape**
2. ✅ Interface : thème, barre latérale, barre supérieure, Dashboard, Calculateur, Charts, Sessions
3. ✅ Connecteurs réels (MT5, Binance, Yahoo) + reconnexion + indicateur de qualité du flux — `src/main/feeds/` (provider, mt5, binance, yahoo, manager), catalogue `src/core/catalog.ts`
4. ✅ Alertes + notifications Windows + tray
5. ✅ Calendrier, journal, risk manager, paramètres, sauvegarde/restauration, export CSV — services `calendar-service`, `positions-service`, `data-service`, canaux `ipc-data.ts`
6. GitHub Actions → installateur `.exe` + portable, testé sur ce PC
