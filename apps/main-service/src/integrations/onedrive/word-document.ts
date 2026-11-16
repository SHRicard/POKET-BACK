import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import {
  copyFor,
  metaLines,
  taskLine,
  type RecordingExportContent,
} from '../export-content';

/**
 * The Word document (.docx) written to OneDrive for one recording: title,
 * meeting table, summary, key points, tasks and transcript. Built with the
 * `docx` library, so Word and Word for the web open it natively.
 */

const CHECKED = '☑';
const UNCHECKED = '☐';
const MUTED_COLOR = '6B7280';
const META_LABEL_WIDTH_PERCENT = 30;
const META_VALUE_WIDTH_PERCENT = 70;
const FULL_WIDTH_PERCENT = 100;
const TABLE_BORDER_COLOR = 'D1D5DB';

/** Text runs with the `**bold**` parts our summaries use. */
export function boldRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  let last = 0;
  for (const match of text.matchAll(/\*\*(.+?)\*\*/g)) {
    const index = match.index ?? 0;
    if (index > last) runs.push(new TextRun(text.slice(last, index)));
    runs.push(new TextRun({ text: match[1], bold: true }));
    last = index + match[0].length;
  }
  if (last < text.length) runs.push(new TextRun(text.slice(last)));
  return runs;
}

const heading = (
  text: string,
  level: (typeof HeadingLevel)[keyof typeof HeadingLevel],
) => new Paragraph({ text, heading: level });

const bullet = (text: string) =>
  new Paragraph({ children: boldRuns(text), bullet: { level: 0 } });

/** The Markdown our summaries use: headings, bullets, numbered items and paragraphs. */
export function markdownToParagraphs(markdown: string): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const headingMatch = /^#{1,6}\s+(.*)$/.exec(line);
    const bulletMatch = /^[-*•]\s+(.*)$/.exec(line);
    const numberedMatch = /^(\d+[.)])\s+(.*)$/.exec(line);
    if (headingMatch) {
      paragraphs.push(heading(headingMatch[1], HeadingLevel.HEADING_3));
    } else if (bulletMatch) {
      paragraphs.push(bullet(bulletMatch[1]));
    } else if (numberedMatch) {
      // The number stays as text: Word lists would need a numbering definition per list.
      paragraphs.push(
        new Paragraph({
          children: [
            new TextRun(`${numberedMatch[1]} `),
            ...boldRuns(numberedMatch[2]),
          ],
        }),
      );
    } else {
      paragraphs.push(new Paragraph({ children: boldRuns(line) }));
    }
  }
  return paragraphs;
}

const border = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: TABLE_BORDER_COLOR,
};

function metaTable(content: RecordingExportContent): Table {
  const cell = (children: TextRun[], width: number) =>
    new TableCell({
      width: { size: width, type: WidthType.PERCENTAGE },
      children: [new Paragraph({ children })],
    });
  return new Table({
    width: { size: FULL_WIDTH_PERCENT, type: WidthType.PERCENTAGE },
    borders: {
      top: border,
      bottom: border,
      left: border,
      right: border,
      insideHorizontal: border,
      insideVertical: border,
    },
    rows: metaLines(content).map(
      (line) =>
        new TableRow({
          children: [
            cell(
              [new TextRun({ text: line.label, bold: true })],
              META_LABEL_WIDTH_PERCENT,
            ),
            cell([new TextRun(line.value)], META_VALUE_WIDTH_PERCENT),
          ],
        }),
    ),
  });
}

/** `[mm:ss] Name: text` with the time and speaker in bold. */
function transcriptParagraph(line: string): Paragraph {
  const match = /^(\[[^\]]+\]\s*[^:]{1,60}:)(.*)$/.exec(line);
  return new Paragraph({
    children: match
      ? [new TextRun({ text: match[1], bold: true }), new TextRun(match[2])]
      : [new TextRun(line)],
  });
}

/** The document body, separate from the packing so it can be tested. */
export function buildWordSections(content: RecordingExportContent) {
  const copy = copyFor(content.language);
  const children: (Paragraph | Table)[] = [
    heading(content.title, HeadingLevel.TITLE),
    metaTable(content),
  ];
  if (content.summaryMarkdown) {
    children.push(
      heading(copy.summary, HeadingLevel.HEADING_1),
      ...markdownToParagraphs(content.summaryMarkdown),
    );
  }
  if (content.keyPoints.length > 0) {
    children.push(
      heading(copy.keyPoints, HeadingLevel.HEADING_1),
      ...content.keyPoints.map(bullet),
    );
  }
  if (content.tasks.length > 0) {
    children.push(
      heading(copy.tasks, HeadingLevel.HEADING_1),
      ...content.tasks.map(
        (task) =>
          new Paragraph({
            text: `${task.done ? CHECKED : UNCHECKED} ${taskLine(task, content.language)}`,
          }),
      ),
    );
  }
  if (content.transcriptLines.length > 0) {
    children.push(
      heading(copy.transcript, HeadingLevel.HEADING_1),
      ...content.transcriptLines.map(transcriptParagraph),
    );
  }
  children.push(
    new Paragraph({
      children: [
        new TextRun({ text: copy.footer, italics: true, color: MUTED_COLOR }),
      ],
    }),
  );
  return children;
}

export function buildWordDocument(
  content: RecordingExportContent,
): Promise<Buffer> {
  const document = new Document({
    creator: 'useTeam Pocket',
    title: content.title,
    sections: [{ children: buildWordSections(content) }],
  });
  return Packer.toBuffer(document);
}
