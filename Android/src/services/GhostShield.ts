import { registerPlugin } from '@capacitor/core';

export interface GhostShieldStatus {
  active: boolean;
  proxyPort?: number;
  error?: string;
}

export interface GhostShieldStartOptions {
  dohProvider?: string;
  splitDelay?: number;
  splitSize?: number;
}

export interface GhostShieldPluginInterface {
  startShield(options?: GhostShieldStartOptions): Promise<GhostShieldStatus>;
  stopShield(): Promise<GhostShieldStatus>;
  getStatus(): Promise<GhostShieldStatus>;
}

export const GhostShield = registerPlugin<GhostShieldPluginInterface>('GhostShield');
