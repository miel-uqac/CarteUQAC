# Poids des plans au démarrage (W6)

Mesures du 10 décembre 2026, panel communauté, premier chargement sans cache
(Chrome, serveur local `python -m http.server`, donc **sans compression gzip**).

## Ce qui est téléchargé

| | Avant | Après `npm run plans:optimiser` |
|---|---|---|
| Plans affichés à l'ouverture (page) | 1 626 Ko | 784 Ko |
| Précache du service worker (58 fichiers) | 22 124 Ko | 6 421 Ko |
| dont plans SVG (18 fichiers) | 21 135 Ko | 5 432 Ko |
| Plans servis au public (`plans/pp`, `plans/couleur`) | 23,2 Mo | 6,4 Mo |

## Chargement par niveau

La page ne charge déjà que les plans du niveau affiché : Leaflet ne crée l'image
d'un calque (`L.imageOverlay.rotated`) qu'au moment où il est ajouté à la carte
(`setFloor` dans `communaute/js/map.js`). Les autres niveaux sont téléchargés à
leur premier affichage.

Le gros du poids venait du **service worker**, qui télécharge tous les plans dès
la première visite pour que l'application marche hors ligne (choix voulu, voir
`docs/pwa.md`). Pour ne pas casser ce fonctionnement, W6 réduit le poids des
fichiers au lieu de retirer les plans du précache.

Piste si l'équipe veut aller plus loin : ne précacher que les plans du pavillon
Principal et mettre les autres en cache à leur premier affichage. Le hors-ligne
deviendrait partiel (seuls les niveaux déjà vus seraient disponibles).

## Optimisation (svgo)

`scripts/optimiser-plans.mjs` passe svgo sur `plans/pp/*.svg` et
`plans/couleur/**/*.svg` :

- `viewBox`, largeur et hauteur conservés : le calage des plans ne change pas ;
- coordonnées arrondies au centième d'unité (moins de 1 cm sur le terrain) ;
- images base64 recollées (les `&#xA;` des plans « cropped » bloquaient svgo).

Les originaux de PH et PSS (`plans/ph`, `plans/pss`) ne sont pas touchés :
`colorier-plans.mjs` lit leur texte.

Vérification : chaque plan a été dessiné avant et après sur un canvas de 1600 px
de large. Mêmes dimensions ; moins de 0,15 % des pixels changent nettement
(bords des traits lissés différemment), aucun élément ne disparaît.

## À refaire après une modification des plans

```
npm run plans:couleur      # si les plans PH ou PSS ont changé
npm run plans:optimiser
npm run precache
```
