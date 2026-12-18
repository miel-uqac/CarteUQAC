# Plans du pavillon Alphonse-Desjardins (niveaux 0 à 7)

Les niveaux 3 à 7 viennent des PDF fournis dans `plans_prof/PH`. Les niveaux 0 à 2 existaient déjà.
Les identifiants (`ph_nv0` à `ph_nv7`) sont inchangés ; seul le nom affiché devient « Pavillon Alphonse-Desjardins (Nv N) ».

## Méthode de géoréférencement

1. Conversion de chaque PDF en SVG (`pdftocairo -svg`), fond transparent, dans `plans/ph/ph_nvN.svg`.
2. Recalage image par image sur `ph_nv2`, que l'équipe avait calibré : corrélation croisée normalisée sur
   une carte de densité (échelle + translation, sans rotation, les plans étant dessinés dans le même sens).
3. Conversion en coins `topLeft`, `topRight`, `bottomLeft` (WGS84) par transformation affine à partir de `ph_nv2`.
4. Contrôle : la même méthode, appliquée à `ph_nv0` et `ph_nv1` (calibrés par l'équipe), retrouve leurs coins à moins de 1 m.
   Le niveau 7 corrèle moins bien (0,38) ; son décalage maximal par rapport au niveau 2 est de l'ordre de 1,5 m (voir les coins dans `shared/js/config.js`).

## Plan disponible ne veut pas dire guidage disponible

`shared/js/buildings.js` distingue, par niveau : le **plan** (affichable) et le **guidage** (le graphe contient des nœuds
à ce niveau dans l'emprise du pavillon). Le sélecteur de niveau affiche « Plan seul » ou « Guidage ».
Aucune salle, liaison ni desserte d'ascenseur n'est inventée : aujourd'hui le graphe ne documente aucun nœud dans ce pavillon.
