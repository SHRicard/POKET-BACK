import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { RecordingExportContent } from '../export-content';
import {
  emailFromIdToken,
  grantsFilesAccess,
  safeFileName,
} from './microsoft-api';
import { buildWordDocument } from './word-document';

const content: RecordingExportContent = {
  title: 'Weekly <sync>',
  recordedAt: new Date('2026-11-25T14:00:00Z'),
  durationSec: 125,
  meeting: {
    title: 'Weekly',
    attendees: ['ana@x.com', 'bo@x.com'],
    location: null,
  },
  summaryMarkdown: '## Temas\n- **Ventas** suben\n1. Primero\nCierre',
  keyPoints: ['Punto A'],
  tasks: [
    { text: 'Enviar informe', done: false, assignee: 'Ana', due: null },
    { text: 'Llamar', done: true, assignee: null, due: null },
  ],
  transcriptLines: ['[00:01] Ana: Hola a todos'],
  language: 'es',
};

/** The visible text of word/document.xml. */
async function documentText(input: RecordingExportContent): Promise<string> {
  const buffer = await buildWordDocument(input);
  const files = unzipSync(new Uint8Array(buffer));
  const xml = strFromU8(files['word/document.xml']);
  return [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)]
    .map((match) => match[1])
    .join('|');
}

describe('buildWordDocument', () => {
  it('produces a .docx with every section in the recording language', async () => {
    const text = await documentText(content);
    expect(text).toContain('Weekly &lt;sync&gt;');
    expect(text).toContain('ana@x.com, bo@x.com');
    expect(text).toContain('2:05');
    expect(text).toContain('Resumen');
    expect(text).toContain('Ventas');
    expect(text).toContain('Puntos clave');
    expect(text).toContain('☐ Enviar informe (Ana)');
    expect(text).toContain('☑ Llamar');
    expect(text).toContain('[00:01] Ana:');
    expect(text).toContain('Creado automáticamente por useTeam Pocket');
  });

  it('skips empty sections', async () => {
    const text = await documentText({
      ...content,
      summaryMarkdown: null,
      keyPoints: [],
      tasks: [],
      transcriptLines: [],
    });
    expect(text).not.toContain('Resumen');
    expect(text).not.toContain('Transcripción');
  });
});

describe('microsoft-api helpers', () => {
  it('detects whether access to files was granted', () => {
    expect(
      grantsFilesAccess(
        'openid https://graph.microsoft.com/Files.ReadWrite email',
      ),
    ).toBe(true);
    expect(grantsFilesAccess('openid email User.Read')).toBe(false);
  });

  it('reads the e-mail, falling back to preferred_username', () => {
    const token = (claims: object) =>
      `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
    expect(emailFromIdToken(token({ email: 'a@b.com' }))).toBe('a@b.com');
    expect(emailFromIdToken(token({ preferred_username: 'c@d.com' }))).toBe(
      'c@d.com',
    );
    expect(emailFromIdToken(undefined)).toBeNull();
  });

  it('makes file names OneDrive accepts', () => {
    expect(safeFileName('Reunión: Q4 / ventas?', 'x')).toBe(
      'Reunión Q4 ventas',
    );
    expect(safeFileName('  ..  ', 'Grabada')).toBe('Grabada');
  });
});
