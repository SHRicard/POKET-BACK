import type { MindNode } from '../../../repositories/voice/schemas/mind-map.schema';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
} from '../common/errors/pipeline-error';

export const MIND_MAP_SCHEMA_NAME = 'mind_map';
export const MIND_MAP_LIMITS = {
  MAX_BRANCHES: 7,
  MAX_CHILDREN: 5,
  MAX_DEPTH: 4,
  MAX_NODES: 60,
  MAX_LABEL_WORDS: 8,
} as const;

interface RawNode {
  label?: unknown;
  children?: unknown;
}

const LABEL = { type: 'string' };

/** Builds a strict object schema for a node with `depth` further levels. */
function nodeSchema(remainingDepth: number): Record<string, unknown> {
  if (remainingDepth === 0) {
    return {
      type: 'object',
      properties: { label: LABEL },
      required: ['label'],
      additionalProperties: false,
    };
  }
  return {
    type: 'object',
    properties: {
      label: LABEL,
      children: { type: 'array', items: nodeSchema(remainingDepth - 1) },
    },
    required: ['label', 'children'],
    additionalProperties: false,
  };
}

/** Explicitly nested (non-recursive) schema, as deep as a mind map may be. */
export const MIND_MAP_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: { root: nodeSchema(MIND_MAP_LIMITS.MAX_DEPTH - 1) },
  required: ['root'],
  additionalProperties: false,
};

/**
 * Normalizes the model answer into a `MindNode` tree and enforces the limits
 * (depth, children per node, total nodes). Throws `llm_failed` if unusable.
 */
export function normalizeMindMap(value: unknown): MindNode {
  const rawRoot = (value as { root?: RawNode } | null)?.root;
  let remainingNodes = MIND_MAP_LIMITS.MAX_NODES;

  const build = (raw: RawNode | undefined, depth: number): MindNode | null => {
    const label = typeof raw?.label === 'string' ? raw.label.trim() : '';
    if (!label || remainingNodes <= 0) return null;
    remainingNodes -= 1;

    const maxChildren =
      depth === 1 ? MIND_MAP_LIMITS.MAX_BRANCHES : MIND_MAP_LIMITS.MAX_CHILDREN;
    const rawChildren =
      depth < MIND_MAP_LIMITS.MAX_DEPTH && Array.isArray(raw?.children)
        ? (raw.children as RawNode[]).slice(0, maxChildren)
        : [];
    const children = rawChildren
      .map((child) => build(child, depth + 1))
      .filter((child): child is MindNode => child !== null);
    return { label, children };
  };

  const root = build(rawRoot, 1);
  if (!root || root.children.length === 0) {
    throw new PipelineError(
      PIPELINE_ERROR_CODES.LLM_FAILED,
      'The model did not return a usable mind map',
    );
  }
  return root;
}
