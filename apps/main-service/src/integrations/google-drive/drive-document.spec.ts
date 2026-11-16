import { describe, expect, it } from 'vitest';
import type { RecordingExportContent } from '../export-content';
import { emailFromIdToken, grantsDriveAccess } from './google-api';
import {
  buildDriveDocument,
  inlineHtml,
  markdownToHtml,
} from './drive-document';

const content: RecordingExportContent = {
  title: 'Weekly <sync>',
  recordedAt: new Date('2026-11-25T14:00:00Z'),
  durationSec: 125,
  meeting: {
    title: 'Weekly',
    attendees: ['ana@x.com', 'bo@x.com'],
    location: null,
  },
  summaryMarkdown: '## Temas\n- **Ventas** suben\n- Costos\n1. Primero\nCierre',
  keyPoints: ['Punto A'],
  tasks: [
    { text: 'Enviar informe', done: false, assignee: 'Ana', due: null },
    { text: 'Llamar', done: true, assignee: null, due: null },
  ],
  transcriptLines: ['[00:01] Ana: Hola a todos', 'sin formato'],
  language: 'es',
};

describe('inlineHtml', () => {
  it('escapes HTML and keeps **bold**', () => {
    expect(inlineHtml('a <b> **c**')).toBe('a &lt;b&gt; <b>c</b>');
  });
});

describe('markdownToHtml', () => {
  it('groups list items and closes lists before other blocks', () => {
    expect(markdownToHtml('# T\n- a\n- b\n1. c\npara')).toBe(
      '<h3>T</h3>\n<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n<ol>\n<li>c</li>\n</ol>\n<p>para</p>',
    );
  });
});

describe('buildDriveDocument', () => {
  const document = buildDriveDocument(content);

  it('names the file after the recording and escapes the title', () => {
    expect(document.name).toBe('Weekly <sync>');
    expect(document.html).toContain('<h1>Weekly &lt;sync&gt;</h1>');
  });

  it('includes meeting details, sections in Spanish and task boxes', () => {
    expect(document.html).toContain('ana@x.com, bo@x.com');
    expect(document.html).toContain('<h2>Resumen</h2>');
    expect(document.html).toContain('<h2>Puntos clave</h2>');
    expect(document.html).toContain('☐ Enviar informe (Ana)');
    expect(document.html).toContain('☑ Llamar');
    expect(document.html).toContain('2:05');
  });

  it('bolds the time and speaker of transcript lines', () => {
    expect(document.html).toContain('<p><b>[00:01] Ana:</b> Hola a todos</p>');
    expect(document.html).toContain('<p>sin formato</p>');
  });

  it('skips empty sections', () => {
    const empty = buildDriveDocument({
      ...content,
      summaryMarkdown: null,
      keyPoints: [],
      tasks: [],
      transcriptLines: [],
    });
    expect(empty.html).not.toContain('<h2>');
  });
});

describe('google-api helpers', () => {
  it('detects whether the Drive permission was granted', () => {
    expect(
      grantsDriveAccess(
        'openid https://www.googleapis.com/auth/drive.file email',
      ),
    ).toBe(true);
    expect(grantsDriveAccess('openid email')).toBe(false);
  });

  it('reads the e-mail from an ID token payload', () => {
    const payload = Buffer.from(JSON.stringify({ email: 'a@b.com' })).toString(
      'base64url',
    );
    expect(emailFromIdToken(`h.${payload}.s`)).toBe('a@b.com');
    expect(emailFromIdToken(undefined)).toBeNull();
    expect(emailFromIdToken('bad')).toBeNull();
  });
});
