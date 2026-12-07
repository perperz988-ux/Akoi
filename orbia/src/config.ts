// World scale (metres). The planet is a smooth signed-distance field around the origin.
export const SEA_R = 700;          // ocean surface radius
export const MIN_H = -75;          // deepest ocean floor (relative to sea)
export const MAX_H = 150;          // highest peaks
export const CORE_R = SEA_R - 110; // unbreakable core below this
export const ATMO_H = 260;         // atmosphere thickness above sea
export const ATMO_R = SEA_R + ATMO_H;
export const CLOUD_R = SEA_R + 125;
export const CHUNK = 32;           // chunk edge in voxels (1 voxel = 1 m)
export const DAY_LENGTH = 720;     // seconds for a full day/night cycle
export const GRAVITY = 24;
