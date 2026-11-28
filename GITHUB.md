# Mettre TRADE DESK sur GitHub et publier une version

Ce guide part de zéro. Tout est gratuit : un compte GitHub gratuit suffit.

## 1. Créer le dépôt sur GitHub (une seule fois)

1. Connectez-vous sur <https://github.com>.
2. En haut à droite : **+** → **New repository**.
3. Nom : `trade-desk` · Visibilité :
   - **Public** : GitHub Actions est illimité et gratuit ; tout le monde peut voir le code et télécharger l'installateur.
   - **Private** : 2 000 minutes gratuites par mois, et une minute sur Windows en compte double. Une construction prend environ 6 à 10 minutes, ce qui permet une centaine de constructions par mois.
4. Ne cochez **rien** (pas de README, pas de .gitignore, pas de licence) : le projet les contient déjà.
5. Cliquez sur **Create repository** et copiez l'adresse affichée, par exemple `https://github.com/VOTRE-NOM/trade-desk.git`.

## 2. Relier le projet à GitHub et envoyer le code (une seule fois)

Dans PowerShell, dans le dossier du projet :

```powershell
cd "C:\Users\HP\Desktop\Claude projet\trade-desk"
```

```powershell
git remote add origin https://github.com/VOTRE-NOM/trade-desk.git
```

```powershell
git push -u origin main
```

Au premier envoi, Windows ouvre une fenêtre de connexion GitHub : connectez-vous dans votre navigateur.
Aucun mot de passe ni jeton n'est écrit dans le projet.

Ensuite, onglet **Actions** du dépôt : le workflow **CI** se lance tout seul (typage, 125 tests, construction de
l'installateur). Au bout de quelques minutes, l'installateur de test est téléchargeable en bas de la page du
workflow, rubrique **Artifacts**. Il y reste 7 jours.

## 3. Publier une version (à chaque nouvelle version)

1. Décrivez les changements dans `CHANGELOG.md`, dans une nouvelle section en haut :
   `## [0.2.0] — AAAA-MM-JJ`.
2. Enregistrez dans git, puis augmentez la version. La commande met à jour `package.json`, enregistre le changement et crée l'étiquette `v0.2.0` :

```powershell
git add CHANGELOG.md
```

```powershell
git commit -m "Notes de la version 0.2.0"
```

```powershell
npm version minor
```

   Utilisez `patch` pour une correction (0.2.0 → 0.2.1), `minor` pour des nouveautés (0.2.0 → 0.3.0), `major` pour une refonte.

3. Envoyez le code et l'étiquette :

```powershell
git push --follow-tags
```

4. Onglet **Actions** → workflow **Release**. Il :
   1. récupère le code ;
   2. installe les dépendances ;
   3. vérifie le typage et lance les tests ;
   4. compile ;
   5. construit l'installateur et la version portable ;
   6. les publie dans **Releases**, avec les notes tirées de `CHANGELOG.md`.

   Si l'étiquette ne correspond pas à la version de `package.json`, ou si un test échoue, **rien n'est publié**.

5. Page **Releases** du dépôt : la version apparaît avec ces fichiers :
   - `TRADE-DESK-Setup-X.Y.Z.exe` : l'installateur (recommandé) ;
   - `TRADE-DESK-Portable-X.Y.Z.exe` : la version sans installation (pas de mise à jour automatique) ;
   - `latest.yml` et `*.blockmap` : les fichiers utilisés par la mise à jour automatique (à ne pas supprimer).

## 4. Installer TRADE DESK

1. Téléchargez `TRADE-DESK-Setup-X.Y.Z.exe` depuis la page **Releases**.
2. Double-cliquez. Windows peut afficher **« Windows a protégé votre ordinateur »**, parce que l'application n'est pas signée (un certificat de signature est payant) : cliquez sur **Informations complémentaires** → **Exécuter quand même**.
3. Suivez les étapes : vous pouvez choisir le dossier d'installation. Un raccourci est créé sur le Bureau et dans le menu Démarrer.
4. Pour les prix MetaTrader 5 : MT5 doit être ouvert et connecté, avec Python installé, et le paquet `MetaTrader5` installé :

```powershell
pip install MetaTrader5
```

   Sans Python, l'application fonctionne quand même : le Forex et les indices viennent de Yahoo (différé), le Bitcoin de Binance.

## 5. Mises à jour

La version installée vérifie GitHub Releases au démarrage, puis toutes les 6 heures. Quand une version est publiée :
une notification apparaît, et **Paramètres → Mises à jour** propose **Télécharger** puis **Redémarrer et installer**.
Rien n'est téléchargé sans votre accord. Les données (alertes, journal, comptes…) sont conservées : elles sont dans
`%APPDATA%\TRADE DESK`, en dehors du dossier du programme.

Si le dépôt est **privé**, la mise à jour automatique ne peut pas lire les Releases : téléchargez simplement le nouvel installateur
et lancez-le par-dessus l'ancien, vos données sont conservées.

## 6. Sécurité

- Aucun secret n'est stocké dans le dépôt. La publication utilise le jeton temporaire `GITHUB_TOKEN`, créé automatiquement par GitHub à chaque exécution.
- `.gitignore` exclut les bases de données, les sauvegardes, les fichiers `.env` et les fichiers construits.
- Les clés API saisies dans l'application sont chiffrées par Windows sur votre ordinateur. Elles ne vont jamais dans le dépôt ni dans les sauvegardes.

## Commandes utiles en local

| Commande | Rôle |
|---|---|
| `npm test` | 125 tests unitaires |
| `npm run smoke` | Lance l'application (démo puis prix réels) et vérifie IPC, sources, alertes, notifications, son |
| `npm run dist:local` | Construit l'installateur et la version portable dans `release/<version>/` (sans publication) |
| `node scripts/smoke.mjs réel "<chemin>\TRADE DESK.exe"` | Teste une application installée |
