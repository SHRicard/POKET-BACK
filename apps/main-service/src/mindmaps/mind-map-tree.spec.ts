import type { MindNode } from '../../../repositories/voice/schemas/mind-map.schema';
import { PipelineError } from '../common/errors/pipeline-error';
import { parseLastProgressTime } from '../audio/audio-tools.service';
import { MIND_MAP_LIMITS, normalizeMindMap } from './mind-map-tree';

const countNodes = (node: MindNode): number =>
  1 + node.children.reduce((total, child) => total + countNodes(child), 0);

const depthOf = (node: MindNode): number =>
  1 + Math.max(0, ...node.children.map(depthOf));

describe('normalizeMindMap', () => {
  it('gives every node a children array and trims labels', () => {
    const root = normalizeMindMap({
      root: { label: ' Launch ', children: [{ label: 'Risks' }] },
    });

    expect(root).toEqual({
      label: 'Launch',
      children: [{ label: 'Risks', children: [] }],
    });
  });

  it('enforces branch, depth and total node limits', () => {
    const deep = (level: number): unknown => ({
      label: `level-${level}`,
      children: Array.from({ length: 8 }, () =>
        level < 5 ? deep(level + 1) : { label: 'leaf' },
      ),
    });

    const root = normalizeMindMap({ root: deep(1) });

    expect(root.children.length).toBeLessThanOrEqual(
      MIND_MAP_LIMITS.MAX_BRANCHES,
    );
    expect(depthOf(root)).toBeLessThanOrEqual(MIND_MAP_LIMITS.MAX_DEPTH);
    expect(countNodes(root)).toBeLessThanOrEqual(MIND_MAP_LIMITS.MAX_NODES);
  });

  it.each([
    null,
    {},
    { root: { label: '' } },
    { root: { label: 'Alone', children: [] } },
  ])('rejects an unusable answer (%#)', (value) => {
    expect(() => normalizeMindMap(value)).toThrow(PipelineError);
  });
});

describe('parseLastProgressTime', () => {
  it('reads the last time= value printed by ffmpeg', () => {
    const stderr = [
      'size=     128kB time=00:00:20.00 bitrate=  52.4kbits/s',
      'size=    7031kB time=01:02:03.50 bitrate=  48.0kbits/s speed= 120x',
    ].join('\r');

    expect(parseLastProgressTime(stderr)).toBeCloseTo(3723.5);
  });

  it('returns 0 when there is no progress line', () => {
    expect(parseLastProgressTime('Invalid data found')).toBe(0);
  });
});
