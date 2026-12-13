# Everyday v0.2.1

Une PWA iOS pour un selfie quotidien et un timelapse sur dix ans (environ 3 653 photos). Les originaux vivent dans un dossier iCloud Drive ordinaire. L’application utilise le stockage local du navigateur, traite les images sur l’appareil et fournit des fichiers au partage système à ta demande. Elle n’a ni serveur applicatif, ni analytics, ni service de traitement d’images.

## Construire et déployer

Utilise Node.js 22 et le lockfile du projet.

```sh
npm ci
npm test
npm audit
npm run build
npm run preview
```

Le build copie les variantes classique et module des chargeurs et binaires WASM de MediaPipe 1.4.0. Il récupère au besoin le [modèle Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker) version 1 et vérifie son SHA-256. À l’exécution, toutes ces ressources viennent de la même origine. Le build retire l’envoi des métriques du module MediaPipe et publie ses mentions légales. Voir les [mentions de tiers](THIRD_PARTY_NOTICES.md). Le service worker précache le modèle, les deux variantes WASM, les modules différés, les styles, le manifeste et les icônes. **Cache prêt** indique que la page est contrôlée et que les ressources de cette version sont présentes. Une mise à jour attend la fermeture des fenêtres contrôlées par l’ancienne version. Après une mise à jour, ouvre de nouveau l’app en ligne avant de tester hors ligne.

Pour conserver une version réinstallable, sauvegarde le dossier `dist/` de chaque version stable avec les sources et le lockfile. Le dossier construit contient déjà le modèle et les binaires dont l’app a besoin. Après une évolution majeure d’iOS, refais les tests sur l’iPhone avant une longue série.

`dist/` se sert tel quel sur un hébergement statique HTTPS avec le type MIME `application/wasm` pour les WASM. Le build prend en charge un sous-chemin comme `/everyday-pwa/`. Sur ordinateur, `localhost` convient pour les essais. Depuis un iPhone, une adresse LAN en HTTP ordinaire ne suffit pas pour la caméra et le service worker.

Sur GitHub, configure **Settings → Pages → Source → GitHub Actions**. Les pushs sur `main` et les PR vers `main` exécutent les vérifications. Pour publier quand tu seras prêt, déclenche **Check and deploy Everyday** manuellement depuis `main`. Le workflow utilise `npm ci`, les tests, l’audit et le build avant publication. Il n’envoie que le contenu statique de `dist/`. Garde les photos privées en dehors du projet. Utilise une origine HTTPS que tu contrôles. Les applications hébergées sous des chemins différents d’une même origine partagent le périmètre du stockage navigateur.

## Capture et archivage

Le guide réglable se dimensionne d’après la zone vidéo réellement affichée, y compris quand des bandes entourent le flux. Le réglage **Aperçu et capture en miroir** applique le même miroir gauche-droite à l’aperçu et au JPEG de la caméra intégrée. L’assistant en direct utilise MediaPipe localement, à environ cinq analyses par seconde, puis libère son détecteur quand la caméra s’arrête. Il distingue les limites du futur carré de la taille apparente et de la pose estimée. Le recadrage prévu reste un aperçu. La capture automatique après stabilité est désactivée par défaut et s’arrête au brouillon local. Elle n’écrit jamais dans le presse-papiers et n’ouvre pas Raccourcis.

Pour utiliser le **pont natif**, construis **Everyday - Bridge** avec le [guide iPhone, action par action](docs/SHORTCUTS-BRIDGE.md). Depuis **Test du pont Raccourcis**, valide `ping` avant de sélectionner le mode d’archivage **Pont Raccourcis**. **Capturer et archiver** prépare le JPEG et son empreinte. Appuie ensuite sur **Copier et ouvrir Raccourcis** pour autoriser la copie. Si nécessaire, touche le second lien **Ouvrir Raccourcis**. Après le retour, lis ou importe le reçu puis vérifie la photo dans **Fichiers**, avant de valider. La limite du pont est de 8 Mio. Le presse-papiers iOS peut être accessible à d’autres apps ou à tes autres appareils. **Partager pour archiver** et **Télécharger l’original** restent disponibles.


- **Caméra intégrée.** L’app demande le flux frontal avec une taille idéale de 1920 × 1440. Le JPEG reprend toute l’image et les dimensions du flux réellement négocié (`videoWidth × videoHeight`). L’aperçu et le JPEG utilisent la même orientation. Le réglage de miroir s’applique aux deux. Le JPEG généré ne reprend aucun EXIF de l’appareil. Le navigateur peut livrer une résolution ou une orientation différente en fonction de la caméra et de la rotation.
- **Photo haute résolution (caméra iOS).** Le sélecteur système peut fournir une photo fixe de meilleure qualité. L’app change seulement le nom du fichier reçu et conserve ses octets, y compris l’EXIF présent. iOS peut décider du format, du miroir, de la résolution et des métadonnées avant de fournir le fichier.
- **Noms.** Les nouvelles captures utilisent `YYYY-MM-DD_HHMMSS_UUID.ext` avec la date locale au moment de la capture intégrée ou du retour du sélecteur. Une nouvelle prise le même jour reçoit un autre nom, et les tentatives d’archivage d’une même capture gardent le même nom. Les anciens noms `YYYY-MM-DD.ext` restent compatibles.

### Configurer le raccourci

1. Dans Fichiers, crée `iCloud Drive/Everyday/Originals` et `iCloud Drive/Everyday/Exports`.
2. Dans Raccourcis, crée **Everyday – Archive**, active **Afficher dans la feuille de partage** et configure le type **Fichiers**. Ajoute **Enregistrer le fichier** avec **Entrée du raccourci**. Sélectionne le dossier **Originals** et désactive l’écrasement si iOS propose ce réglage. Garde le nom reçu et toute la photo. N’ajoute aucune action de conversion ou de redimensionnement. Ajoute une notification après l’action d’enregistrement. [Types d’entrée dans Raccourcis](https://support.apple.com/guide/shortcuts/input-types-apd7644168e1/ios)
3. Dans l’app, choisis **Partager pour archiver**, puis le raccourci. Si le raccourci manque, utilise **Enregistrer dans Fichiers** dans la feuille de partage. En cas d’échec, **Télécharger l’original** permet de récupérer le même fichier et de le copier manuellement dans le dossier.
4. Ouvre la photo dans **Fichiers → iCloud Drive → Everyday → Originals**. Vérifie le nom affiché dans l’app et le contenu, puis reviens cliquer **Fichier vérifié**. Le résultat de la feuille de partage ne confirme pas l’écriture dans iCloud. Pour un fichier déjà présent lors d’une nouvelle tentative, vérifie son contenu avant de confirmer et refuse **Remplacer**. Deux prises distinctes d’une même date peuvent rester dans **Originals**.
5. Pour les JPEG recadrés et les MP4, utilise **Enregistrer dans Fichiers** et le dossier **Exports**.

Si l’app se ferme après la prise, ouvre-la à nouveau pour retrouver la capture en attente dans IndexedDB. Tu peux vérifier directement un fichier déjà archivé avant la fermeture. Un partage annulé ou raté garde la capture en attente. Si l’app signale un échec de stockage local, garde la fenêtre ouverte jusqu’à la récupération du fichier. Seules la validation et l’action explicite **Abandonner** retirent cette copie en attente. L’app ne peut ni réécrire ni supprimer les originaux dans Fichiers. Vérifie périodiquement qu’iCloud a terminé la synchronisation et conserve une copie indépendante du dossier des originaux.

## Recadrer et générer le MP4

- **Importer.** Sélectionne des fichiers datés depuis Fichiers. Tu peux ajouter plusieurs lots. Les dates valides sont triées chronologiquement. Pour une date en double, la première photo sélectionnée reste dans la session et le détail affiche les deux noms. Pour utiliser un autre original de la même date, vide la sélection et réimporte le lot voulu. Les jours manquants sont sautés. Aucun fichier n’est déplacé.
- **Aligner.** Le décodeur applique l’orientation EXIF au rendu. MediaPipe détecte les repères sur une copie de travail limitée à 1 280 px sur le côté long. Chaque centre d’œil est la moyenne de ses deux coins. L’application projette ces centres dans le repère de l’image pleine résolution, remet l’axe des yeux à l’horizontale, fixe leur écart et centre leur milieu selon les réglages. Les quatre coins du carré sont vérifiés par transformation inverse. Ajuste les réglages si des zones rouges apparaissent. Le moteur attend un seul visage détecté. Cette transformation 2D ne corrige pas un profil ou un visage fortement incliné vers l’avant ou l’arrière.
- **Encoder.** Avec au moins deux photos, choisis la résolution et la cadence. [Mediabunny](https://mediabunny.dev/guide/writing-media-files) utilise WebCodecs et produit un MP4 H.264, avec une image par date et une durée de `nombre de photos ÷ cadence`. Un fichier illisible ou hors cadrage arrête le build et affiche son nom. Pour les HEIC non pris en charge par le navigateur, importe une copie JPEG en conservant le HEIC dans **Originals**.
- **Longues séries.** Une seule image source est décodée à la fois. L’encodeur attend le muxeur et le support d’écriture entre les images. Sur un navigateur avec OPFS inscriptible, le MP4 est écrit progressivement dans le stockage privé du site. Si cette API est indisponible, le mode mémoire est limité à 64 Mio. Utilise des lots datés plus courts si nécessaire. La fermeture de la page ne reprend pas un build interrompu. Les exports temporaires sur disque sont remplacés au prochain export réussi dans la session et ceux de plus de sept jours peuvent être nettoyés au prochain build. Exporte le MP4 dans Fichiers avant de fermer l’app.
- **Réutiliser dans le temps.** Les imports restent propres à la session. Les réglages sont conservés dans ce contexte local, et les mêmes valeurs alimentent le recadrage de test, l’assistant et le MP4. La PWA ne peut pas parcourir iCloud Drive automatiquement. Pour changer de téléphone, réinstalle la PWA, configure le raccourci et réimporte les originaux depuis Fichiers. Le cache peut être évincé. Remets l’app en ligne pour le reconstruire, et télécharge les originaux depuis iCloud avant de couper le réseau. [Politique de stockage WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/)

## Réglages et calendrier

Les préférences sont chargées au démarrage depuis le stockage de l’app. **Exporter les réglages** crée un JSON que tu peux enregistrer dans Fichiers. Le pont peut aussi sauvegarder dans `iCloud Drive/Everyday/settings.json`. Un fichier différent déjà présent crée un conflit. Archive-le avec Fichiers avant de renouveler la sauvegarde. La restauration valide l’intégralité du JSON et affiche un résumé avant de l’appliquer.

**Actualiser depuis iCloud Drive** demande au raccourci les noms des fichiers réellement présents dans **Originals**. Une date compte une fois même si elle contient plusieurs prises. Le total compte les fichiers photos acceptés, y compris les noms simples sans date. Le compteur de jours manquants part de la date de projet, ou de la première date trouvée si elle reste vide. La série courante peut se terminer hier lorsque la photo d’aujourd’hui n’a pas encore été prise. L’écran identifie le dernier inventaire reçu et ses données en cache. Pour une grande liste, le raccourci peut déposer le reçu dans le dossier **Bridge** au lieu de le copier.

## Tests navigateur

`npm test` couvre les transformations et limites du recadrage, les dates et doublons, la persistance, le protocole et les retours du pont, la récupération du brouillon et le cache de production. Le test Chromium facultatif utilise Playwright installé séparément et une caméra simulée, sans raccourci réel ni photo personnelle.

```sh
npm run build
EVERYDAY_PLAYWRIGHT=/chemin/vers/playwright/index.mjs node scripts/browser-smoke.mjs
```

Avec `EVERYDAY_TEST_PORTRAIT` pointant vers un JPEG d’essai déjà disponible localement, assez dégagé autour du visage, le test exerce aussi le recadrage MediaPipe, la capture assistée et l’export H.264 hors ligne. L’image reste hors du dépôt. Voir le [journal des versions](CHANGELOG.md).

## Validation sur iPhone 16 Pro

Utilise des photos d’essai et un dossier iCloud de test avant de configurer les vrais originaux.

1. **Safari et mode installé.** Ouvre l’URL HTTPS dans Safari, puis ajoute l’app à l’écran d’accueil. Ouvre-la depuis son icône et attends **Cache prêt** dans ce contexte. Refais les étapes caméra, partage et export au moins une fois depuis l’icône. Coupe le réseau, ferme et relance, puis teste le recadrage et le MP4 avec des fichiers déjà téléchargés sur l’iPhone.
2. **Caméra.** Cadre un texte asymétrique en portrait et en paysage. Compare l’aperçu et le JPEG intégré dans Fichiers. Contrôle dimensions, sens du texte, orientation et qualité. Recommence via le sélecteur natif. Relève le format et l’EXIF du fichier reçu. Refuse l’accès caméra, réautorise-le, puis quitte l’app avec la caméra ouverte et vérifie qu’elle se ferme.
3. **Archivage et reprise.** Annule la feuille de partage et relance l’app. Vérifie la capture restaurée. Essaie de sauvegarder vers un dossier de test indisponible ou lance un téléchargement de secours. Sauvegarde ensuite via le raccourci, ouvre le fichier et confirme. Ferme l’app après sauvegarde mais avant confirmation pour tester cette reprise. Réessaie la même capture et refuse le remplacement. Prends une deuxième photo le même jour et vérifie que les deux originaux ont des noms distincts. Vérifie la synchronisation iCloud depuis un autre appareil.
4. **Alignement.** Importe plusieurs JPEG, un JPEG avec orientation EXIF et un HEIC. Essaie des portraits inclinés et décentrés, une image sans visage et une avec deux visages nets. Vérifie qu’un cadrage hors limites est signalé, que l’export recadré s’ouvre et que l’original n’a pas changé.
5. **Pont et sauvegardes.** Suis les [essais du pont](docs/SHORTCUTS-BRIDGE.md#essais-sur-le-16-pro), notamment la photo pleine taille depuis l’app installée, le retour vers Safari, les conflits et l’inventaire iCloud.
6. **MP4.** Importe dix photos de dates distinctes et un onzième fichier en doublon. Vérifie le fichier retenu. Avec dix dates à 10 i/s, contrôle une durée de 1 s, l’ordre des images, l’ouverture et la recherche dans la vidéo depuis Fichiers. Essaie 1080p à 30 i/s, annule un build, puis relance. Monte graduellement à des lots de plusieurs centaines et à 3 653 photos variées. Garde l’app au premier plan lors de la mesure. Vérifie le nombre d’images et la durée, ainsi que le partage et l’espace disponible.

Safari 26 documente la prise en charge du flux d’écriture de fichiers. Everyday teste à l’exécution l’accès au stockage et les réglages H.264. Les essais automatisés de bureau ne valident pas le capteur du 16 Pro, les différences entre Safari et l’app installée, les décisions du sélecteur natif, le transfert vers Raccourcis, ni la mémoire et le comportement thermique d’une longue session sur iOS. [Notes WebKit pour Safari 26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)
