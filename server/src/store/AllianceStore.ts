/**
 * Where alliances live. Like PlayerStore, an interface with an in-memory and
 * a MongoDB implementation.
 */

import mongoose, { Schema, type Connection, type Model } from 'mongoose';
import type { Alliance, AllianceSummary } from '@shared/types';
import { summarize } from '@shared/game/alliances';

export interface AllianceStore {
  get(id: string): Promise<Alliance | null>;
  save(alliance: Alliance): Promise<void>;
  remove(id: string): Promise<void>;
  /** Names are unique whatever the capitals. */
  findByName(name: string): Promise<Alliance | null>;
  /** Alliances to join: those with room first, then the strongest. */
  list(limit: number): Promise<AllianceSummary[]>;
  close(): Promise<void>;
}

export function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

function clone(alliance: Alliance): Alliance {
  return JSON.parse(JSON.stringify(alliance)) as Alliance;
}

function byAppeal(a: AllianceSummary, b: AllianceSummary): number {
  return Number(a.full) - Number(b.full) || b.medals - a.medals || b.members - a.members || a.name.localeCompare(b.name);
}

export class MemoryAllianceStore implements AllianceStore {
  private alliances = new Map<string, Alliance>();

  async get(id: string): Promise<Alliance | null> {
    const found = this.alliances.get(id);
    return found ? clone(found) : null;
  }

  async save(alliance: Alliance): Promise<void> {
    this.alliances.set(alliance.id, clone(alliance));
  }

  async remove(id: string): Promise<void> {
    this.alliances.delete(id);
  }

  async findByName(name: string): Promise<Alliance | null> {
    const key = nameKey(name);
    for (const alliance of this.alliances.values()) {
      if (nameKey(alliance.name) === key) return clone(alliance);
    }
    return null;
  }

  async list(limit: number): Promise<AllianceSummary[]> {
    const count = Math.floor(limit);
    if (!(count > 0)) return [];
    return [...this.alliances.values()].map(summarize).sort(byAppeal).slice(0, count);
  }

  async close(): Promise<void> {
    this.alliances.clear();
  }
}

interface AllianceDocument {
  allianceId: string;
  nameKey: string;
  members: number;
  medals: number;
  full: boolean;
  data: Alliance;
}

const allianceSchema = new Schema<AllianceDocument>(
  {
    allianceId: { type: String, required: true, unique: true },
    nameKey: { type: String, required: true, unique: true },
    members: { type: Number, default: 0 },
    medals: { type: Number, default: 0, index: true },
    full: { type: Boolean, default: false },
    data: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false }
);

export class MongoAllianceStore implements AllianceStore {
  private constructor(
    private readonly connection: Connection,
    private readonly alliances: Model<AllianceDocument>
  ) {}

  static async connect(uri: string, timeoutMs = 5000): Promise<MongoAllianceStore> {
    const connection = await mongoose
      .createConnection(uri, { serverSelectionTimeoutMS: timeoutMs })
      .asPromise();
    const alliances = connection.model<AllianceDocument>('Alliance', allianceSchema);
    await alliances.init();
    return new MongoAllianceStore(connection, alliances);
  }

  async get(id: string): Promise<Alliance | null> {
    const doc = await this.alliances.findOne({ allianceId: id }, { data: 1 }).lean();
    return doc ? doc.data : null;
  }

  async save(alliance: Alliance): Promise<void> {
    const summary = summarize(alliance);
    await this.alliances.updateOne(
      { allianceId: alliance.id },
      {
        $set: {
          nameKey: nameKey(alliance.name),
          members: summary.members,
          medals: summary.medals,
          full: summary.full,
          data: alliance,
        },
      },
      { upsert: true }
    );
  }

  async remove(id: string): Promise<void> {
    await this.alliances.deleteOne({ allianceId: id });
  }

  async findByName(name: string): Promise<Alliance | null> {
    const doc = await this.alliances.findOne({ nameKey: nameKey(name) }, { data: 1 }).lean();
    return doc ? doc.data : null;
  }

  async list(limit: number): Promise<AllianceSummary[]> {
    const count = Math.floor(limit);
    if (!(count > 0)) return [];
    const docs = await this.alliances
      .find({}, { data: 1 })
      .sort({ full: 1, medals: -1, members: -1, nameKey: 1 })
      .limit(count)
      .lean();
    return docs.map((doc) => summarize(doc.data));
  }

  async close(): Promise<void> {
    await this.connection.close();
  }
}
