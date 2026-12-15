import { writable } from 'svelte/store';

// Partagé avec le bouton Retour d'Android et l'historique du projet.
export const currentMenu = writable<HTMLElement | null>(null);
