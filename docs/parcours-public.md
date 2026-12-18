# Parcours public : règles de guidage et de navigation

Troisième passe sur la PWA publique (`communaute/`).

## Texte de marche
- Une consigne principale par étape (`title`), une seconde ligne facultative (`detail`) : repère reconnaissable, changement de niveau ou précision utile. Pas de répétition entre les deux.
- Les identifiants techniques (P2-C2, V1-Ext-Sortie-1) ne sont jamais affichés. `shared/js/places.js` fournit `publicLabel` et `publicPhrase` : numéro de salle réel, ou type de lieu fiable (entrée, sortie, passerelle, ascenseur, escalier).
- Changement de niveau : titre, détail, pictogramme (nom accessible compris) et bouton disent tous le niveau final, y compris pour deux niveaux d'ascenseur ou d'escalier enchaînés.
- Au changement de niveau, le pied fixe affiche « Je suis au niveau X » à la place de « Étape suivante » ; « Étape précédente » reste disponible.

## Trajet préservé
- « Je me suis perdu » puis « Choisir un autre départ » ne remplace rien tant qu'un nouveau départ n'est pas choisi : `state.previousTrip` garde départ, étape et préférence « sans escalier », et la session enregistrée reste celle du guidage (`getPersistedScreen`).
- Le nouveau départ recalcule vers la même destination avec la même préférence. Si le calcul échoue ou si Retour est utilisé, « Reprendre le trajet précédent » rétablit l'étape confirmée.
- Départ identique à la destination : « Tu es déjà à destination », « Terminer » en action principale, changement de départ en secondaire.

## Retour
- Une entrée d'historique est ajoutée dès qu'un écran autre que l'accueil s'ouvre ; Retour de la fiche et Retour du navigateur passent par le même chemin (`getPopAction`). Pendant le guidage, Retour du navigateur ne quitte pas la page.
- La racine du site redirige vers `communaute/` en conservant `?depuis=` / `?vers=`. `/admin/` reste accessible directement.

## Chargement
- `loadGraphData` renvoie un booléen et repart de zéro à chaque tentative. `boot()` (lien direct, trajet enregistré) ne s'exécute qu'une fois les données chargées, y compris après « Réessayer ».
- Le rechargement d'un lien direct pendant un guidage de la même session reprend le trajet en cours.

## Accessibilité
- Zone `role="status"` annonçant chaque étape ; le titre du nouvel écran prend le focus.
- Menus pavillon et niveau : Entrée ouvre et place le focus, flèches, Début, Fin, Échap (focus rendu au bouton).

## Petites aides (quatrième passe)
- **Fond de page :** la teinte de la carte (`#e9edf2`) remplace le blanc, et en PWA installée `viewport.js` prend la hauteur plein écran (`100lvh`) tant qu'aucun clavier n'est ouvert, pour supprimer la bande sous la barre d'accueil d'iOS.
- **Ma position** : recentre la carte et dessine un point approximatif, seulement dans un rayon de 1,2 km du campus. Elle ne sert jamais au guidage et n'est jamais envoyée.
- **Récents :** cinq derniers lieux guidés, locaux (`ouqac.recents.v1`), effaçables.
- **Durée :** `extras.js`, marche à 1,2 m/s (1,0 m/s sans escalier) plus 40 s + 10 s par niveau en ascenseur ou 25 s par niveau en escalier.
- **Vibration :** `navigator.vibrate` à chaque étape et à l'arrivée, désactivable dans l'aperçu ; non disponible sur iPhone.
- **Comment ça marche :** boîte de dialogue native (`<dialog>`), fermable avec Échap, focus rendu au bouton « ? ».

## Cinquième passe
- **Le plus proche :** toilettes, ascenseur et sortie en tête de la recherche vide. L'étage n'est pas détectable (le GPS ne le donne pas) : la référence est le niveau affiché ; on classe par écart de niveau puis distance (`rankNearest`).
- **Signaler un problème :** bouton dans l'aide, copie un message (version, départ, destination, étape, niveau) sans position ni donnée personnelle (`buildReport`).
- **Messages courts :** affichés en haut, sous la barre, pour ne plus couvrir la fiche.
- **Réglages d'affichage (aide) :** taille du texte (112,5 % ou 125 %), thème (auto, clair, sombre), contraste (auto, élevé, normal), via `data-text`, `data-theme`, `data-contrast` sur `<html>` et des variables CSS (`--surface`, `--inverse`). Gardés dans `ouqac.prefs.v1`.
- **Étape en grand :** bouton dans le bandeau du guidage, boîte plein écran avec les mêmes actions (suivant, précédent, arrivée).

## Sixième passe
- **Recherche tolérante (`searchPlaces`, `places.js`) :** les correspondances exactes passent d'abord ; seulement s'il n'y en a aucune, on accepte une faute de frappe par mot (deux au-delà de 7 lettres, aucune sous 4 lettres, inversion de deux lettres comptée pour une). Les mots qui contiennent un chiffre restent exacts : V2-1450 et V2-1451 sont deux salles.
- **Raccourcis de l'icône (`manifest.webmanifest`) :** `?action=toilettes`, `?action=ascenseur`, `?action=reprendre`. `parseActionParam` (`links.js`) n'accepte que cette liste fermée ; un lien de trajet (`depuis` ou `vers`) garde la priorité. Le plus proche attend la position (ou son refus) puis ouvre la fiche. Appui long sur l'icône : Android (Chrome) seulement, iOS ne propose pas de raccourcis de manifest.
- **Invite d'installation (`install.js`) :** invite native retenue sur Chrome et Android (`beforeinstallprompt`), étapes écrites sur iPhone (pas d'invite automatique), étapes du menu ailleurs. Le bandeau apparaît à la deuxième ouverture, sur l'accueil seulement, jamais si l'application est déjà installée ; « Plus tard » le masque 14 jours (`ouqac.prefs.v1`). La section reste toujours dans les réglages.
- **Arrêt intermédiaire :** depuis l'aperçu, « Ajouter un arrêt » ouvre le choix d'un lieu (mode `stop`). Le trajet vers l'arrêt est un trajet normal (`endNode` = l'arrêt, `finalNode` = la destination finale) ; à l'arrivée, « Continuer vers … » ouvre l'aperçu du second trajet, de l'arrêt vers la destination, avec la même préférence « sans escalier ». La destination finale est enregistrée (`finalId`) : un rechargement en cours de route ne la perd pas.
- **Zoom PC :** `zoomDelta` passe de 0,25 à 1 (boutons, clavier, double-clic) et `wheelPxPerZoomLevel` de 60 à 20 : avec `zoomSnap: 0`, un cran de molette ne donnait que 0,2 niveau, il en donne maintenant environ 0,6. Boutons + et - ajoutés, seulement avec un pointeur précis (`hover: hover` et `pointer: fine`).
- **Double toucher sur mobile :** `touch-action: manipulation` sur la page et les contrôles, et blocage de `gesturestart` (pincement de la page sur iOS). Le zoom de la carte, géré par Leaflet, n'est pas touché.
- **Pincement au trackpad (PC) :** Chrome et Firefox l'envoient comme une molette avec Ctrl (petits `deltaY`) : `map.js` l'intercepte et zoome en continu autour du curseur (0,02 niveau par pixel, recalcul toutes les 16 ms). Safari de bureau envoie des gestes (`gesturechange`) : zoom = départ + log2(échelle). Actif seulement avec un pointeur précis ; le tactile garde le pincement de Leaflet. Calculs purs dans `extras.js` (`zoomFromWheel`, `zoomFromGestureScale`).
- **Plans en couleur (PH et PSS) :** `npm run plans:couleur` (`scripts/colorier-plans.mjs`) génère `plans/couleur/ph|pss/*.svg`. Chrome dessine chaque SVG sur un canvas, les traits sont des murs, chaque pièce fermée est remplie d'une couleur de la palette du PP (jamais la même qu'une pièce voisine), et ce PNG est inséré sous le dessin d'origine dans une copie du SVG. Les originaux de `plans/` ne sont pas modifiés ; l'admin les garde. Le panel communauté les remplace via `planUrl` (`communaute/js/config.js`), le précache aussi. Plans avec fond gris (PH niveaux 0 à 2, PSS) : l'extérieur est le blanc relié au bord ; plans PDF (PH niveaux 3 à 7) : les trous des murs sont refermés (dilatation de 5 px) et une région de plus de 15 % de l'image est l'extérieur. Limites : une porte sans trait fusionne la pièce avec le couloir ; quelques pilastres sont colorés ; un mince liseré de couleur déborde parfois à l'extérieur des murs.
- **Étapes enchaînées vite :** si un cadrage animé (zoom ou glissement) est relancé alors qu'un autre court encore, `map.js` saute directement au cadrage final (`claimAnimation`). L'interruption d'un zoom animé laissait le tracé décalé du plan pendant environ une seconde, car le plan et le tracé ne sont pas animés par le même mécanisme de Leaflet.
- **Panneau latéral PC :** les écrans "fiche d'un lieu", guidage, "je me suis perdu" et arrivée s'ajustent à leur contenu (hauteur automatique, plafonnée à la fenêtre) au lieu de garder la hauteur fixe du téléphone, qui rognait le haut de l'écran d'arrivée (drapeau coupé). Un petit espace est ajouté en haut pour que le bandeau vert ne colle plus au bord. Vérifié à 800x600, 1000x560, 1000x650, 1280x720 et 1440x900 : aucun élément ne dépasse du panneau.
- **Marges du panneau PC :** 1,5 rem en haut et en bas (au lieu de 0,75 rem) et 1 rem de padding interne bas, pour que le contenu ne touche plus les bords de la fenêtre (Safari avec barres d'outils, zoom de page).
- **Haut du panneau PC :** tous les écrans ont 0,9 rem de padding haut (titre "D'où pars-tu ?", barre de recherche et son anneau de focus), pour que rien ne passe sous le bord arrondi du cadre.
- **Arrêter le guidage :** bouton "Arrêter" (rouge) dans la rangée secondaire de l'écran de guidage, à côté de "Voir le trajet" et "Je me suis perdu". Il demande une confirmation puis efface la session et revient à l'accueil (même effet que "Terminer"). Avant, seule l'arrivée ou la flèche retour permettait de quitter.
- **Aperçu avec arrêt :** les actions secondaires (changer le départ, changer ou retirer l'arrêt, changer la destination) sont groupées côte à côte et plus compactes ; avec un arrêt, l'aperçu prend toute la hauteur de la fiche, ce qui laisse environ 240 px à la liste des étapes à 360x740 (8 px avant).
- **Pop-up personnalisés :** `confirmDialog` (ui.js) remplace `window.confirm` (confirmation de l'arrêt du guidage : "Continuer" a le focus, "Arrêter" est rouge) ; les toasts ont une icône par type (info, succès, avertissement, erreur), restent plus longtemps pour les avertissements et sont annoncés en `role="alert"` ; l'erreur bloquante de chargement devient une carte avec titre, icône et bouton "Réessayer".
- **Zones blanches sur mobile :** le fond de la page est mi-carte (haut), mi-fiche (bas) au lieu d'un fond clair uni, les champs de texte n'ont plus l'apparence native de iOS (fond, ombre interne, anneau bleu), gardent 16 px minimum (pas de zoom automatique), et la page est replacée en haut si iOS la fait défiler à l'ouverture du clavier. Non vérifié sur un vrai iPhone : le clavier a été simulé en réduisant la fenêtre.
- **Plan visible pendant la recherche :** la fiche reste à mi-hauteur pendant la saisie (62 % de la zone visible quand le clavier réduit la fenêtre sous 440 px, au lieu de tout couvrir). Les résultats sont numérotés sur le plan (même ordre que la liste), le plan du meilleur résultat s'affiche (pavillon et niveau compris) et la carte se cadre dessus au-dessus de la fiche.
- **Test de bout en bout :** `npm run e2e` (scripts/e2e-parcours.mjs) rejoue accueil, recherche, fiche, départ, aperçu, guidage, "Arrêter" avec confirmation, sur téléphone puis PC, en vérifiant l'absence de débordement et d'erreur JavaScript. Il demande Chrome (CHROME_PATH) et n'est pas dans `npm test`.
- **Repère dans la salle, pas sur la porte :** dans le graphe, le point d'une salle est posé sur sa porte (les 68 salles ont un seul tronçon vers un point de couloir, à 1,5 m en médiane, 4,2 m au 90e centile). `anchor.js` (`insidePoint`) prolonge ce tronçon de 1,5 m vers l'intérieur pour dessiner les repères de départ, d'arrivée, de destination, de résultat de recherche et de dernier repère. Seul l'affichage change : le calcul du trajet, le toucher sur le plan et `graph.json` gardent le point d'origine. Pas de décalage si le point du couloir est à plus de 4 m (direction peu fiable). Limite : la direction vient du tronçon, pas de la forme réelle de la salle, donc une salle en angle peut être légèrement décalée ; le vrai remède serait de poser le point au centre de la salle dans l'admin.

## Septième passe (installation obligatoire, localisation)

- **Installation "obligatoire" :** aucun navigateur ne permet d'installer une PWA sans geste de l'utilisateur. On ne peut donc que barrer la route : sur téléphone et tablette (iOS, Android) ouverts dans un navigateur, un écran plein cadre "Installe OùQAC pour continuer" s'affiche à chaque ouverture (`gateDue` dans install.js). Android/Chrome : bouton qui lance l'invite native ; iOS et autres : les étapes écrites. Le reste de l'application est rendu inerte (`inert`) pendant ce temps. Jamais sur PC, ni dans l'application installée, ni avec `?nosw=1` (développement, tests).
- **Échappatoire :** le lien "Continuer dans le navigateur" lève l'écran pour la session de l'onglet (`sessionStorage`). Il est gardé exprès (`GATE_SKIPPABLE`, install.js) : sur Firefox ou en navigation privée, l'installation est impossible et l'écran bloquerait toute l'application, y compris pour quelqu'un qui cherche sa salle ou qui s'appuie sur un lecteur d'écran. Passer `GATE_SKIPPABLE` à `false` la retire.
- **Localisation demandée à chaque ouverture :** `locate({auto:true})` appelait `getCurrentPosition` à chaque chargement, donc le navigateur redemandait l'autorisation. Désormais la demande automatique n'a lieu que si l'autorisation est déjà accordée (Permissions API, état `granted`). Sinon, rien n'est demandé : on la donne en touchant "Ma position", ou via un raccourci "le plus proche" (toilettes, ascenseur, sortie), où la position est ce que la personne attend. Limite : un navigateur qui oublie lui-même l'autorisation à chaque session (Safari hors application installée) la redemandera au toucher de "Ma position".

## Huitième passe (transitions)

- **Plus de pop-up sec :** menus Pavillon et Niveau, dialogues (réglages, étape en grand, confirmation), bandeaux (reprise, installation, hors ligne), recouvrements (chargement, erreur, installation obligatoire), notes et erreurs de l'aperçu entrent et sortent en fondu avec un léger glissement ; les écrans de la fiche arrivent en fondu (la hauteur de la fiche s'animait déjà) ; boutons et lignes de liste ont un retour d'appui (`scale`) et de survol.
- **Technique (fin de style.css) :** entrée et sortie par `transition` avec `@starting-style` et `display ... allow-discrete` (Chrome 117+, Safari 17.4+, Firefox 129+). Sur un navigateur plus ancien (`@supports not`), repli : animation d'entrée par `@keyframes`, sortie immédiate. Les animations utilisent les propriétés `translate` et `scale`, qui s'ajoutent aux `transform` existants (centrage des panneaux, rotation de la carte) au lieu de les remplacer.
- **Accessibilité :** `prefers-reduced-motion` ramène toutes les durées à presque zéro (dialogues et fonds compris).
- **Mesuré dans Chrome :** ouverture d'un menu, opacité 0,16 à 30 ms puis 0,71 à 90 ms puis 1 ; fermeture 0,69 à 40 ms puis 0 avec `display: none` posé à la fin ; même profil pour le dialogue. Fluidité réelle non jugée sur un téléphone.

## Neuvième passe (clavier sur iPhone)

- **Bande claire au-dessus du clavier :** sur iPhone, la barre d'outils du clavier (flèches haut/bas et validation) flotte entre la page et le clavier, hors de la zone visible de la page ; le fond de la page y apparaissait en clair. Le fond de la page (`html`) est maintenant celui de la fiche, qui s'arrête juste au-dessus : la barre s'y fond. Cette barre grise elle-même est celle d'iOS : une page web ne peut pas la retirer.
- **La fiche ne saute plus :** `visualViewport` annonce d'un coup la nouvelle hauteur quand le clavier s'ouvre, et la fiche (collée au bas de la zone visible) montait sans transition. `#app` anime maintenant sa hauteur (0,28 s, `html.vv-animate`, activé après le premier calcul pour ne rien animer au chargement). Mesuré en réduisant la fenêtre de 844 à 520 px : 619, 547, 523, 520 px à 60, 120, 200, 300 ms.
- **Fiche de recherche plus petite avec le clavier :** 40 % de la zone visible, 13 rem au plus (11,5 rem si la zone est sous 440 px), au lieu de 56 % ; la carte reste visible au-dessus. Non vérifié avec le vrai clavier iOS.

## Dixième passe (chemin intérieur ou extérieur)

- **Choix dans l'aperçu :** trois boutons, « Intérieur » (défaut, comportement d'avant), « Le plus court » et « Extérieur ». Le moteur (`routeController.js`) savait déjà pénaliser (x15) les chemins du type non voulu ; il n'y avait pas d'interface. `any` ne pénalise rien. Le choix est gardé sur l'appareil (`prefs.environment`) et recalcule l'aperçu.
- **Limite des données :** le graphe actuel ne contient que 3 liaisons extérieures sur 237 (sorties vers la rue entre V1 et P1) : le choix ne change donc un trajet que lorsqu'un parcours passe par dehors. Plus de liaisons extérieures dans le graphe rendront ce choix plus parlant.

## Onzième passe (extérieur du campus et pavillons sans plan)

- **Fichier à part :** `graph/exterieur.json`, au même format de nœuds et de chemins que `graph.json`. Le graphe de l'équipe n'est pas modifié : `dataController.js` charge les deux et les fusionne. Si `exterieur.json` manque, l'application garde le graphe intérieur seul (avertissement dans la console).
- **Source :** export OpenStreetMap de la zone `MAP_BOUNDS` (`graph/sources/osm-campus.osm`, © contributeurs OpenStreetMap, licence ODbL). Les documents de l'UQAC (plan du campus d'octobre 2025, liste des pavillons) ont servi à identifier les pavillons et leurs lettres ; ils ne sont pas versionnés (liens dans la réponse de Malo, section 2 de la recherche du 2026-12-09).
- **Régénération :** `node scripts/extraire-exterieur.mjs` puis `npm run precache`. Le script garde les sentiers, trottoirs, escaliers et rues de service de la zone (pas les allées de stationnement ni les accès privés), simplifie les courbes à 3 m, ne retient que la partie reliée aux points d'ancrage, et écarte ce qui sort de la carte.
- **Raccords :** aux quatre repères extérieurs déjà documentés (P1-Sortie-1, P1-Rue-1, V1-Ext-Sortie-1, V1-Rue-1), à 7 à 24 m d'un chemin. Un trajet intérieur ne peut donc quitter le Pavillon principal que par ces sorties : c'est la limite actuelle, l'itinéraire vers le pavillon des arts, voisin du Principal, fait un grand tour par la rue de la Fondation parce que le passage direct n'est pas documenté. Documenter d'autres sorties dans le panel d'admin règle cela sans toucher au code.
- **Pavillons sans plan (10) :** A arts, B recherche sur le bois, F recherche forestière, G givrage, K culture des peuples autochtones Rio Tinto, M aréna, R Parc technologique, S sportif, T Rio Tinto (CURAL), U Promotion Saguenay. Chacun est un nœud « salle » posé sur le contour du bâtiment OSM, relié au chemin le plus proche (0 à 17 m), cherchable par son nom ou « pavillon A ». La fiche indique « plan intérieur non disponible ». Absents : D Grand Séminaire (hors de la zone de la carte), PS écomobilité et CE (bâtiments non nommés dans OSM, à placer à la main).
- **Hypothèses à connaître :** tous les chemins extérieurs sont à l'étage 1 ; seuls les escaliers sont exclus du mode « sans escalier » (OSM ne donne ni pente ni état de déneigement) ; les noms d'étapes extérieures restent génériques (« Chemin extérieur »).
- **Contrôles :** `tests/exterieur.test.js` (identifiants uniques, nœuds dans la carte, chemins valides, graphe fusionné connexe, chaque pavillon atteignable et cherchable) et un scénario `npm run e2e` (recherche du pavillon des arts, fiche, trajet depuis P1-6350).

## Douzième passe (fluidité pendant l'itinéraire)

Mesure faite dans Chrome (images par image) avant de corriger : la carte et la fiche ne saccadaient pas (écart maximal entre images 33 ms), mais trois changements se faisaient d'un coup, sans transition.
- **Changement de niveau :** le plan de l'étage claquait (retrait puis ajout). `setFloor` (`communaute/js/map.js`) fait maintenant un fondu enchaîné de 0,3 s : le plan qui part reste le temps du fondu. Mesuré : ancien plan 1 puis 0,33 à 150 ms, nouveau plan 0 puis 0,58, ancien retiré après le fondu. Le premier affichage au chargement reste immédiat.
- **Étape suivante ou précédente :** le titre, le détail et l'icône étaient remplacés d'un coup. Ils glissent maintenant de 14 px dans le sens du déplacement (vers la droite en avançant, vers la gauche en reculant) en 0,28 s ; la carte de l'étape reste en place et le premier affichage d'une étape ne glisse pas. Mesuré : opacité 0, 0,60, 0,96 puis 1 à 20, 100, 200 et 350 ms.
- **Repère de l'étape active :** il est recréé à chaque étape ; l'anneau grandit (0,6 à 1) et la flèche et la pastille se fondent en 0,32 s.
- **Glissement et rotation de la carte (version 2, sans calcul par image) :** une première version déplaçait la carte image par image en JavaScript (`panBy`), ce qui sollicite le thread principal pendant que le navigateur fait tourner un très grand conteneur. `glideRotated` (`communaute/js/map.js`) place maintenant la vue sur la destination tout de suite, puis le conteneur revient de l'ancienne position à la nouvelle par une transition CSS de `translate`, avec la même durée (`--rot-time`, 0,9 s) et la même courbe que la rotation : le navigateur anime les deux sur le compositeur, JavaScript ne fait plus rien pendant le mouvement. Pour que le décalage ne montre pas de coin vide, le conteneur tourné a 150 px de marge de plus de chaque côté (`GLIDE_SLACK`) ; au-delà de cette marge, ou sans rotation, on garde le glissement JavaScript.
- **Contrôles faits dans Chrome :** à chaque étape, la position à l'écran d'un point fixe du plan est identique juste avant le clic et à la première image après (aucun saut au départ, dix étapes de suite, étapes enchaînées comprises), le décalage `translate` revient à 0 et le point d'étape se retrouve au centre de la zone libre ou à l'extrémité du tronçon centré. Avec le processeur ralenti six fois, aucune image à plus de 34 ms.
- **Limite connue :** le gain réel se juge sur iPhone ; Chrome sans écran ne reproduit pas le coût de rasterisation de Safari. Le conteneur tourné est un peu plus grand (environ 1,6 fois plus de pixels sur un écran de 390 par 844), ce qui coûte de la mémoire graphique ; si l'iPhone le supporte mal, réduire `GLIDE_SLACK`.
- **Tracé :** le tronçon actif et son liseré apparaissent en fondu (0,35 s, classe `route-seg-in`) ; les autres tronçons restent tels quels pour ne pas clignoter à chaque étape.
- **Reste à juger sur téléphone :** la fluidité réelle sur iPhone, que la mesure en Chrome sans écran ne remplace pas.

## Treizième passe (retour d'une relecture externe de la version en ligne)

Cinq constats d'une relecture de la version en ligne, tous recontrôlés dans le code ou en navigateur, corrigés et couverts par `npm test` ou `npm run e2e`.
- **Lien vers un autre départ qui reprenait l'ancien trajet (haute) :** la condition de reprise contenait `|| state.previousTrip === null`, toujours vraie au démarrage ; une même destination avec un autre départ reprenait donc l'étape de l'ancien trajet. La règle est maintenant `shouldResumeOverLink` (`communaute/js/flow.js`) : on ne reprend que le même trajet (même destination, et départ identique ou absent du lien). Test unitaire à sept cas et scénario e2e « même lien : reprise, autre départ : aperçu avec le nouveau départ ».
- **Option « Sans escalier » recouverte à 360 x 640 (haute) :** mesuré : la zone défilante de l'aperçu tombait à 10 px et le pied fixe recouvrait la case ; elle n'était pas atteignable. L'option est maintenant dans l'en-tête de l'aperçu (toujours visible) et la fiche à mi-hauteur a un minimum de 28 rem pour loger en-tête et pied (sinon le pied sortait de l'écran). Le test e2e vérifie qu'un toucher au centre de la case l'active et que l'aperçu reste ouvert.
- **« 2 niveaux » ambigu (moyenne) :** le résumé dit « Du niveau 2 au niveau 4 » (départ et arrivée), ou « N niveaux visités » si départ et arrivée sont au même niveau.
- **Panneau d'accueil sur ordinateur (moyenne) :** au repos il se limite au champ de recherche ; il se déploie au clic dans le champ ou dès qu'il y a une saisie (`:has(#search-input:placeholder-shown)` et `:focus-within`, navigateurs de 2023 ou plus récents ; sinon il reste déployé comme avant). Non animé : la hauteur automatique ne se prête pas à une transition CSS.
- **Statut et libellé périmés (moyenne) :** `endTrip` vide la région de statut accessible ; dans les réglages, le bouton s'intitule « Signaler un problème » sans trajet identifiable (message sans lignes de départ, destination ni étape) et « Signaler un problème sur ce trajet » avec un trajet.
- **Limite :** à 360 x 640 le sélecteur « Intérieur / Le plus court / Extérieur » reste dans la zone défilante, donc visible après avoir agrandi la fiche seulement.

## Quatorzième passe (contrôle de l'échelle des plans)

Question posée : les pavillons autres que le Principal ont-ils la bonne échelle ? Outil ajouté : `?debug=1` (`communaute/js/debug.js`, chargé à la demande) dessine par-dessus la carte le contour OpenStreetMap de chaque bâtiment qui a un plan (rouge, `graph/sources/empreintes.json` produit par `node scripts/extraire-empreintes.mjs`) et le cadre de la page du plan d'après le calibrage (bleu pointillé), et affiche dans la console les tailles et le rapport de surface.
- **Résultat :** le dessin de chaque plan (Principal, Alphonse-Desjardins, Sciences Santé) épouse le contour OSM de son bâtiment : le calibrage est cohérent. Les bâtiments paraissent à des échelles différentes parce qu'ils le sont vraiment (contours OSM : 8 489 m2 pour le Principal, 1 557 m2 pour Alphonse-Desjardins, 945 m2 pour Sciences Santé).
- Le rapport page / bâtiment varie (2,08 ; 2,33 ; 2,57) à cause des marges des pages SVG, ce qui est sans effet sur l'échelle du dessin.
- L'affichage de contrôle ne marche qu'en développement : `graph/sources` n'est pas déployé.

## Quinzième passe (écran d'arrivée)

- **Tracé complet en vert :** à l'arrivée, le trajet reste affiché en entier, en vert (style « parcouru »), sur le niveau d'arrivée, et la carte est cadrée dessus (`drawRoute({ finished: true })` dans `communaute/js/routeLayer.js`, `redraw` et `openArrived` dans `main.js`). Sans trajet connu (reprise de session), on garde la vue d'ensemble du campus.
- **Pastille verte coupée :** la fiche d'arrivée faisait 10,75 rem, trop peu pour la pastille, le titre, le nom et le bouton. Elle fait maintenant 17,5 rem, ou 22 rem quand le bouton « Continuer vers... » est présent (arrêt suivant).
- Test e2e à 360 x 640 : tracé entièrement vert, pastille et bouton « Terminer » entièrement visibles.

## Seizième passe (menu d'itinéraire et recherche du départ)

- **Points du trajet cliquables :** dans l'aperçu, chaque ligne (départ, destination ou arrêt, destination finale) est un bouton d'au moins 44 px avec une flèche : départ vers « D'où pars-tu ? », destination vers la recherche, arrêt vers « Changer l'arrêt », destination finale vers la recherche (`point-from`, `point-to`, `preview-final-row` ; branchement dans `renderPreview`, `views/ui.js`).
- **Recherche du départ avec le clavier ouvert :** sur « D'où pars-tu ? », la fiche à mi-hauteur laissait seulement 50 px sous le champ quand la zone visible est basse. La consigne est masquée à ce moment-là et la fiche monte à 15 rem au plus, pour que le champ et au moins un résultat restent visibles. Test e2e à 390 x 420 (clavier simulé par la hauteur).
- **Limite :** le vrai clavier de l'iPhone n'a pas pu être essayé ; la simulation réduit la zone visible comme le fait le clavier.

## Dix-septième passe (recherche à l'épreuve de la saisie)

`normalizeText` (`shared/js/places.js`), commune à la recherche, aux liens `?depuis=`/`?vers=` et au départ, passe de NFD à NFKD et ramène à une forme unique : majuscules et minuscules, accents, caractères pleine largeur (« Ｐ３ »), ligatures (« ﬁ »), `ß`, `œ`, `æ`, `ø`, `ł`, tous les tirets (insécable, demi-cadratin, cadratin, moins), apostrophes courbes, espaces insécables et espaces de largeur nulle. Un code se trouve toujours avec ou sans espaces, tirets, points ou soulignés (`P3-3`, `p 3 3`, `P3_3`, `p33`). Quatre tests ajoutés dans `tests/places.test.js` (16 façons de taper P3-3, V2-1450, accents, apostrophes, requêtes vides ou numériques). La recherche de l'admin (`admin/js/views/ui.js`) reste celle de l'équipe, non modifiée.

## Dix-huitième passe (le clavier se superpose à la fiche)

Avant, le clavier réduisait la zone visible, donc la fiche rétrécissait (puis il fallait des règles de hauteur spéciales). Maintenant :
- `communaute/js/viewport.js` (`computeViewport`, testée dans `tests/viewport.test.js`) publie `--vvh` = hauteur de la fenêtre sans le clavier, `--kb` = hauteur du clavier et l'attribut `data-keyboard`. Un clavier est reconnu quand la zone visible perd plus de 120 px sans zoom au pincement.
- La fiche de recherche du départ, celle de l'arrivée (accueil, au clic dans le champ) et l'aperçu du trajet s'ouvrent à la grande taille (niveau `full`) ; le clavier passe par-dessus sans la redimensionner. Les listes ont un bas de page de la hauteur du clavier, pour défiler jusqu'au dernier résultat.
- Le champ de recherche est en haut de la fiche : il reste au-dessus du clavier.
- Android : `interactive-widget=overlays-content` dans la balise viewport pour que Chrome ne redimensionne plus la mise en page.
- Vérifié dans Chrome avec un clavier de 336 px simulé (la zone visible rétrécit, pas la fenêtre) : taille de la fiche inchangée, champ au-dessus du clavier. **Pas essayé sur un vrai iPhone ni sur Android.**
