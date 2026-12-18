/**
 * ====================================================================
 * APPLICATION : OùQAC - Outillage
 * FICHIER : eslint.config.js
 * RÔLE : Configuration d'ESLint (analyse statique du JavaScript)
 * ====================================================================
 * Lancer : npm run lint
 * Règles de base d'ESLint (js.configs.recommended) : variables non définies,
 * variables inutilisées, code inatteignable, etc.
 **/

import js from '@eslint/js';
import globals from 'globals';

export default [
    // Fichiers ignorés : dépendances, tutoriels de prise en main, sorties locales
    { ignores: ['node_modules/', 'Prise en main/', 'brag-output-*/'] },

    js.configs.recommended,

    // Variables et imports inutilisés : simple alerte pour l'instant (code existant à nettoyer
    // par étapes). Les autres règles, dont no-undef, restent des erreurs qui font échouer la CI.
    { rules: { 'no-unused-vars': 'warn' } },

    // Code du navigateur : modules ES + Leaflet chargé par balise <script> (variable globale L)
    {
        files: ['admin/**/*.js', 'communaute/**/*.js', 'shared/**/*.js', 'tests-utilisateurs/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: { ...globals.browser, L: 'readonly' }
        }
    },

    // Scripts classiques (pas de modules) : enregistrement de la PWA et service worker
    {
        files: ['communaute/js/pwa.js'],
        languageOptions: { sourceType: 'script' }
    },
    {
        files: ['communaute/precache.js'],
        languageOptions: { sourceType: 'script', globals: { ...globals.serviceworker } }
    },
    {
        files: ['communaute/sw.js'],
        languageOptions: {
            sourceType: 'script',
            globals: { ...globals.serviceworker }
        }
    },

    // Tests : exécutés par Node
    {
        files: ['tests/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: { ...globals.node }
        }
    },

    // Outils et configuration exécutés sous Node
    {
        files: ['eslint.config.js', 'scripts/**/*.mjs'],
        languageOptions: { sourceType: 'module', globals: { ...globals.node } }
    }
];
