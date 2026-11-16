/**
 * Turns a processed recording into Notion blocks. Pure: no I/O, so the whole
 * document shape is unit-tested. Limits from the Notion API: 2000 characters
 * per text item and 100 blocks per request.
 */

import {
  copyFor,
  metaLines,
  taskLine,
  type RecordingExportContent,
} from './export-content';

export const NOTION_TEXT_MAX = 2000;
export const NOTION_BLOCKS_PER_REQUEST = 100;

export type NotionBlock = Record<string, unknown>;

export type { ExportTask, RecordingExportContent } from './export-content';

/** Splits long text into pieces Notion accepts, preferring line and word breaks. */
export function splitText(text: string, max = NOTION_TEXT_MAX): string[] {
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const cut = Math.max(window.lastIndexOf('\n'), window.lastIndexOf(' '));
    const at = cut > max / 2 ? cut : max;
    pieces.push(rest.slice(0, at));
    rest = rest.slice(at).replace(/^[\n ]/, '');
  }
  if (rest.length > 0) pieces.push(rest);
  return pieces;
}

interface RichText {
  type: 'text';
  text: { content: string };
  annotations?: { bold: boolean };
}

/** Plain text with `**bold**` runs, cut to Notion's per-item limit. */
export function richText(text: string): RichText[] {
  const parts: RichText[] = [];
  const pattern = /\*\*(.+?)\*\*/g;
  let last = 0;
  const push = (content: string, bold: boolean) => {
    for (const piece of splitText(content)) {
      parts.push({
        type: 'text',
        text: { content: piece },
        ...(bold ? { annotations: { bold: true } } : {}),
      });
    }
  };
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) push(text.slice(last, index), false);
    push(match[1], true);
    last = index + match[0].length;
  }
  if (last < text.length) push(text.slice(last), false);
  return parts;
}

const block = (type: string, body: Record<string, unknown>): NotionBlock => ({
  object: 'block',
  type,
  [type]: body,
});

const heading = (level: 2 | 3, text: string, toggleable = false) =>
  block(`heading_${level}`, {
    rich_text: richText(text),
    ...(toggleable ? { is_toggleable: true } : {}),
  });

const paragraph = (text: string) =>
  block('paragraph', { rich_text: richText(text) });
const bullet = (text: string) =>
  block('bulleted_list_item', { rich_text: richText(text) });

/** The Markdown our summaries use: headings, bullets, numbered items and paragraphs. */
export function markdownToBlocks(markdown: string): NotionBlock[] {
  const blocks: NotionBlock[] = [];
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const headingMatch = /^#{1,6}\s+(.*)$/.exec(line);
    const bulletMatch = /^[-*•]\s+(.*)$/.exec(line);
    const numberedMatch = /^\d+[.)]\s+(.*)$/.exec(line);
    if (headingMatch) blocks.push(heading(3, headingMatch[1]));
    else if (bulletMatch) blocks.push(bullet(bulletMatch[1]));
    else if (numberedMatch) {
      blocks.push(
        block('numbered_list_item', { rich_text: richText(numberedMatch[1]) }),
      );
    } else blocks.push(paragraph(line));
  }
  return blocks;
}

export interface NotionDocument {
  title: string;
  /** Blocks of the page body (to send in batches of 100). */
  body: NotionBlock[];
  /** Toggleable transcript heading, appended after the body. */
  transcriptHeading: NotionBlock | null;
  /** Paragraphs that go inside the transcript heading. */
  transcript: NotionBlock[];
}

/** The page written for one recording. */
export function buildRecordingDocument(
  content: RecordingExportContent,
): NotionDocument {
  const copy = copyFor(content.language);
  const meta = metaLines(content).map(
    (line) => `**${line.label}:** ${line.value}`,
  );

  const body: NotionBlock[] = [
    block('callout', {
      rich_text: richText(meta.join('\n')),
      icon: { type: 'emoji', emoji: '🎙️' },
      color: 'gray_background',
    }),
  ];

  if (content.summaryMarkdown) {
    body.push(
      heading(2, copy.summary),
      ...markdownToBlocks(content.summaryMarkdown),
    );
  }
  if (content.keyPoints.length > 0) {
    body.push(heading(2, copy.keyPoints), ...content.keyPoints.map(bullet));
  }
  if (content.tasks.length > 0) {
    body.push(
      heading(2, copy.tasks),
      ...content.tasks.map((task) =>
        block('to_do', {
          rich_text: richText(taskLine(task, content.language)),
          checked: task.done,
        }),
      ),
    );
  }
  body.push(
    block('divider', {}),
    block('paragraph', {
      rich_text: [
        {
          type: 'text',
          text: { content: copy.footer },
          annotations: { italic: true, color: 'gray' },
        },
      ],
    }),
  );

  const transcript = content.transcriptLines.flatMap((line) =>
    splitText(line).map(paragraph),
  );
  return {
    title: content.title,
    body,
    transcriptHeading:
      transcript.length > 0 ? heading(2, copy.transcript, true) : null,
    transcript,
  };
}

export function inBatches<T>(
  items: readonly T[],
  size = NOTION_BLOCKS_PER_REQUEST,
): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}
