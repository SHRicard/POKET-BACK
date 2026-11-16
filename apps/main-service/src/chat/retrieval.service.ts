import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Chunk } from '../../../repositories/voice/schemas/chunk.schema';
import { Recording } from '../../../repositories/voice/schemas/recording.schema';
import type { TranscriptSegment } from '../../../repositories/voice/schemas/transcript.schema';
import { EMBEDDING_PROVIDER } from '../ai/ai.types';
import type { EmbeddingProvider } from '../ai/ai.types';
import { speakerDisplayName } from '../transcription/transcript-format';
import { TranscriptionService } from '../transcription/transcription.service';

/** Target size of an embedded chunk (~400 tokens). */
const CHUNK_MAX_CHARS = 1600;
/** Upper bound of chunks scanned per query (in-process similarity search). */
const MAX_CANDIDATE_CHUNKS = 5000;

export interface RetrievedChunk {
  recording_id: string;
  recording_title: string;
  recorded_at: Date;
  start_time: number;
  text: string;
  score: number;
}

interface ChunkDraft {
  text: string;
  start_time: number;
  end_time: number;
}

/**
 * Semantic search over transcripts (RAG). Vectors are stored in MongoDB and
 * compared in process, which is enough for a personal library; swap for a
 * vector index (e.g. Atlas Vector Search) when volumes grow.
 */
@Injectable()
export class RetrievalService {
  constructor(
    @InjectModel(Chunk.name) private readonly chunks: Model<Chunk>,
    @InjectModel(Recording.name) private readonly recordings: Model<Recording>,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    private readonly transcription: TranscriptionService,
  ) {}

  /** Rebuilds the chunks of a recording from its latest transcript. */
  async indexRecording(recordingId: string): Promise<void> {
    const transcript = await this.transcription.getLatest(recordingId);
    await this.chunks.deleteMany({ recording_id: recordingId }).exec();
    if (!transcript || transcript.segments.length === 0) return;

    const drafts = buildChunks(transcript.segments, transcript.speaker_names);
    const vectors = await this.embeddings.embed(drafts.map((d) => d.text));
    await this.chunks.insertMany(
      drafts.map((draft, index) => ({
        ...draft,
        user_id: transcript.user_id,
        recording_id: recordingId,
        embedding: vectors[index],
      })),
    );
  }

  /** Most relevant transcript chunks for a question, best first. */
  async search(
    userId: string,
    query: string,
    options: { limit: number; recordingId?: string },
  ): Promise<RetrievedChunk[]> {
    const activeRecordings = await this.recordings
      .find({
        user_id: userId,
        deleted_at: null,
        ...(options.recordingId ? { _id: options.recordingId } : {}),
      })
      .select('title recorded_at')
      .exec();
    if (activeRecordings.length === 0) return [];
    const recordingById = new Map(activeRecordings.map((r) => [r.id, r]));

    const candidates = await this.chunks
      .find({
        user_id: userId,
        recording_id: { $in: [...recordingById.keys()] },
      })
      .limit(MAX_CANDIDATE_CHUNKS)
      .lean()
      .exec();
    if (candidates.length === 0) return [];

    const [queryVector] = await this.embeddings.embed([query]);
    return candidates
      .map((chunk) => ({
        chunk,
        score: cosineSimilarity(queryVector, chunk.embedding),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, options.limit)
      .map(({ chunk, score }) => {
        const recording = recordingById.get(chunk.recording_id)!;
        return {
          recording_id: chunk.recording_id,
          recording_title: recording.title,
          recorded_at: recording.recorded_at,
          start_time: chunk.start_time,
          text: chunk.text,
          score,
        };
      });
  }
}

/** Groups consecutive segments into chunks of at most `CHUNK_MAX_CHARS`. */
export function buildChunks(
  segments: TranscriptSegment[],
  speakerNames: Record<string, string> = {},
): ChunkDraft[] {
  const chunks: ChunkDraft[] = [];
  let current: ChunkDraft | null = null;

  for (const segment of segments) {
    const line = `${speakerDisplayName(segment, speakerNames)}: ${segment.text}`;
    if (current && current.text.length + line.length + 1 > CHUNK_MAX_CHARS) {
      chunks.push(current);
      current = null;
    }
    if (current) {
      current.text = `${current.text}\n${line}`;
      current.end_time = segment.end_time;
    } else {
      current = {
        text: line,
        start_time: segment.start_time,
        end_time: segment.end_time,
      };
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dot / denominator;
}
