import { Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ActionItemsService } from '../action-items/action-items.service';
import { RetrievalService } from '../chat/retrieval.service';
import { RecordingAccessService } from '../recordings/recording-access.service';
import { RecordingsService } from '../recordings/recordings.service';
import { SummariesService } from '../summaries/summaries.service';
import {
  formatSegmentsForPrompt,
  formatTimestamp,
} from '../transcription/transcript-format';
import { TranscriptionService } from '../transcription/transcription.service';

const SERVER_INFO = { name: 'useteam-pocket', version: '1.0.0' };
const INSTRUCTIONS =
  "Read-only access to the user's voice recordings (meetings, calls, voice notes): " +
  'their transcripts, AI summaries and the tasks detected in them. Use search_recordings ' +
  'for questions about what was said, list_recordings to browse by date, and ' +
  'get_recording / get_transcript for the details of one recording.';

const DEFAULT_SEARCH_RESULTS = 8;
const MAX_SEARCH_RESULTS = 20;
const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 50;
/** Keeps a very long transcript within what an assistant can take in one reply. */
const MAX_TRANSCRIPT_CHARS = 60_000;
const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
} as const;

const text = (value: string): CallToolResult => ({
  content: [{ type: 'text', text: value }],
});
const isoDate = (date: Date | undefined | null) =>
  date ? date.toISOString() : 'unknown';

/**
 * The MCP tools exposed to connected assistants. A server is built per
 * request for the user behind the access token, so every tool only ever sees
 * that user's data (the services already scope every query by user).
 */
@Injectable()
export class McpToolsService {
  constructor(
    private readonly retrieval: RetrievalService,
    private readonly recordings: RecordingsService,
    private readonly access: RecordingAccessService,
    private readonly transcription: TranscriptionService,
    private readonly summaries: SummariesService,
    private readonly actionItems: ActionItemsService,
  ) {}

  createServer(userId: string): McpServer {
    const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

    server.registerTool(
      'search_recordings',
      {
        title: 'Search recordings',
        description:
          'Semantic search over the transcripts of all recordings. Returns the most relevant passages with recording id, title, date and timestamp.',
        inputSchema: {
          query: z
            .string()
            .min(1)
            .describe('What to look for, in natural language'),
          limit: z.number().int().min(1).max(MAX_SEARCH_RESULTS).optional(),
        },
        annotations: READ_ONLY,
      },
      async ({ query, limit }) => {
        const results = await this.retrieval.search(userId, query, {
          limit: limit ?? DEFAULT_SEARCH_RESULTS,
        });
        if (results.length === 0) return text('No matching passages.');
        return text(
          results
            .map(
              (r) =>
                `## ${r.recording_title} (id: ${r.recording_id})\n` +
                `Recorded: ${isoDate(r.recorded_at)} · at ${formatTimestamp(r.start_time)}\n${r.text}`,
            )
            .join('\n\n'),
        );
      },
    );

    server.registerTool(
      'list_recordings',
      {
        title: 'List recordings',
        description:
          'Lists recordings, newest first. Optionally filter by text (title, tags, transcript) and by a date range (ISO 8601).',
        inputSchema: {
          query: z
            .string()
            .optional()
            .describe('Text to match in title, tags or transcript'),
          from: z.string().datetime({ offset: true }).optional(),
          to: z.string().datetime({ offset: true }).optional(),
          limit: z.number().int().min(1).max(MAX_LIST_LIMIT).optional(),
        },
        annotations: READ_ONLY,
      },
      async ({ query, from, to, limit }) => {
        const page = await this.recordings.list(userId, {
          q: query,
          from,
          to,
          limit: limit ?? DEFAULT_LIST_LIMIT,
        });
        if (page.items.length === 0) return text('No recordings found.');
        return text(
          page.items
            .map(
              (r) =>
                `- ${r.title} (id: ${r.id}) · ${isoDate(r.recorded_at)}` +
                (r.duration_sec
                  ? ` · ${formatTimestamp(r.duration_sec)}`
                  : '') +
                (r.tags.length > 0 ? ` · tags: ${r.tags.join(', ')}` : '') +
                ` · transcript: ${r.transcription_status}`,
            )
            .join('\n'),
        );
      },
    );

    server.registerTool(
      'get_recording',
      {
        title: 'Get recording',
        description:
          'Details of one recording: date, duration, calendar meeting and invited people, AI summary, key points and its tasks.',
        inputSchema: {
          recording_id: z.string().describe('Id returned by the other tools'),
        },
        annotations: READ_ONLY,
      },
      async ({ recording_id }) => {
        const recording = await this.access.findOwned(userId, recording_id);
        const [summary, tasks] = await Promise.all([
          this.summaries.getLatest(recording.id),
          this.actionItems.list(userId, {
            recording_id: recording.id,
            limit: MAX_LIST_LIMIT,
          }),
        ]);
        const lines = [
          `# ${recording.title}`,
          `Recorded: ${isoDate(recording.recorded_at)}`,
          recording.duration_sec
            ? `Duration: ${formatTimestamp(recording.duration_sec)}`
            : null,
          recording.tags.length > 0
            ? `Tags: ${recording.tags.join(', ')}`
            : null,
          recording.calendar_event
            ? `Meeting: ${recording.calendar_event.title}` +
              (recording.calendar_event.attendees.length > 0
                ? ` · invited: ${recording.calendar_event.attendees.join(', ')}`
                : '')
            : null,
          '',
          summary
            ? `## Summary\n${summary.markdown}`
            : '## Summary\nNot available yet.',
          summary && summary.key_points.length > 0
            ? `\n## Key points\n${summary.key_points.map((point) => `- ${point}`).join('\n')}`
            : null,
          tasks.items.length > 0
            ? `\n## Tasks\n${tasks.items.map((task) => `- [${task.is_completed ? 'x' : ' '}] ${task.text}`).join('\n')}`
            : null,
        ];
        return text(
          lines.filter((line): line is string => line !== null).join('\n'),
        );
      },
    );

    server.registerTool(
      'get_transcript',
      {
        title: 'Get transcript',
        description:
          'Full transcript of one recording, one line per speaker turn: [mm:ss] Speaker: text.',
        inputSchema: { recording_id: z.string() },
        annotations: READ_ONLY,
      },
      async ({ recording_id }) => {
        const transcript = await this.transcription.getForUser(
          userId,
          recording_id,
        );
        const body = formatSegmentsForPrompt(
          transcript.segments,
          transcript.speaker_names,
        );
        if (!body) return text('The transcript is empty.');
        return text(
          body.length > MAX_TRANSCRIPT_CHARS
            ? `${body.slice(0, MAX_TRANSCRIPT_CHARS)}\n[... transcript truncated]`
            : body,
        );
      },
    );

    server.registerTool(
      'list_tasks',
      {
        title: 'List tasks',
        description:
          'Tasks (action items) detected in the recordings or added by the user, newest first.',
        inputSchema: {
          status: z
            .enum(['open', 'done', 'all'])
            .optional()
            .describe('Default: open'),
          limit: z.number().int().min(1).max(MAX_LIST_LIMIT).optional(),
        },
        annotations: READ_ONLY,
      },
      async ({ status, limit }) => {
        const filter = status ?? 'open';
        const page = await this.actionItems.list(userId, {
          status: filter === 'all' ? undefined : filter,
          limit: limit ?? DEFAULT_LIST_LIMIT,
        });
        if (page.items.length === 0) return text('No tasks.');
        return text(
          page.items
            .map(
              (task) =>
                `- [${task.is_completed ? 'x' : ' '}] ${task.text}` +
                (task.assignee ? ` · assignee: ${task.assignee}` : '') +
                (task.due_date_time
                  ? ` · due: ${isoDate(task.due_date_time)}`
                  : '') +
                (task.recording_id
                  ? ` · recording id: ${task.recording_id}`
                  : ''),
            )
            .join('\n'),
        );
      },
    );

    return server;
  }
}
