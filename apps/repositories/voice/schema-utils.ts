import type { SchemaOptions, ToObjectOptions } from 'mongoose';

/** API payloads are snake_case, so timestamps follow the same convention. */
export const API_TIMESTAMPS = {
  createdAt: 'created_at',
  updatedAt: 'updated_at',
} as const;

const INTERNAL_FIELDS = ['_id', 'user_id'] as const;

/**
 * Builds the `toJSON` options shared by every voice schema: exposes `id`,
 * hides internal fields and any extra (possibly nested, dot-separated) path.
 */
export function apiJson(hiddenPaths: string[] = []): ToObjectOptions {
  return {
    versionKey: false,
    transform: (_doc, ret: Record<string, any>) => {
      ret.id = String(ret._id);
      for (const field of INTERNAL_FIELDS) delete ret[field];
      for (const path of hiddenPaths) deletePath(ret, path);
      return ret;
    },
  };
}

export function voiceSchemaOptions(
  collection: string,
  hiddenPaths: string[] = [],
): SchemaOptions {
  return {
    collection,
    timestamps: API_TIMESTAMPS,
    versionKey: false,
    minimize: false,
    toJSON: apiJson(hiddenPaths),
  };
}

function deletePath(target: Record<string, any>, path: string): void {
  const keys = path.split('.');
  const last = keys.pop();
  if (!last) return;
  let cursor: any = target;
  for (const key of keys) {
    cursor = cursor?.[key];
    if (cursor === undefined || cursor === null) return;
  }
  delete cursor[last];
}
