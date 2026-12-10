import type * as THREE from 'three';
import type { World } from './world';
import type { Input } from './input';
import type { Player } from './player';
import type { Peds } from './npc';
import type { Traffic } from './traffic';
import type { Vehicle } from './vehicle';
import type { Combat } from './combat';
import type { Fx } from './fx';
import type { Hud } from './hud';
import type { Phone } from './phone';
import type { Interiors } from './interiors';
import type { CameraRig } from './camera';
import type { Pickups } from './pickups';
import type { Jobs } from './jobs';
import type { Actor } from './actor';

export const CHEAT_DEFAULTS = {
  god: false, infAmmo: false, jetpack: false, moon: false, superJump: false, superSpeed: false, bigHead: false, giant: false, tiny: false,
  neverWanted: false, explosivePunch: false, flyingCars: false, slowmo: false, riot: false, dance: false, carRain: false, nitro: false,
  strongCar: false, superPunch: false, pedsArmed: false, chaos: false,
};
export type Cheats = typeof CHEAT_DEFAULTS;

export interface Ctx {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer;
  world: World; input: Input; player: Player; peds: Peds; traffic: Traffic; vehicles: Vehicle[]; combat: Combat; fx: Fx;
  hud: Hud; phone: Phone; cam: CameraRig; pickups: Pickups; jobs: Jobs; interiors: Interiors;
  actors: Actor[];
  cheats: Cheats;
  wanted: number; wantedSeen: number; wantedLose: number;
  time: number; timeScale: number; timeSpeed: number; paused: boolean;
  gravity: number;
  density: { peds: number; traffic: number };
  stats: { kills: number; copsKilled: number; carsBlown: number; stunts: number; bestAir: number; cheats: number };
  shadows: boolean;
  addWanted(n: number): void;
  toast(msg: string, ms?: number): void;
  big(msg: string, color?: string, ms?: number): void;
  save(): void;
}
export const G = { cheats: { ...CHEAT_DEFAULTS } } as Ctx;
