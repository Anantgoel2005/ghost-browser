import { registerPlugin } from '@capacitor/core';

export interface GhostShieldStatus {
  active: boolean;
  error?: string;
}

export interface GhostShieldPluginInterface {
  startShield(): Promise<GhostShieldStatus>;
  stopShield(): Promise<GhostShieldStatus>;
  getStatus(): Promise<GhostShieldStatus>;
}

export const GhostShield = registerPlugin<GhostShieldPluginInterface>('GhostShield');
