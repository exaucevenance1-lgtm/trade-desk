# Journal des versions

Format : une section par version, la plus récente en haut. Le workflow « Release » publie la section
correspondant à la version de `package.json` comme notes de la GitHub Release.

## [0.1.0] — 2026-11-28

Première version.

### Ajouté
- Calculateur de position et de risque (compte Exness Standard Cent en USC, XAUUSDc et BTCUSDc), frais, marge, avertissements.
- Prix réels gratuits : MetaTrader 5 (lecture seule), Binance, Yahoo Finance (différé) ; mode démonstration clairement signalé.
- Graphiques en chandeliers, 9 unités de temps, indicateurs (SMA, EMA, Bollinger, VWAP, Volume, RSI, MACD, ATR), outils de dessin.
- Alertes de prix et de sessions, notifications Windows, sons intégrés et sons personnels, fonctionnement réduit dans la barre système.
- Horaires des marchés mondiaux (heure d’été automatique), calendrier économique, journal de trading avec statistiques et export CSV.
- Positions suivies, Risk Manager, paramètres (comptes, thème clair, fuseau, clés API chiffrées), sauvegarde et restauration.
- Installateur Windows, version portable, mises à jour depuis GitHub Releases.
