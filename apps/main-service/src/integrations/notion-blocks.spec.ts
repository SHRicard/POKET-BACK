import { describe, expect, it } from 'vitest';
import {
  buildRecordingDocument,
  inBatches,
  markdownToBlocks,
  NOTION_TEXT_MAX,
  richText,
  splitText,
} from './notion-blocks';

describe('splitText', () => {
  it('keeps short text and cuts long text under the limit at word breaks', () => {
    expect(splitText('hola')).toEqual(['hola']);
    const words = Array.from({ length: 1000 }, () => 'palabra').join(' ');
    const pieces = splitText(words);
    expect(pieces.every((piece) => piece.length <= NOTION_TEXT_MAX)).toBe(true);
    expect(pieces.join(' ')).toBe(words);
  });
});

describe('richText', () => {
  it('marks **bold** runs', () => {
    expect(richText('a **b** c')).toEqual([
      { type: 'text', text: { content: 'a ' } },
      { type: 'text', text: { content: 'b' }, annotations: { bold: true } },
      { type: 'text', text: { content: ' c' } },
    ]);
  });
});

describe('markdownToBlocks', () => {
  it('maps headings, bullets, numbered items and paragraphs', () => {
    const types = markdownToBlocks('## Tema\n- uno\n1. dos\n\nTexto').map(
      (b) => b.type,
    );
    expect(types).toEqual([
      'heading_3',
      'bulleted_list_item',
      'numbered_list_item',
      'paragraph',
    ]);
  });
});

describe('buildRecordingDocument', () => {
  const base = {
    title: 'Reunión con Logística SA',
    recordedAt: new Date('2026-11-24T15:00:00Z'),
    durationSec: 125,
    meeting: {
      title: 'Reunión con Logística SA',
      attendees: ['Ana', 'Juan'],
      location: null,
    },
    summaryMarkdown: '## Acuerdos\n- Enviar presupuesto',
    keyPoints: ['Presupuesto el viernes'],
    tasks: [
      { text: 'Enviar presupuesto', done: false, assignee: 'Juan', due: null },
    ],
    transcriptLines: ['[00:01] Ana: Hola', '[00:03] Juan: Buenas'],
    language: 'es',
  };

  it('writes meta, summary, key points, tasks and a toggleable transcript in Spanish', () => {
    const doc = buildRecordingDocument(base);
    const text = JSON.stringify(doc.body);
    expect(doc.body[0].type).toBe('callout');
    expect(text).toContain('Invitados');
    expect(text).toContain('Ana, Juan');
    expect(text).toContain('Puntos clave');
    const task = doc.body.find((b) => b.type === 'to_do') as {
      to_do: { checked: boolean };
    };
    expect(task.to_do.checked).toBe(false);
    expect(JSON.stringify(task)).toContain('Enviar presupuesto (Juan)');
    expect(doc.transcriptHeading).toMatchObject({
      heading_2: { is_toggleable: true },
    });
    expect(doc.transcript).toHaveLength(2);
  });

  it('skips empty sections and uses English headings', () => {
    const doc = buildRecordingDocument({
      ...base,
      language: 'en',
      meeting: null,
      summaryMarkdown: null,
      keyPoints: [],
      tasks: [],
      transcriptLines: [],
    });
    expect(JSON.stringify(doc.body)).not.toContain('Summary');
    expect(doc.transcriptHeading).toBeNull();
  });
});

describe('inBatches', () => {
  it('splits into groups of 100', () => {
    expect(
      inBatches(Array.from({ length: 250 }, (_, i) => i)).map((b) => b.length),
    ).toEqual([100, 100, 50]);
  });
});
