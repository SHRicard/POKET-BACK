import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import ffmpegStaticPath from 'ffmpeg-static';
import { readdir } from 'fs/promises';
import { join } from 'path';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
} from '../common/errors/pipeline-error';

const FFMPEG_PATH_ENV = 'FFMPEG_PATH';
const CHUNK_FILE_PREFIX = 'chunk_';
const CHUNK_FILE_PATTERN = `${CHUNK_FILE_PREFIX}%03d.mp3`;
/** Speech-friendly target: mono, 16 kHz, low bitrate MP3 (~22 MB per hour). */
const SPEECH_SAMPLE_RATE_HZ = '16000';
const SPEECH_BITRATE = '48k';
const FFMPEG_MAX_STDERR_BYTES = 16 * 1024 * 1024;
/** ffmpeg progress lines look like `time=00:12:34.56`. */
const PROGRESS_TIME_REGEX = /time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;

export interface AudioChunk {
  path: string;
  /** Position of the chunk inside the original recording, in seconds. */
  offsetSec: number;
  durationSec: number;
}

export interface NormalizedAudio {
  /** Measured by decoding the whole file (never estimated from bitrate). */
  durationSec: number;
  chunks: AudioChunk[];
}

@Injectable()
export class AudioToolsService {
  private readonly ffmpegPath: string;

  constructor(config: ConfigService) {
    this.ffmpegPath =
      config.get<string>(FFMPEG_PATH_ENV) || ffmpegStaticPath || 'ffmpeg';
  }

  /**
   * Decodes any supported input, normalizes it for speech recognition and
   * splits it into chunks of `chunkSec` seconds inside `outputDir`.
   * Throws `file_corrupted` when the audio cannot be decoded.
   */
  async normalizeAndSplit(
    inputPath: string,
    outputDir: string,
    chunkSec: number,
  ): Promise<NormalizedAudio> {
    const stderr = await this.runFfmpeg(
      [
        '-i',
        inputPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        SPEECH_SAMPLE_RATE_HZ,
        '-c:a',
        'libmp3lame',
        '-b:a',
        SPEECH_BITRATE,
        '-f',
        'segment',
        '-segment_time',
        String(chunkSec),
        '-reset_timestamps',
        '1',
        join(outputDir, CHUNK_FILE_PATTERN),
      ],
      'The audio file could not be decoded',
    );

    const durationSec = parseLastProgressTime(stderr);
    const chunkNames = (await readdir(outputDir))
      .filter((name) => name.startsWith(CHUNK_FILE_PREFIX))
      .sort();

    if (durationSec <= 0 || chunkNames.length === 0) {
      throw new PipelineError(
        PIPELINE_ERROR_CODES.FILE_CORRUPTED,
        'The audio file contains no decodable audio',
      );
    }

    const chunks = chunkNames.map((name, index) => {
      const offsetSec = index * chunkSec;
      return {
        path: join(outputDir, name),
        offsetSec,
        durationSec: Math.min(chunkSec, durationSec - offsetSec),
      };
    });
    return { durationSec, chunks };
  }

  /** Cuts `[startSec, startSec + durationSec]` of `inputPath` into an MP3. */
  async extractClip(
    inputPath: string,
    startSec: number,
    durationSec: number,
    outputPath: string,
  ): Promise<void> {
    await this.runFfmpeg(
      [
        '-ss',
        startSec.toFixed(2),
        '-t',
        durationSec.toFixed(2),
        '-i',
        inputPath,
        '-c:a',
        'libmp3lame',
        '-b:a',
        SPEECH_BITRATE,
        outputPath,
      ],
      'Could not extract the speaker reference clip',
    );
  }

  private runFfmpeg(args: string[], failureMessage: string): Promise<string> {
    const baseArgs = ['-hide_banner', '-nostdin', '-y'];
    return new Promise((resolve, reject) => {
      execFile(
        this.ffmpegPath,
        [...baseArgs, ...args],
        { maxBuffer: FFMPEG_MAX_STDERR_BYTES, windowsHide: true },
        (error, _stdout, stderr) => {
          if (error) {
            reject(
              new PipelineError(
                PIPELINE_ERROR_CODES.FILE_CORRUPTED,
                failureMessage,
                { cause: error },
              ),
            );
            return;
          }
          resolve(stderr);
        },
      );
    });
  }
}

/** Reads the final `time=` progress value printed by ffmpeg, in seconds. */
export function parseLastProgressTime(ffmpegStderr: string): number {
  let lastSeconds = 0;
  for (const match of ffmpegStderr.matchAll(PROGRESS_TIME_REGEX)) {
    const [, hours, minutes, seconds] = match;
    lastSeconds =
      Number(hours) * SECONDS_PER_HOUR +
      Number(minutes) * SECONDS_PER_MINUTE +
      Number(seconds);
  }
  return lastSeconds;
}
