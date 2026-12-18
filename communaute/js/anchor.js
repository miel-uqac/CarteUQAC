/**
 * ====================================================================
 * APPLICATION : OùQAC - Panel Communauté
 * FICHIER : anchor.js
 * RÔLE : Où dessiner le repère d'une salle (dans la salle, pas sur sa porte)
 * ====================================================================
 * * DESCRIPTION :
 * Dans le graphe, le point d'une salle est posé sur sa porte, relié par un seul
 * tronçon au point du couloir (médiane 1,5 m). Dessiné tel quel, le repère de
 * départ ou de destination se retrouve donc sur le seuil. Le plan ne décrit pas
 * la surface des salles ; on prolonge donc le tronçon couloir -> porte de quelques
 * mètres, vers l'intérieur. Seul l'AFFICHAGE du repère change : le calcul du
 * trajet, le toucher sur le plan et les données du graphe gardent le point d'origine.
 * Si le point du couloir est trop loin (tronçon long, direction peu fiable), on ne décale pas.
 * * FONCTIONS PRINCIPALES :
 * - insidePoint(room, corridor, options) : position d'affichage {lat, lng}.
 **/

const METERS_PER_DEGREE = 111320;

export const DEFAULT_SHIFT_METERS = 1.5;
export const MAX_LINK_METERS = 4;

export function insidePoint(room, corridor, { shiftMeters = DEFAULT_SHIFT_METERS, maxLinkMeters = MAX_LINK_METERS } = {}) {
    if (!room || !corridor) return room;
    const cos = Math.cos((room.lat * Math.PI) / 180);
    // Vecteur couloir -> porte, en mètres (x vers l'est, y vers le nord)
    const x = (room.lng - corridor.lng) * METERS_PER_DEGREE * cos;
    const y = (room.lat - corridor.lat) * METERS_PER_DEGREE;
    const length = Math.hypot(x, y);
    if (length < 0.05 || length > maxLinkMeters) return { lat: room.lat, lng: room.lng };
    return {
        lat: room.lat + (y / length) * shiftMeters / METERS_PER_DEGREE,
        lng: room.lng + (x / length) * shiftMeters / (METERS_PER_DEGREE * cos)
    };
}
