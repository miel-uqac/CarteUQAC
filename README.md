# 🗺️ OùQAC - Le GPS Universitaire Open Source

[![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)](#)
[![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white)](#)
[![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](#)
[![Leaflet](https://img.shields.io/badge/Leaflet-199900?style=flat-square&logo=leaflet&logoColor=white)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![CI](https://github.com/miel-uqac/OuQAC/actions/workflows/ci.yml/badge.svg)](https://github.com/miel-uqac/OuQAC/actions/workflows/ci.yml)

**OùQAC** est une application web cartographique interactive conçue pour simplifier la navigation sur le campus de l'UQAC (Université du Québec à Chicoutimi). Pensez-y comme le "Google Maps" interne de l'université.

Le projet se divise en deux parties distinctes : une **interface communauté (Mobile-First)** fluide et intuitive et un **Panel Administrateur** complet pour éditer le réseau de navigation (nœuds, chemins, accessibilité).

---

## 🚀 Essayer l'application

OùQAC est une **Progressive Web App (PWA)** fonctionnant entièrement côté client. **Il n'y a aucune installation requise.**

👉 **[Ouvrir l'Application](https://miel-uqac.github.io/OuQAC/)**

### Version du projet libre 8WEB101 (automne 2026)

Le lien ci-dessus sert la branche `main`, c'est-à-dire la version d'origine. Les améliorations de l'équipe du projet libre vivent sur la branche `projet-libre-8web101`, publiée sur un fork :

👉 **[Ouvrir la version du projet libre](https://maleaubsn.github.io/OuQAC/)** : [panel communauté](https://maleaubsn.github.io/OuQAC/communaute/) et [panel administrateur](https://maleaubsn.github.io/OuQAC/admin/)

Ce fork ([MaleauBSN/OuQAC](https://github.com/MaleauBSN/OuQAC)) se resynchronise automatiquement avec ce dépôt toutes les heures environ : il affiche toujours le dernier état de `projet-libre-8web101`, sans modification propre.

*Astuce : Sur iOS/Android, ouvrez le panel communauté dans Safari/Chrome et choisissez "Ajouter à l'écran d'accueil" pour profiter d'une expérience plein écran native.*

---

## ✨ Fonctionnalités Principales

### 📱 Panel Communauté (Interface Utilisateur)
* **Itinéraires Intelligents (Pathfinding) :** Utilisation de l'algorithme **A\*** (A-Star) pour calculer le chemin le plus court entre deux points.
* **Accessibilité PMR :** Option permettant d'exclure les escaliers et les chemins inadaptés aux personnes à mobilité réduite.
* **Filtres d'Environnement :** Possibilité de privilégier les trajets à l'intérieur (Indoor) ou à l'extérieur (Outdoor).
* **Navigation Multi-Étages :** Les cartes se mettent à jour automatiquement selon l'étage de l'itinéraire.
* **Générateur d'étapes :** Instructions textuelles de navigation (ex: "Prendre l'ascenseur", "Sortir du bâtiment", "Tourner à droite").
* **UX Native Mobile :** Animations fluides, "Swipe-down to close", Bottom Sheets, et interception du bouton retour d'Android via l'API History.

### 🛠️ Panel Administrateur (Éditeur de Carte)
* **Création de Graphe Visuel :** Placement de nœuds (salles, couloirs, ascenseurs) et de liaisons (chemins) directement sur la carte.
* **Propriétés Dynamiques :** Définition des règles pour chaque chemin (distance, intérieur/extérieur, PMR).
* **Gestion des étages :** Outil visuel pour lier des nœuds entre différents étages (via des marqueurs spécifiques).
* **Import/Export JSON :** Sauvegarde et chargement de la topologie du campus en un clic.
* **Validation du graphe :** Détection des nœuds isolés, morceaux déconnectés, liaisons d'étage incorrectes et salles injoignables en mode PMR, avec navigation directe vers l'élément fautif ([documentation](docs/validation-graphe.md)).

---

## 📸 Aperçus

| La Carte | Recherche & Lieux Courants | Sélection de l'Itinéraire | Trajet en Cours (GPS) |
| :---: | :---: | :---: | :---: |
| ![Aperçu Carte](./images/captures/capture-carte.png) | ![Aperçu Recherche](./images/captures/capture-recherche.png) | ![Aperçu Itinéraire](./images/captures/capture-itineraire.png) | ![Aperçu Trajet](./images/captures/capture-trajet.png) |

---

## 🏗️ Architecture et Technologies

Ce projet a fait le choix de la légèreté et de la performance en s'affranchissant de frameworks lourds. 

* **Frontend :** Vanilla JavaScript (ES6 Modules), HTML5, CSS3 (Variables, Flexbox).
* **Cartographie :** [Leaflet.js](https://leafletjs.com/) pour le rendu de la carte et la gestion spatiale.
* **Architecture :** Modèle MVC (Model-View-Controller) côté client avec une gestion d'état centralisée (`state.js`).
* **Hébergement :** GitHub Pages.

---

## 📚 Documentation & Wiki

Étant donné la complexité de certaines mécaniques (notamment le système de graphes, l'algorithme A*, et la logique de filtrage multi-étages), une documentation détaillée est à votre disposition.

Pour comprendre le code en profondeur, l'architecture des données JSON, ou savoir comment modifier le comportement de la carte, **[consultez notre Wiki complet ici](../../wiki)**.

---

## 🤝 Contribuer au projet

L'application utilisant des modules JavaScript (ES6), elle doit obligatoirement être exécutée sur un serveur local pour fonctionner correctement lors du développement (afin d'éviter les erreurs de sécurité CORS).

Voici les étapes pour installer et modifier le projet sur votre machine :

### 1. Prérequis : Installer Python
Pour faire tourner un petit serveur local très facilement, nous utilisons Python. Si vous ne l'avez pas encore, téléchargez-le et installez-le depuis le site officiel : [python.org](https://www.python.org/downloads/). 
*(Attention : sur Windows, n'oubliez pas de cocher la case "Add Python to PATH" lors de l'installation).*

### 2. Installation et Lancement
1. **Cloner ou télécharger le dépôt :**
   ```bash
   git clone https://github.com/Miel-UQAC/OuQAC.git
   ```
2. **Ouvrir le dossier :** Accédez au dossier racine du projet que vous venez de récupérer (le dossier `OuQAC`).
3. **Ouvrir un terminal** à l'intérieur de ce dossier.
4. **Héberger le projet en local** en tapant la commande suivante :
   ```bash
   python -m http.server
   ```
   *(Note : sur certains systèmes, la commande peut être `python3 -m http.server`)*
5. **Ouvrir l'application :** Lancez votre navigateur et allez à l'adresse `http://localhost:8000`. Vous pourrez y voir le site et naviguer vers `/communaute/` ou `/admin/`.

### 3. Tests et analyse statique
Les tests (validateur de graphe, PWA, lieux courants, liens) utilisent le lanceur intégré à Node.js (version 20.19 ou plus). L'analyse statique utilise ESLint, qui s'installe avec `npm` :
```bash
npm install     # une seule fois : installe ESLint
npm test        # node --test tests/*.test.js
npm run lint    # ESLint sur tout le code
```
Ces deux commandes sont aussi exécutées automatiquement par GitHub Actions (`.github/workflows/ci.yml`) à chaque pull request.

### 4. Branches et pull requests
On ne travaille jamais directement sur `main`. Chaque travail se fait sur une branche `feat/…`, `fix/…`, `docs/…` ou `chore/…` créée depuis `projet-libre-8web101`, puis proposée par pull request vers cette même branche, une fois que `npm test` et `npm run lint` passent.

### 5. Mode hors ligne (PWA)
Le panel communauté fonctionne hors ligne grâce à un service worker (`communaute/sw.js`) qui garde en cache la page, le graphe et les plans. Après avoir **modifié un plan SVG** ou **ajouté/renommé un fichier** du panel, incrémentez `CACHE_VERSION` dans `communaute/sw.js` et mettez à jour `PRECACHE_URLS`, puis vérifiez :
```bash
node --test tests/pwa.test.js
```
Pendant le développement, cochez « Update on reload » dans l'onglet *Application > Service workers* des outils de développement. Détails : [docs/pwa.md](docs/pwa.md).

📖 **Avant de plonger dans le code :** Pour bien comprendre la structure des fichiers, le rôle de chaque dossier et la logique globale, **[consultez la page Architecture de notre Wiki](../../wiki/Architecture-d'OùQAC)**.

---

## 📄 Licence

Ce projet est sous licence MIT - voir le fichier [LICENSE](LICENSE) pour plus de détails.

---

## 👨‍💻 Auteur

**Baptiste Crepon** - *Créateur & Développeur Principal*
[![GitHub](https://img.shields.io/badge/GitHub-100000?style=flat-square&logo=github&logoColor=white)](https://github.com/baptcrp) 

### Équipe du projet libre (cours 8WEB101, UQAC)
Malo Besson ([MaleauBSN](https://github.com/MaleauBSN)), Nicolas Derouet ([SKamRa](https://github.com/SKamRa)), William Lefebvre ([WilliamLefebvreAlma](https://github.com/WilliamLefebvreAlma)) et Noé Devemy ([no-wayyy](https://github.com/no-wayyy)).

*Un grand merci à l'UQAC et à ses étudiants pour l'inspiration derrière ce projet.*
