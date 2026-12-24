/**
 * Player store backed by MongoDB.
 *
 * The whole PlayerState is kept as one document field; the few values the
 * server searches by (medals, age, shield...) are copied next to it.
 */

import mongoose, { Schema, type Connection, type Model } from 'mongoose';
import type { Age, Nation, PlayerState } from '@shared/types';
import {
  countRaidableBuildings, MIN_OPPONENT_BUILDINGS, opponentAges,
  type LeaderboardRow, type OpponentQuery, type PlayerStore,
} from './PlayerStore';

export interface PlayerDocument {
  playerId: string;
  name: string;
  nation: Nation | null;
  age: Age;
  medals: number;
  shieldUntil: number;
  buildingCount: number;
  state: PlayerState;
  createdAt?: Date;
  updatedAt?: Date;
}

const playerSchema = new Schema<PlayerDocument>(
  {
    playerId: { type: String, required: true, unique: true },
    name: { type: String, default: '' },
    nation: { type: String, default: null },
    age: { type: String, required: true },
    medals: { type: Number, default: 0, index: true },
    shieldUntil: { type: Number, default: 0 },
    buildingCount: { type: Number, default: 0 },
    state: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false }
);

export class MongoPlayerStore implements PlayerStore {
  private constructor(
    private readonly connection: Connection,
    private readonly players: Model<PlayerDocument>
  ) {}

  /** Connect and make sure the indexes exist. Rejects when MongoDB is unreachable. */
  static async connect(uri: string, timeoutMs = 5000): Promise<MongoPlayerStore> {
    const connection = await mongoose
      .createConnection(uri, { serverSelectionTimeoutMS: timeoutMs })
      .asPromise();
    const players = connection.model<PlayerDocument>('Player', playerSchema);
    await players.init();
    return new MongoPlayerStore(connection, players);
  }

  async load(playerId: string): Promise<PlayerState | null> {
    const doc = await this.players.findOne({ playerId }, { state: 1 }).lean();
    return doc ? doc.state : null;
  }

  async save(state: PlayerState): Promise<void> {
    await this.players.updateOne(
      { playerId: state.id },
      {
        $set: {
          name: state.name,
          nation: state.nation,
          age: state.age,
          medals: state.medals,
          shieldUntil: state.shieldUntil,
          buildingCount: countRaidableBuildings(state),
          state,
        },
      },
      { upsert: true }
    );
  }

  async findOpponents(query: OpponentQuery): Promise<PlayerState[]> {
    const limit = Math.floor(query.limit);
    if (!(limit > 0)) return [];
    const docs = await this.players.aggregate<{ state: PlayerState }>([
      {
        $match: {
          playerId: { $ne: query.excludeId },
          nation: { $ne: null },
          shieldUntil: { $lte: query.now },
          buildingCount: { $gte: MIN_OPPONENT_BUILDINGS },
          age: { $in: opponentAges(query.ageIndex) },
        },
      },
      { $addFields: { medalGap: { $abs: { $subtract: ['$medals', query.medals] } } } },
      { $sort: { medalGap: 1, playerId: 1 } },
      { $limit: limit },
      { $project: { _id: 0, state: 1 } },
    ]);
    return docs.map((doc) => doc.state);
  }

  async top(limit: number): Promise<LeaderboardRow[]> {
    // limit(0) would mean "no limit" to MongoDB.
    const count = Math.floor(limit);
    if (!(count > 0)) return [];
    const docs = await this.players
      .find({ nation: { $ne: null } }, { playerId: 1, name: 1, nation: 1, age: 1, medals: 1 })
      .sort({ medals: -1, playerId: 1 })
      .limit(count)
      .lean();
    return docs.map((doc) => ({
      playerId: doc.playerId,
      name: doc.name,
      nation: doc.nation,
      age: doc.age,
      medals: doc.medals,
    }));
  }

  async close(): Promise<void> {
    await this.connection.close();
  }
}
