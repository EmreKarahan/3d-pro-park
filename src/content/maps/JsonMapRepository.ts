import type { GameMap, MapIndex, MapIndexEntry } from './types';
import { MapNotFoundError, validateMap } from './MapRepository';
import type { MapRepository } from './MapRepository';
import { generateMap, isLevelMapId } from './MapGenerator';
import { levelConfigForMapId } from './levelConfigs';
import mapIndex from './index.json';
import level001 from './level_001.json';
import mallLot01 from './mall_lot_01.json';

/**
 * JSON / procedural map repository.
 *
 * Resolution order per map id:
 * 1. bundled JSON (handcrafted levels: `level_001`, `mall_lot_01`)
 * 2. procedural generation (`level_002`..`level_050`, driven by levelConfigs)
 * 3. optional `fetch` against `baseUrl` (hot-reload / future DLC)
 *
 * Every payload passes through `validateMap()` (migration + required fields),
 * so a malformed map throws instead of loading half a level.
 */

export type FetchLike = (input: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

export interface JsonMapRepositoryOptions {
  /** Bundled maps keyed by id. Defaults to the handcrafted maps. */
  localMaps?: Record<string, unknown>;
  /** Base URL used by the fetch fallback. Default `assets/maps`. */
  baseUrl?: string;
  /** Fetch implementation; `null` disables the network path entirely. */
  fetchImpl?: FetchLike | null;
  /** Override the bundled index (tests). */
  index?: unknown;
  /** Ignore the in-memory cache between calls. */
  cache?: boolean;
  /** Disable procedural generation (tests for the fetch path). */
  generate?: boolean;
}

const DEFAULT_LOCAL_MAPS: Record<string, unknown> = {
  level_001: level001 as unknown,
  mall_lot_01: mallLot01 as unknown,
};

const DEFAULT_INDEX = mapIndex as unknown as MapIndex;

function resolveDefaultFetch(): FetchLike | null {
  if (typeof fetch !== 'function') return null;
  return (input) => fetch(input);
}

export class JsonMapRepository implements MapRepository {
  private readonly localMaps: Record<string, unknown>;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike | null;
  private readonly index: MapIndex;
  private readonly useCache: boolean;
  private readonly useGenerator: boolean;
  private readonly cache = new Map<string, GameMap>();

  constructor(options: JsonMapRepositoryOptions = {}) {
    this.localMaps = options.localMaps ?? DEFAULT_LOCAL_MAPS;
    this.baseUrl = (options.baseUrl ?? 'assets/maps').replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl === undefined ? resolveDefaultFetch() : options.fetchImpl;
    this.index = (options.index as MapIndex | undefined) ?? DEFAULT_INDEX;
    this.useCache = options.cache ?? true;
    this.useGenerator = options.generate ?? true;
  }

  /** Every entry from `index.json` (50 levels + bonus maps), sorted by order. */
  async listMaps(): Promise<MapIndexEntry[]> {
    const levels = Array.isArray(this.index?.levels) ? this.index.levels : [];
    return [...levels].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  /** Just the 50 progression levels (no bonus maps). Phase 7 level select. */
  async listLevelMaps(): Promise<MapIndexEntry[]> {
    return (await this.listMaps()).filter((entry) => entry.bonus !== true);
  }

  /** Loads and validates a single map by id. */
  async getMap(mapId: string): Promise<GameMap> {
    if (this.useCache) {
      const cached = this.cache.get(mapId);
      if (cached) return cached;
    }

    // 1. Handcrafted, bundled JSON.
    const local = this.localMaps[mapId];
    if (local !== undefined) {
      return this.remember(mapId, validateMap(local));
    }

    // 2. Procedurally generated progressive level.
    if (this.useGenerator && isLevelMapId(mapId)) {
      const config = levelConfigForMapId(mapId);
      if (config) {
        return this.remember(mapId, validateMap(generateMap(config)));
      }
    }

    // 3. Optional fetch fallback (only for entries that actually name a file).
    const entry = this.index?.levels?.find((candidate) => candidate.id === mapId);
    const file = entry?.file;
    if (!file) throw new MapNotFoundError(mapId);

    const fetched = await this.fetchRaw(file);
    if (fetched === null) throw new MapNotFoundError(mapId);

    return this.remember(mapId, validateMap(fetched));
  }

  private remember(mapId: string, map: GameMap): GameMap {
    if (this.useCache) this.cache.set(mapId, map);
    return map;
  }

  private async fetchRaw(file: string): Promise<unknown | null> {
    if (!this.fetchImpl) return null;
    const url = `${this.baseUrl}/${file}`;
    try {
      const response = await this.fetchImpl(url);
      if (!response.ok) return null;
      return await response.json();
    } catch (error) {
      console.warn(`[maps] fetch failed for "${url}"`, error);
      return null;
    }
  }
}
