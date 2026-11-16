import {
  copyFor,
  metaLines,
  taskLine,
  type RecordingExportContent,
} from '../export-content';

/**
 * The Google Doc written for one recording, as the HTML Drive converts on
 * upload (headings, lists, bold and tables survive the conversion). Pure.
 */

const CHECKED = '☑';
const UNCHECKED = '☐';
const MUTED_COLOR = '#6b7280';
const META_LABEL_WIDTH = '30%';

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Escaped text with the `**bold**` runs our summaries use. */
export function inlineHtml(text: string): string {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
}

type ListKind = 'ul' | 'ol';

/** The Markdown our summaries use: headings, bullets, numbered items and paragraphs. */
export function markdownToHtml(markdown: string): string {
  const out: string[] = [];
  let open: ListKind | null = null;
  const closeList = () => {
    if (open) out.push(`</${open}>`);
    open = null;
  };
  const item = (kind: ListKind, text: string) => {
    if (open !== kind) {
      closeList();
      out.push(`<${kind}>`);
      open = kind;
    }
    out.push(`<li>${inlineHtml(text)}</li>`);
  };

  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const headingMatch = /^#{1,6}\s+(.*)$/.exec(line);
    const bulletMatch = /^[-*•]\s+(.*)$/.exec(line);
    const numberedMatch = /^\d+[.)]\s+(.*)$/.exec(line);
    if (bulletMatch) item('ul', bulletMatch[1]);
    else if (numberedMatch) item('ol', numberedMatch[1]);
    else {
      closeList();
      out.push(
        headingMatch
          ? `<h3>${inlineHtml(headingMatch[1])}</h3>`
          : `<p>${inlineHtml(line)}</p>`,
      );
    }
  }
  closeList();
  return out.join('\n');
}

/** `[mm:ss] Name: text` with the time and speaker in bold. */
function transcriptLine(line: string): string {
  const match = /^(\[[^\]]+\]\s*[^:]{1,60}:)(.*)$/.exec(line);
  return match
    ? `<p><b>${escapeHtml(match[1])}</b>${escapeHtml(match[2])}</p>`
    : `<p>${escapeHtml(line)}</p>`;
}

export interface DriveDocument {
  /** File name in Drive. */
  name: string;
  html: string;
}

export function buildDriveDocument(
  content: RecordingExportContent,
): DriveDocument {
  const copy = copyFor(content.language);
  const sections: string[] = [`<h1>${escapeHtml(content.title)}</h1>`];

  const meta = metaLines(content)
    .map(
      (line) =>
        `<tr><td width="${META_LABEL_WIDTH}"><b>${escapeHtml(line.label)}</b></td><td>${escapeHtml(line.value)}</td></tr>`,
    )
    .join('');
  sections.push(`<table>${meta}</table>`);

  if (content.summaryMarkdown) {
    sections.push(
      `<h2>${escapeHtml(copy.summary)}</h2>`,
      markdownToHtml(content.summaryMarkdown),
    );
  }
  if (content.keyPoints.length > 0) {
    sections.push(
      `<h2>${escapeHtml(copy.keyPoints)}</h2>`,
      `<ul>${content.keyPoints.map((point) => `<li>${inlineHtml(point)}</li>`).join('')}</ul>`,
    );
  }
  if (content.tasks.length > 0) {
    const tasks = content.tasks
      .map(
        (task) =>
          `<p>${task.done ? CHECKED : UNCHECKED} ${escapeHtml(taskLine(task, content.language))}</p>`,
      )
      .join('');
    sections.push(`<h2>${escapeHtml(copy.tasks)}</h2>`, tasks);
  }
  if (content.transcriptLines.length > 0) {
    sections.push(
      `<h2>${escapeHtml(copy.transcript)}</h2>`,
      content.transcriptLines.map(transcriptLine).join('\n'),
    );
  }
  sections.push(
    '<hr>',
    `<p><i><span style="color:${MUTED_COLOR}">${escapeHtml(copy.footer)}</span></i></p>`,
  );

  return {
    name: content.title,
    html: `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(content.title)}</title></head><body>${sections.join('\n')}</body></html>`,
  };
}
