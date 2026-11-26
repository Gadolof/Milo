# SNES Web

Émulateur Super Nintendo qui tourne dans le navigateur, construit sur le dépôt
open source [EmulatorJS](https://github.com/EmulatorJS/EmulatorJS) (v4.2.3, GPL-3.0)
avec le cœur **snes9x** compilé en WebAssembly. Tout fonctionne en local, sans compte
ni serveur distant, et **sans rien installer** : Windows 10/11 et un navigateur récent
suffisent.

Aucun jeu n'est fourni : utilise des copies de cartouches que tu possèdes.

**Télécharger la version prête à l'emploi :** [SNES-Web-portable.zip](dist/SNES-Web-portable.zip)
(environ 5 Mo), puis suivre « Installer sur un autre PC » ci-dessous.

## Lancer

1. Double-clique sur **`Lancer SNES Web.bat`**.
2. Le navigateur s'ouvre sur <http://localhost:8080/>. Laisse la fenêtre noire ouverte
   pendant que tu joues ; ferme-la pour arrêter.

Le petit serveur web est écrit en PowerShell (`serve.ps1`), fourni avec Windows. Le
`.bat` l'autorise pour cette seule exécution (`-ExecutionPolicy Bypass`), sans changer
les réglages de Windows. Il ne répond qu'aux demandes venant de ce PC.

Autre port ou sans ouvrir le navigateur, depuis un terminal dans le dossier :

```powershell
& ".\Lancer SNES Web.bat" -Port 8081 -NoBrowser
```

## Installer sur un autre PC

1. Double-clique sur **`Créer le package.bat`**. Il crée
   `dist\SNES-Web-portable.zip` (environ 5 Mo).
2. Copie ce zip sur l'autre PC (clé USB, cloud, e-mail…).
3. Sur l'autre PC :
   - si le zip vient d'Internet ou d'un e-mail : clic droit > Propriétés > cocher
     **Débloquer** > OK (sinon Windows affiche un avertissement au lancement) ;
   - extrais-le, ouvre le dossier `SNES Web` et double-clique sur
     `Lancer SNES Web.bat`.

Le zip contient un fichier `A LIRE - installation.txt` qui reprend ces étapes.

- **Jeux** : non inclus par défaut. Pour les ajouter (uniquement pour tes propres PC) :
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\creer-package.ps1 -AvecJeux
  ```
- **Sauvegardes** : elles restent dans le navigateur du PC d'origine. Pour en emporter
  une, utilise « Exporter » sur le premier PC puis « Importer… » sur le nouveau.
- Après une modification du projet, relance `Créer le package.bat` pour mettre le zip
  à jour.

## Ajouter des jeux

- Pose tes fichiers `.sfc`, `.smc`, `.swc`, `.fig`, `.zip` ou `.7z` dans le dossier
  **`roms/`**, puis clique sur « Actualiser » dans la ludothèque ;
- ou glisse un fichier sur l'écran, ou utilise « Ouvrir une ROM… ».

Chaque cartouche est analysée (titre, région PAL/NTSC, puce spéciale). Les jeux
Super FX ont un badge, et la case « Seulement les jeux Super FX » les filtre.

## Options

### Format d'image : 4/3, 8/7, 16/9

| Format | Effet |
| --- | --- |
| 4/3 | Image telle qu'elle apparaissait sur une TV de l'époque. |
| 8/7 | Pixels carrés, image un peu plus étroite. |
| 16/9 | L'image est étirée pour remplir un écran large. |

Le changement est immédiat, même en pleine partie, et s'applique aussi en plein écran.
Le 16/9 est un étirement : la console n'affiche pas une zone de jeu plus large.

### Sauvegardes

- **Sauvegarde de la cartouche** (celle que fait le jeu, comme la pile d'une vraie
  cartouche) : enregistrée automatiquement dans le navigateur, et aussi à l'éjection
  ou à la fermeture de l'onglet. Boutons « Exporter (.srm) » et « Importer… » pour la
  copier ou reprendre une sauvegarde venant d'un autre émulateur.
- **États de jeu** : 9 emplacements par jeu, avec miniature et date. On sauvegarde et
  recharge à n'importe quel moment :
  - <kbd>F2</kbd> sauvegarde dans l'emplacement sélectionné, <kbd>F4</kbd> le recharge ;
  - les boutons « Enregistrer l'état » et « Ouvrir un état » de la barre de
    l'émulateur utilisent aussi ces emplacements ;
  - « Exporter » et « Importer… » produisent et lisent des fichiers `.state`.

Tout est rangé dans le stockage du navigateur (IndexedDB) pour l'adresse
`http://localhost:8080`. Si tu effaces les données de navigation de ce site, ou si tu
changes de navigateur ou de port, les sauvegardes ne suivent pas : exporte celles
auxquelles tu tiens. Les états sont liés au fichier exact du jeu (empreinte SHA-1).

### Puce Super FX

snes9x émule la puce Super FX (GSU-1 et GSU-2). Ces jeux fonctionnent donc
directement :

- Star Fox / Starwing, Star Fox 2
- Stunt Race FX / Wild Trax
- Super Mario World 2: Yoshi's Island
- Doom, Vortex, Dirt Trax FX, Winter Gold / FX Skiing

Le réglage « Vitesse de la puce Super FX » (100 % à 500 %) accélère la puce pour
rendre la 3D plus fluide, en direct. 100 % correspond au comportement d'origine. Les
autres puces (SA-1, DSP, S-DD1, SPC7110, CX4…) sont gérées automatiquement.

## Commandes clavier (par défaut)

| Manette SNES | Clavier |
| --- | --- |
| Croix | Flèches |
| A / B | Z / X |
| X / Y | A / S |
| L / R | Q / E |
| Start / Select | Entrée / V |

Les manettes USB et Bluetooth sont reconnues. Les touches se changent dans le menu
« Paramètres des contrôles » de la barre de l'émulateur.

## Organisation du projet

```
snes-web/
├─ index.html               page principale (ludothèque, réglages, sauvegardes)
├─ player.html              lecteur chargé dans une iframe, un par jeu lancé
├─ app/
│  ├─ app.js                logique de la page principale
│  ├─ player.js             configuration d'EmulatorJS, format d'image, états
│  ├─ rom-info.js           lecture de l'en-tête des cartouches
│  ├─ store.js              emplacements d'état (IndexedDB) et préférences
│  └─ style.css
├─ serve.ps1                serveur local + /api/roms (liste du dossier roms/)
├─ Lancer SNES Web.bat
├─ creer-package.ps1        fabrique le zip portable
├─ Créer le package.bat
├─ dist/                    zip généré
├─ roms/                    tes jeux
└─ emulatorjs/              clone du dépôt EmulatorJS, version v4.2.3
   └─ data/
      ├─ cores/snes9x-*.data   cœur SNES (paquet npm @emulatorjs/core-snes9x 4.2.3)
      ├─ emulator.min.js/css   générés depuis data/src
      └─ localization/fr-FR.json  traduction française reprise de la branche main
```

## Mettre à jour EmulatorJS

Le code et le cœur doivent avoir la même version. La branche `main` d'EmulatorJS
appelle des fonctions que le cœur stable n'a pas encore : reste sur un tag publié.
Cette étape demande Git et Node.js (uniquement sur le PC où tu fais la mise à jour).

```powershell
cd emulatorjs
git ls-remote --tags origin          # liste les versions publiées
git fetch --depth 1 origin tag vX.Y.Z
git checkout vX.Y.Z
```

Ensuite :

1. Remplace les fichiers `data/cores/snes9x-*.data` et `data/cores/reports/snes9x.json`
   par ceux de la même version (`npm pack @emulatorjs/core-snes9x@<version>`).
2. Régénère `data/emulator.min.js` après `npm install`. Sous Windows, `npm run minify`
   produit un fichier vide (problème de chemin du dépôt). Lance plutôt, depuis
   `emulatorjs/` :
   ```powershell
   node --input-type=module -e "import m from '@node-minify/core'; import t from '@node-minify/terser'; const r = process.cwd().split(String.fromCharCode(92)).join('/'); await m({ compressor: t, input: r + '/data/src/*.js', output: r + '/data/emulator.min.js' })"
   ```
3. Recrée le package : `Créer le package.bat` refuse de le faire si
   `emulator.min.js` est vide.

## Bon à savoir

- EmulatorJS envoie une seule requête à `cdn.emulatorjs.org` pour vérifier s'il existe
  une mise à jour. Aucune donnée de jeu n'est envoyée.
- Ouvrir `index.html` en double-cliquant ne marche pas : le navigateur bloque le
  WebAssembly hors serveur. Passe toujours par `Lancer SNES Web.bat`.
- L'adresse est `localhost` : `http://127.0.0.1:8080` est refusé par le serveur.
- Licence : EmulatorJS et snes9x sont sous leurs licences respectives (GPL-3.0 et
  licence snes9x, non commerciale).
