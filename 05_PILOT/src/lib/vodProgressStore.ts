import type {
  ChunkProgressRecord,
  ChunkStatus,
  ChunkAuditLog,
} from './vodChunker';

/**
 * chunk_progress 永続化ストアのインターフェース
 */
export interface VodProgressStore {
  getProgressMap(videoId: string): Promise<Record<string, ChunkProgressRecord>>;
  upsertProgress(record: ChunkProgressRecord): Promise<void>;
  listSkippedChunks(videoId: string): Promise<ChunkProgressRecord[]>;
  rescueSkippedChunk(videoId: string, chunkId: string): Promise<ChunkProgressRecord | null>;
}

/**
 * テストおよびローカルフォールバック用のインメモリ chunk_progress ストア
 */
export class InMemoryVodProgressStore implements VodProgressStore {
  private store = new Map<string, Record<string, ChunkProgressRecord>>();

  async getProgressMap(videoId: string): Promise<Record<string, ChunkProgressRecord>> {
    const map = this.store.get(videoId) || {};
    return { ...map };
  }

  async upsertProgress(record: ChunkProgressRecord): Promise<void> {
    const current = this.store.get(record.videoId) || {};
    current[record.chunkId] = { ...record };
    this.store.set(record.videoId, current);
  }

  async listSkippedChunks(videoId: string): Promise<ChunkProgressRecord[]> {
    const current = this.store.get(videoId) || {};
    return Object.values(current).filter((r) => r.status === 'skipped');
  }

  async rescueSkippedChunk(
    videoId: string,
    chunkId: string
  ): Promise<ChunkProgressRecord | null> {
    const current = this.store.get(videoId);
    if (!current || !current[chunkId] || current[chunkId].status !== 'skipped') {
      return null;
    }
    const rescued: ChunkProgressRecord = {
      ...current[chunkId],
      status: 'pending',
      updatedAt: new Date().toISOString(),
    };
    current[chunkId] = rescued;
    return rescued;
  }
}

/**
 * チャンク処理状態を更新するヘルパー
 */
export async function recordChunkStatus(
  store: VodProgressStore,
  params: {
    videoId: string;
    chunkId: string;
    status: ChunkStatus;
    auditLog?: ChunkAuditLog;
    errorMessage?: string;
  }
): Promise<ChunkProgressRecord> {
  const record: ChunkProgressRecord = {
    videoId: params.videoId,
    chunkId: params.chunkId,
    status: params.status,
    auditLog: params.auditLog,
    errorMessage: params.errorMessage,
    updatedAt: new Date().toISOString(),
  };
  await store.upsertProgress(record);
  return record;
}
