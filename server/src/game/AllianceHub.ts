/**
 * The meeting point of everyone's alliance traffic: one-at-a-time changes to
 * an alliance, and news of each change for the members who are connected.
 * (Single process only, like the player locks.)
 */

import type { Alliance } from '@shared/types';
import type { AllianceStore } from '../store/AllianceStore';
import { withPlayerLock } from './locks';

/** Called with the alliance as it is now, or null when the player is no longer in one. */
export type AllianceListener = (alliance: Alliance | null) => void;

export class AllianceHub {
  private listeners = new Map<string, AllianceListener>();

  constructor(readonly store: AllianceStore) {}

  watch(playerId: string, listener: AllianceListener): void {
    this.listeners.set(playerId, listener);
  }

  unwatch(playerId: string, listener: AllianceListener): void {
    if (this.listeners.get(playerId) === listener) this.listeners.delete(playerId);
  }

  /**
   * Run `task` with the saved alliance and nobody else changing it meanwhile.
   * The task saves through `publish`, `saveQuietly` or `disband`.
   */
  change<T>(allianceId: string, task: (alliance: Alliance | null) => Promise<T> | T): Promise<T> {
    return withPlayerLock(`alliance:${allianceId}`, async () => task(await this.store.get(allianceId)));
  }

  /** One at a time per name, so two founders cannot take the same one. */
  reserveName<T>(key: string, task: () => Promise<T>): Promise<T> {
    return withPlayerLock(`alliance-name:${key}`, task);
  }

  /** Save and tell every connected member (and those just removed). */
  async publish(alliance: Alliance, removed: string[] = []): Promise<void> {
    await this.store.save(alliance);
    for (const member of alliance.members) this.tell(member.id, alliance);
    for (const playerId of removed) this.tell(playerId, null);
  }

  /** Save a change only its author needs to know about. */
  saveQuietly(alliance: Alliance): Promise<void> {
    return this.store.save(alliance);
  }

  async disband(alliance: Alliance): Promise<void> {
    await this.store.remove(alliance.id);
    for (const member of alliance.members) this.tell(member.id, null);
  }

  private tell(playerId: string, alliance: Alliance | null): void {
    const listener = this.listeners.get(playerId);
    if (!listener) return;
    try {
      listener(alliance ? (JSON.parse(JSON.stringify(alliance)) as Alliance) : null);
    } catch (error) {
      console.error(`[alliances] could not notify ${playerId}`, error);
    }
  }
}
