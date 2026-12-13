# Everyday - Bridge sur iPhone

Le pont est facultatif. La feuille de partage et le téléchargement de la capture restent disponibles. Le raccourci ci-dessous fonctionne sur les fichiers de **iCloud Drive → Everyday**. Crée **Originals**, **Exports** et **Bridge** dans ce dossier avec Fichiers. Garde le raccourci d’archivage par feuille de partage si tu l’utilises déjà.

## Transport et confidentialité

Everyday prépare les octets, le Base64 et le SHA-256 avant d’activer **Copier et ouvrir Raccourcis**. Ce bouton écrit le texte dans le presse-papiers. Si iOS ne permet pas de lancer le raccourci dans la même interaction, touche **Ouvrir Raccourcis** après la confirmation de la copie. La photo et la requête restent en attente pendant ce transfert. L’écriture du presse-papiers passe directement par le geste utilisateur. [WebKit — Async Clipboard API](https://webkit.org/blog/10855/async-clipboard-api/)

La requête utilise `shortcuts://x-callback-url/run-shortcut` avec `name=Everyday%20-%20Bridge`, `input=clipboard`, `x-success`, `x-error` et `x-cancel`. Les URLs ne transportent que le nom fixe, le type de retour, un ID aléatoire et un statut compact. Les noms de photos, empreintes, réglages et listes restent dans les reçus locaux. Les erreurs inattendues générées par iOS peuvent inclure un diagnostic système. Everyday retire les paramètres du retour de l’historique et ne les affiche pas. [Apple — URL Shortcuts](https://support.apple.com/en-gw/guide/shortcuts/apd624386f42/ios) · [Apple — x-callback-url](https://support.apple.com/en-asia/guide/shortcuts/apdcd7f20a6f/ios)

La copie initiale de la PWA est un texte ordinaire accessible aux apps autorisées et potentiellement au Presse-papiers universel. L’API web ne propose pas les options **Local Only** et **Expire At**. Pour préserver le presse-papiers, le raccourci compare l’empreinte du texte actuel à celle de la requête juste avant de le remplacer par un reçu temporaire local. Cette comparaison et la copie sont deux actions distinctes. Après une interruption, le contenu peut rester présent. Tu peux alors copier toi-même une chaîne anodine ou utiliser le partage au prochain essai. [Apple — options de Copy to Clipboard](https://support.apple.com/en-mz/guide/shortcuts/apd081d9d61f/ios)

La PWA et Safari peuvent avoir des stockages séparés. Un retour Safari sans requête correspondante ne donne aucun accès à la capture dans l’app d’accueil. Rouvre Everyday depuis son icône et importe ou colle le reçu dans la session d’origine. Si la requête a expiré, vérifie manuellement dans Fichiers ou relance le transfert de la même capture. Le nom et les octets sont stables d’une tentative à l’autre. Un retour ou reçu n’est pas une preuve authentifiée et ne supprime jamais le brouillon. Le bouton **Fichier vérifié** reste nécessaire.

## Protocole v1

Entrée dans le presse-papiers, JSON sur une ligne :

```json
{"v":1,"command":"ping","id":"80e5f34b-b2c4-41d5-b87f-7bb5987a7466","issuedAt":"2026-12-13T20:00:00.000Z","payload":{}}
```

| Commande | Objet `payload` de la requête |
| --- | --- |
| `ping`, `loadSettings`, `getStatistics`, `listPhotos` | Objet vide |
| `checkToday` | `date`, date locale calculée par la PWA, `YYYY-MM-DD` |
| `archivePhoto` | `filename`, `mime`, `bytes` entier, `captureId` UUID, `sha256` hexadécimal minuscule, `base64` standard sans retours de ligne |
| `saveSettings` | `json` texte JSON des réglages, `bytes` entier UTF-8, `sha256` hexadécimal minuscule |

Réponse textuelle pour **Stop and Output**, renvoyée dans `result` par Apple via `x-success`. Ne lui ajoute aucun autre champ :

```json
{"v":1,"command":"ping","id":"80e5f34b-b2c4-41d5-b87f-7bb5987a7466","status":"receipt"}
```

Utilise `receipt` si le reçu est dans le presse-papiers ou `files` s’il est dans Fichiers. Pour un refus avant la production de reçu, utilise un statut compact comme `invalid`. Les retours système `x-error` et `x-cancel` sont traités à part. Le reçu JSON, à remettre localement par presse-papiers ou par Fichiers, a cette structure :

```json
{"v":1,"command":"ping","id":"80e5f34b-b2c4-41d5-b87f-7bb5987a7466","status":"ok","payload":{}}
```

| Commande | Statut et objet `payload` du reçu |
| --- | --- |
| `ping` | `ok`, objet vide |
| `archivePhoto` | `archived` ou `alreadyArchived`, avec `filename`, `mime`, `bytes`, `captureId`, `sha256`. Le nom, le nombre d’octets et le hash viennent du fichier relu. Le type et l’ID viennent de la requête validée. |
| `saveSettings` | `saved` ou `alreadySaved`, avec `filename: "settings.json"`, `bytes`, `sha256` relus |
| `loadSettings` | `ok`, avec `filename: "settings.json"`, `json` texte, `bytes`, `sha256` relus |
| `checkToday`, `getStatistics`, `listPhotos` | `ok`, avec `files`, liste de noms de fichiers simples. Pour `checkToday`, garde seulement les noms de la date demandée. |
| Refus ou échec prévu | `invalid`, `conflict`, `missing`, `io` ou `cancelled`, objet vide |

Les reçus n’incluent ni Base64 photo ni chemin iCloud. La PWA associe les retours et reçus à l’ID de la requête locale, puis rejette les doublons et retours tardifs. Elle accepte aussi un reçu local avant le retour URL si la requête correspondante est toujours ouverte. Elle vérifie le nom du fichier, l’ID de capture, le nombre d’octets et l’empreinte attendue avant d’afficher qu’un reçu d’archive concorde.

## Construire le raccourci dans Raccourcis

Crée un raccourci nommé exactement **Everyday - Bridge** (tiret simple). Les noms anglais ci-dessous correspondent aux actions natives. Leur traduction peut varier selon la langue d’iOS. Il n’est pas nécessaire d’activer **Afficher dans la feuille de partage** pour ce raccourci. Dans les champs de fichiers, sélectionne les dossiers iCloud dans l’éditeur avec le sélecteur de dossier et garde les variables magiques en type **File** lors de la lecture ou du hachage des originaux. N’ajoute aucune action de conversion d’image.

### 1. Entrée et validation commune

1. **Get Text from Input** avec **Shortcut Input**. **Set Variable** `RequestText`. **Count** réglé sur **Characters**. **If** le texte est vide ou dépasse 11 190 000 caractères, arrête avec **Stop Shortcut**. Cette limite inclut les 8 Mio d’octets avant Base64 et l’enveloppe.
2. **Get Dictionary from Input** sur `RequestText`. **Get Dictionary Value** séparément pour `v`, `command`, `id`, `issuedAt` et `payload`. Donne des noms aux sorties avec **Set Variable**. Pour chaque champ utilisé ensuite, fais un **If** avec **has any value** avant son utilisation. Un JSON illisible peut déclencher le retour système `x-error`.
3. **If** `v` ne vaut pas numériquement 1, arrête. **Match Text** sur `id` avec `\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z`. **If** aucun résultat, arrête. **Match Text** sur `command` avec `\A(?:ping|archivePhoto|saveSettings|loadSettings|checkToday|getStatistics|listPhotos)\z`. **If** aucun résultat, arrête. Les ancres `\A` et `\z` empêchent notamment un retour de ligne final.
4. **Get Dates from Input** sur `issuedAt`. **Count** réglé sur **Items** et exige un seul résultat. **Get Item from List** en mode **First Item**. **Current Date**, puis **Adjust Date** pour soustraire 1 heure et, séparément à partir de la date actuelle, ajouter 1 minute. **If** la date de la requête est hors de cet intervalle, utilise le retour compact `invalid` décrit ci-dessous. Ne permets aucune écriture sur une demande périmée.
5. Ajoute un **If** par commande sur `command`. Chaque branche produit `ReceiptStatus` et `ReceiptPayload` avec **Set Variable**. Commence avec `ReceiptStatus` à `invalid` et **Dictionary** vide pour le payload. Pour un échec anticipé, tu peux utiliser directement **Text** avec `{"v":1,"command":"[Command]","id":"[ID]","status":"invalid"}` (insère les variables validées entre guillemets) puis **Stop and Output**. Sinon, utilise les conditions **If / Otherwise / End If** pour qu’une branche échouée ne descende jamais jusqu’à une écriture. Les sections suivantes indiquent où changer le statut. Toutes les branches produisant un reçu complet rejoignent la section 6.

### 2. Branche `ping`

Mets `ReceiptStatus` à `ok` avec **Text** puis **Set Variable**. Garde le **Dictionary** vide comme `ReceiptPayload`. Aucun accès à Fichiers.

### 3. Branche `archivePhoto`

1. **Get Dictionary Value** sur le payload pour `filename`, `mime`, `captureId`, `bytes`, `sha256`, `base64`. Utilise **Match Text** pour vérifier les champs texte. Pour `filename`, utilise exactement cette expression :

   ```regex
   \A[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])(?:_(?:[01][0-9]|2[0-3])[0-5][0-9][0-5][0-9]_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})?\.(?:jpg|jpeg|png|heic|heif|webp)\z
   ```

   Vérifie que les dix premiers caractères, extraits comme premier résultat de **Match Text** `\A[0-9]{4}-[0-9]{2}-[0-9]{2}`, sont une date réelle. Fais **Get Dates from Input** sur ces caractères puis **Format Date** avec format personnalisé `yyyy-MM-dd`, sans heure, et vérifie l’égalité avec la chaîne originale. Utilise le même motif UUID que pour `id` sur `captureId`. Si le nom se termine par un UUID suivi de l’extension, utilise **Match Text** avec le motif `[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?=\.[a-z]+\z)` et compare ce résultat au `captureId`. Vérifie `sha256` avec `\A[0-9a-f]{64}\z`. Utilise un **Dictionary** fixe de type extension → MIME (`jpg` et `jpeg` → `image/jpeg`; `png`, `heic`, `heif`, `webp` → `image/` suivi de l’extension). Utilise **Split Text** avec `.`, **Get Item from List** en mode **Last Item** et **Get Dictionary Value** pour comparer le MIME.
2. Vérifie avec **If** que `bytes` est entre 1 et 8 388 608. **Match Text** avec `\A[A-Za-z0-9+/]+={0,2}\z` sur le Base64. Mesure les octets comme dans l’encadré ci-dessous et compare à `bytes`. Fais **Base64 Encode** réglé sur **Decode** avec le texte reçu. Garde sa sortie comme fichier ou données, sans la convertir en image ou en texte. **Generate Hash** réglé sur **SHA256** avec cette sortie. **Change Case** en minuscules, puis compare à l’empreinte attendue avant toute écriture. Une erreur donne `invalid`.
3. **Get File from Folder** avec le dossier sélectionné **Everyday/Originals**, chemin `filename` validé et **Error If Not Found** désactivé. Si un fichier existe, ne le sauvegarde pas de nouveau. Vérifie son hash et sa longueur en section 3.5. Sélectionne `alreadyArchived` si tout concorde, `conflict` sinon.
4. Si le fichier manque, donne son nom avec **Set Name** sur la sortie binaire décodée et active **Don’t Include File Extension** pour éviter que Shortcuts ajoute une extension automatiquement au nom complet. Vérifie l’action avec un JPEG d’essai. **Save File** dans **Everyday/Originals**, sans **Ask Where to Save**, avec **Overwrite If File Exists** désactivé. Relis à nouveau par **Get File from Folder** sur le **nom exact attendu**, dans le dossier fixe. Ne te fie pas à la seule sortie de **Save File**. Si l’écriture est interrompue ou si l’app crée une copie avec suffixe, vérifie le chemin exact dans Fichiers et conserve les deux fichiers. Le raccourci ne supprime aucune copie. Si le chemin exact manque, renvoie `io`.
5. Sur le fichier **relu**, applique **Get Details of Files → Name** avec l’extension incluse, **Generate Hash → SHA256**, **Change Case → lowercase**, et **Base64 Encode → Encode**, sans sauts de ligne. Mesure ses octets comme ci-dessous. Compare le nom, les octets et l’empreinte obtenus à la requête. Si l’un diverge, renvoie `conflict`. Sinon, construis **Dictionary** pour `ReceiptPayload` avec `filename`, `bytes` (Number) et `sha256` relus, ainsi que `captureId` et `mime` précédemment validés. Mets `ReceiptStatus` à `archived` ou `alreadyArchived` selon la branche.

**Compter exactement les octets.** Pour un texte Base64 standard sans retours de ligne, utilise **Count → Characters**, puis **Match Text** avec `==\z` et à défaut `=\z`. Mets `Padding` à 2, 1 ou 0 en conséquence. **Calculate Expression** avec `[Characters] * 3 / 4 - [Padding]` donne la longueur décodée. Pour contrôler un fichier dans Fichiers, commence par **Base64 Encode → Encode** avec les sauts de ligne réglés sur **None**. Cette méthode évite les arrondis de l’affichage des tailles de fichiers.

### 4. Branches des réglages

- **saveSettings.** Lis `json`, `bytes` et `sha256` depuis le dictionnaire. **Count → Characters**, exige 1 à 4096 caractères, puis **Get Dictionary from Input** et **Get Dictionary Value → version**, exige `2`. Pour valider l’intégrité du texte, utilise **Base64 Encode → Encode** sans sauts de ligne sur le texte d’origine et mesure ses octets. **Base64 Encode → Decode** sur ce Base64 puis **Generate Hash → SHA256**. Compare les deux résultats à la requête avant toute écriture. **Get File from Folder** dans le dossier fixé **Everyday**, au chemin littéral `settings.json`, **Error If Not Found** désactivé. S’il existe, compare son SHA-256 et ses octets aux valeurs attendues. Une égalité permet `alreadySaved`. Un contenu différent donne `conflict` et conserve l’ancien fichier. Si absent, **Set Name** à `settings.json` sur le fichier décodé, **Save File** dans le dossier **Everyday**, **Overwrite If File Exists** désactivé, puis relis le chemin exact. Vérifie de nouveau le nom, SHA-256 et la longueur comme pour les photos, et donne `saved` seulement si tout concorde. Le dictionnaire du reçu contient le nom fixe, la longueur et l’empreinte relues.
- **loadSettings.** **Get File from Folder** avec le dossier fixé **Everyday** et le nom littéral `settings.json`, **Error If Not Found** désactivé. S’il manque, renvoie `missing`. Sur le fichier, **Generate Hash → SHA256**, **Change Case → lowercase**, **Base64 Encode → Encode** sans retours et mesure les octets. Si leur nombre dépasse 4096, renvoie `invalid`. **Get Text from Input** sur le fichier, puis **Get Dictionary from Input** pour vérifier que le fichier est lisible comme JSON. Construis **Dictionary** avec `filename`, `json` (texte lu), `bytes` (Number), `sha256`, et mets le statut à `ok`. La PWA valide le schéma et le hash du texte restauré puis demande confirmation avant d’appliquer les réglages. Pour remplacer une ancienne sauvegarde, déplace-la ou renomme-la toi-même dans Fichiers, puis relance **Sauvegarder dans iCloud Drive**.

### 5. Branches de l’inventaire

1. Pour `checkToday`, lis `date` depuis le payload et valide comme pour les dix caractères du nom ci-dessus. Les deux autres commandes utilisent le même inventaire complet.
2. **Get Contents of Folder** avec **Recursive** désactivé. Dans le champ dossier de l’action, sélectionne **Everyday/Originals** dans l’éditeur si le sélecteur est proposé. Si le champ n’accepte qu’une variable, place avant cette action **File**, touche son champ et sélectionne le dossier **Originals** dans Fichiers, puis passe la variable magique **File** à **Get Contents of Folder**. Dans la boucle suivante, **Get Type** sur l’élément de répétition, et ignore le type **Folder** (ou son libellé localisé). Ne parcours aucun sous-dossier.
3. Initialise **List** vide et **Set Variable** `FileNames`. **Repeat with Each** sur les fichiers. **Get Details of Files → Name** avec l’extension. **Match Text** avec `(?i)\A(?!.*\.\.)[a-z0-9][a-z0-9._ ()-]{0,118}\.(?:jpg|jpeg|png|heic|heif|webp)\z`. Pour `checkToday`, exige en plus le motif `\A[Date][. _-]` en insérant la variable validée. Pour chaque correspondance, **Add to Variable** `FileNames` avec le **nom en texte**, jamais le fichier. **End Repeat**. Vérifie avec **Count → Items** que la liste ne dépasse pas 10 000 et refuse une liste plus grande avec `invalid` sans la tronquer.
4. **Dictionary** avec clé `files` et valeur **Array** utilisant `FileNames`. Si ton éditeur enveloppe la variable magique dans une liste imbriquée, utilise **Set Dictionary Value** du dictionnaire sur la clé `files` avec la variable **List** entière. Vérifie que la sortie est `{"files":["2026-12-13.jpg"]}` ou `{"files":[]}`, pas une chaîne ni un double tableau. Mets le statut à `ok`.

### 6. Retour commun

1. **Dictionary** avec `v` Number 1, `command` Text, `id` Text, `status` Text `ReceiptStatus`, et `payload` Dictionary `ReceiptPayload`. Pour une variable de dictionnaire, **Set Dictionary Value** permet de conserver le type. **Get Text from Input** sur ce dictionnaire pour obtenir `ReceiptText`. Vérifie au premier test que le texte commence par `{` et qu’il se relit avec **Get Dictionary from Input**. Une copie du reçu brut ne doit contenir aucun Base64 photo.
2. **Generate Hash → SHA256** sur `RequestText`. **Get Clipboard**, **Get Text from Input**, puis **Generate Hash → SHA256** sur ce texte. **Count → Characters** sur `ReceiptText`. Si le hash actuel et celui de la requête concordent et que le reçu fait au plus 131 072 caractères, **Copy to Clipboard** avec `ReceiptText`, **Local Only** activé et **Expire At** réglé via **Current Date → Adjust Date → Add 5 Minutes**. Place cette copie juste après la vérification. Mets le statut du retour compact à `receipt`.
3. Sinon, conserve le contenu actuel du presse-papiers. Crée le reçu avec **Text → Set Name** sous un nom commençant par `receipt-` et suivi de l’UUID validé et d’un suffixe horodaté (ex. **Format Date** personnalisé `yyyyMMdd-HHmmssSSS` sur **Current Date**) puis `.json`. **Save File** dans le dossier sélectionné **Everyday/Bridge**, sans écrasement et sans demander de chemin. Mets le statut compact à `files`. Si le reçu a été envoyé à Fichiers parce qu’il est volumineux, tu peux remplacer la requête avec le texte `Everyday — reçu enregistré dans Fichiers` seulement après avoir revérifié le hash du presse-papiers actuel contre celui de `RequestText`. Mets **Local Only** et une expiration sur ce texte aussi. La PWA limite un fichier de reçu à 1 Mio. Elle refuse les listes incomplètes ou de taille non prise en charge en conservant le dernier inventaire.
4. **Text** avec le JSON compact `{"v":1,"command":"[Command]","id":"[ID]","status":"[ReturnStatus]"}`. Insère uniquement ces champs validés. **Stop and Output** avec ce **Text**. Ne saisis aucune action **Open URLs** pour fabriquer les callbacks. L’URL `x-success` reçoit le résultat de **Stop and Output**. Annuler l’exécution ou refuser une permission peut produire `x-cancel` ou `x-error` selon iOS. Une interruption sans callback se récupère par le reçu de la même requête ou par Fichiers.

## Essais sur le 16 Pro

1. Depuis Safari, puis depuis l’icône installée, lance **Tester la connexion → Copier et ouvrir Raccourcis**. Teste aussi le second bouton **Ouvrir Raccourcis**. Reviens à la session d’origine et sélectionne **Lire le reçu du presse-papiers**. Accepte le collage si iOS demande l’autorisation. Essaie également le collage manuel et le reçu via Fichiers. Si Safari s’ouvre à la place, confirme que son stockage ne valide rien dans la PWA.
2. Sauvegarde des réglages d’essai, change une valeur, charge la sauvegarde, vérifie le résumé et applique-la. Essaie une sauvegarde différente avec `settings.json` encore présent. Le raccourci doit renvoyer un conflit. Vérifie aussi l’import/export manuel et un fichier invalide.
3. Prends une photo d’essai avec la caméra intégrée, puis via le sélecteur haute résolution. Compare la longueur et le SHA-256 du fichier enregistré aux valeurs vérifiées dans le raccourci. Vérifie particulièrement la photo pleine taille dans l’app installée. Jusqu’à 8 Mio reste une limite de l’app, pas une garantie iOS. Annule une ouverture, interromps un transfert et refais la même capture jusqu’au reçu `alreadyArchived`. Avec un fichier de test de même nom mais d’empreinte différente dans Originals, le raccourci doit renvoyer `conflict`. Vérifie que **Fichier vérifié** est toujours manuel.
4. Mets deux photos distinctes du même jour dans Originals et rafraîchis le calendrier. Un seul jour doit être marqué. Essaie un inventaire vide, un reçu déposé dans Bridge, puis une relance sans réseau. Vérifie séparément la disponibilité et la synchronisation des fichiers iCloud.
5. Active le guide, le recadrage prévu et l’assistant. Vérifie en portrait/paysage, avec et sans miroir et avec image de référence. Active ensuite la capture automatique. Vérifie qu’elle attend la stabilité, conserve une photo non recadrée à examiner et n’ouvre pas Raccourcis. Passe à une autre app pour vérifier l’arrêt du flux. La pose 3D et la taille apparente sont des estimations. Le polygone du recadrage correspond au calcul 2D et doit être évalué séparément.
