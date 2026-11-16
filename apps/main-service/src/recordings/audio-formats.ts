import { extname } from 'path';

/** Audio extensions the app may import (ffmpeg decodes all of them). */
export const ALLOWED_AUDIO_EXTENSIONS = [
  'mp3',
  'wav',
  'm4a',
  'mp4',
  'ogg',
  'opus',
  'webm',
  'flac',
  'aac',
  'amr',
  'wma',
  '3gp',
] as const;

const EXTENSION_BY_MIME: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'video/mp4': 'mp4',
  'audio/ogg': 'ogg',
  'application/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/webm': 'webm',
  'video/webm': 'webm',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/aac': 'aac',
  'audio/amr': 'amr',
  'audio/x-ms-wma': 'wma',
  'audio/3gpp': '3gp',
};

const FALLBACK_EXTENSION = 'bin';

/**
 * Picks the file extension for a stored recording: the one in the original
 * file name when it is a known audio extension, otherwise the MIME default.
 */
export function resolveAudioExtension(mime: string, fileName?: string): string {
  const fromName = fileName
    ? extname(fileName).replace('.', '').toLowerCase()
    : '';
  if ((ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(fromName)) {
    return fromName;
  }
  return EXTENSION_BY_MIME[mime.toLowerCase()] ?? FALLBACK_EXTENSION;
}

export function isSupportedAudioMime(mime: string): boolean {
  const normalized = mime.toLowerCase();
  return normalized.startsWith('audio/') || normalized in EXTENSION_BY_MIME;
}
