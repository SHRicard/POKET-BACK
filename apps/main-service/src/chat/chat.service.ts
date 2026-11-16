import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ChatMessage,
  ChatMessageDocument,
  ChatSession,
  ChatSessionDocument,
  Citation,
} from '../../../repositories/voice/schemas/chat.schema';
import { ActionItemsService } from '../action-items/action-items.service';
import { LLM_PROVIDER } from '../ai/ai.types';
import type { LlmMessage, LlmProvider } from '../ai/ai.types';
import { notFound } from '../common/errors/api-errors';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
  errorMessage,
} from '../common/errors/pipeline-error';
import { RecordingAccessService } from '../recordings/recording-access.service';
import { SummariesService } from '../summaries/summaries.service';
import {
  formatSegmentsForPrompt,
  formatTimestamp,
} from '../transcription/transcript-format';
import { TranscriptionService } from '../transcription/transcription.service';
import {
  ContextSource,
  citationsFromSourceMarkers,
  citationsFromTimeMarkers,
} from './citations';
import {
  CreateChatSessionDto,
  ListChatSessionsQueryDto,
  SuggestionLocale,
} from './dto/chat.dto';
import { RetrievalService } from './retrieval.service';
import { formatMeetingContext } from '../recordings/calendar-event';

const HISTORY_MAX_MESSAGES = 10;
const RETRIEVAL_TOP_K = 8;
const OPEN_TASKS_IN_CONTEXT = 30;
const SESSION_TITLE_MAX_CHARS = 60;
/** Transcripts longer than this are answered through retrieval instead. */
const FULL_TRANSCRIPT_MAX_CHARS = 100_000;

const BASE_RULES = [
  'You answer questions about the voice recordings of the user.',
  'Answer in the language of the question, in Markdown, concisely.',
  'Only use the provided context. If the answer is not there, say you could not find it in the recordings; never invent facts.',
].join('\n');

const SUGGESTIONS: Record<
  SuggestionLocale,
  { recording: string[]; global: string[] }
> = {
  es: {
    recording: [
      '¿Cuáles fueron las decisiones principales?',
      '¿Qué tareas quedaron pendientes y quién es responsable?',
      'Resume esta grabación en tres puntos',
    ],
    global: [
      '¿Qué tareas tengo pendientes?',
      '¿De qué se habló en mis últimas grabaciones?',
      '¿Qué decisiones se tomaron esta semana?',
    ],
  },
  en: {
    recording: [
      'What were the main decisions?',
      'Which tasks are pending and who owns them?',
      'Summarize this recording in three points',
    ],
    global: [
      'Which tasks do I have pending?',
      'What was discussed in my latest recordings?',
      'What decisions were made this week?',
    ],
  },
};
const DEFAULT_SUGGESTION_LOCALE: SuggestionLocale = 'es';

export type ChatEvent =
  | { event: 'delta'; data: { text: string } }
  | { event: 'citation'; data: Citation }
  | { event: 'done'; data: { message_id: string } }
  | { event: 'error'; data: { code: string; message: string } };

interface AnswerContext {
  system: string;
  /** Turns the finished answer into the citations it relied on. */
  extractCitations: (answer: string) => Citation[];
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @InjectModel(ChatSession.name)
    private readonly sessions: Model<ChatSession>,
    @InjectModel(ChatMessage.name)
    private readonly messages: Model<ChatMessage>,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly retrieval: RetrievalService,
    private readonly transcription: TranscriptionService,
    private readonly summaries: SummariesService,
    private readonly actionItems: ActionItemsService,
    private readonly access: RecordingAccessService,
  ) {}

  async createSession(
    userId: string,
    dto: CreateChatSessionDto,
  ): Promise<ChatSessionDocument> {
    const isRecordingScope = dto.scope === 'recording';
    if (isRecordingScope)
      await this.access.findOwned(userId, dto.recording_id!);
    return this.sessions.create({
      user_id: userId,
      scope: dto.scope,
      recording_id: isRecordingScope ? dto.recording_id : undefined,
    });
  }

  listSessions(
    userId: string,
    query: ListChatSessionsQueryDto,
  ): Promise<ChatSessionDocument[]> {
    return this.sessions
      .find({
        user_id: userId,
        ...(query.scope ? { scope: query.scope } : {}),
        ...(query.recording_id ? { recording_id: query.recording_id } : {}),
      })
      .sort({ created_at: -1 })
      .exec();
  }

  async deleteSession(userId: string, sessionId: string): Promise<void> {
    const session = await this.findSession(userId, sessionId);
    await this.messages.deleteMany({ session_id: session.id }).exec();
    await session.deleteOne();
  }

  async listMessages(
    userId: string,
    sessionId: string,
  ): Promise<ChatMessageDocument[]> {
    const session = await this.findSession(userId, sessionId);
    return this.messages
      .find({ session_id: session.id })
      .sort({ created_at: 1, _id: 1 })
      .exec();
  }

  getSuggestions(scope: 'recording' | 'global', locale?: SuggestionLocale) {
    return {
      suggestions: SUGGESTIONS[locale ?? DEFAULT_SUGGESTION_LOCALE][scope],
    };
  }

  async findSession(
    userId: string,
    sessionId: string,
  ): Promise<ChatSessionDocument> {
    const session = Types.ObjectId.isValid(sessionId)
      ? await this.sessions.findOne({ _id: sessionId, user_id: userId }).exec()
      : null;
    if (!session)
      throw notFound('chat_session_not_found', 'Chat session not found');
    return session;
  }

  /**
   * Stores the user message and streams the assistant answer as SSE events.
   * Failures are reported as an `error` event instead of being thrown, since
   * the HTTP response has already started.
   */
  async *streamAnswer(
    session: ChatSessionDocument,
    content: string,
    signal: AbortSignal,
  ): AsyncGenerator<ChatEvent> {
    try {
      const history = await this.loadHistory(session.id);
      await this.saveUserMessage(session, content);
      const context = await this.buildContext(session, content);

      let answer = '';
      const deltas = this.llm.stream({
        system: context.system,
        messages: [...history, { role: 'user', content }],
        signal,
      });
      for await (const text of deltas) {
        answer += text;
        yield { event: 'delta', data: { text } };
      }

      const citations = context.extractCitations(answer);
      for (const citation of citations) {
        yield { event: 'citation', data: citation };
      }
      const saved = await this.messages.create({
        user_id: session.user_id,
        session_id: session.id,
        role: 'assistant',
        content: answer,
        citations,
      });
      yield { event: 'done', data: { message_id: saved.id } };
    } catch (error) {
      if (signal.aborted) return; // The client went away: nothing to report.
      this.logger.error(`Chat answer failed: ${errorMessage(error)}`);
      yield {
        event: 'error',
        data: {
          code:
            error instanceof PipelineError
              ? error.code
              : PIPELINE_ERROR_CODES.LLM_FAILED,
          message: errorMessage(error),
        },
      };
    }
  }

  // ---------- helpers ----------

  private async loadHistory(sessionId: string): Promise<LlmMessage[]> {
    const recent = await this.messages
      .find({ session_id: sessionId })
      .sort({ created_at: -1, _id: -1 })
      .limit(HISTORY_MAX_MESSAGES)
      .exec();
    return recent
      .reverse()
      .map((message) => ({ role: message.role, content: message.content }));
  }

  private async saveUserMessage(
    session: ChatSessionDocument,
    content: string,
  ): Promise<void> {
    await this.messages.create({
      user_id: session.user_id,
      session_id: session.id,
      role: 'user',
      content,
    });
    if (!session.title) {
      session.title = content.slice(0, SESSION_TITLE_MAX_CHARS);
      await session.save();
    }
  }

  private buildContext(
    session: ChatSessionDocument,
    question: string,
  ): Promise<AnswerContext> {
    return session.scope === 'recording' && session.recording_id
      ? this.buildRecordingContext(
          session.user_id,
          session.recording_id,
          question,
        )
      : this.buildLibraryContext(session.user_id, question);
  }

  /** One recording: the whole transcript when it fits, retrieval otherwise. */
  private async buildRecordingContext(
    userId: string,
    recordingId: string,
    question: string,
  ): Promise<AnswerContext> {
    const recording = await this.access.findOwned(userId, recordingId);
    const transcript = await this.transcription.getLatest(recordingId);
    const transcriptText = transcript
      ? formatSegmentsForPrompt(transcript.segments, transcript.speaker_names)
      : '';

    if (!transcript || transcriptText.length > FULL_TRANSCRIPT_MAX_CHARS) {
      return this.buildLibraryContext(userId, question, recordingId);
    }

    const summary = await this.summaries.getLatest(recordingId);
    const system = [
      BASE_RULES,
      'When you rely on a specific moment, cite its time mark exactly as it appears, e.g. [12:34].',
      '',
      `RECORDING: "${recording.title}" (${recording.recorded_at.toISOString()})`,
      formatMeetingContext(recording.calendar_event),
      summary ? `SUMMARY:\n${summary.markdown}` : '',
      `TRANSCRIPT ([time] Speaker: text):\n${transcriptText}`,
    ].join('\n');

    return {
      system,
      extractCitations: (answer) =>
        citationsFromTimeMarkers(
          answer,
          { id: recording.id, title: recording.title },
          transcript.segments,
        ),
    };
  }

  /** Whole library (or one long recording): numbered retrieved excerpts. */
  private async buildLibraryContext(
    userId: string,
    question: string,
    recordingId?: string,
  ): Promise<AnswerContext> {
    const [chunks, openTasks] = await Promise.all([
      this.retrieval.search(userId, question, {
        limit: RETRIEVAL_TOP_K,
        recordingId,
      }),
      this.actionItems.listOpen(userId, OPEN_TASKS_IN_CONTEXT),
    ]);

    const sources: ContextSource[] = chunks.map((chunk) => ({
      recording_id: chunk.recording_id,
      recording_title: chunk.recording_title,
      start_time: chunk.start_time,
      text: chunk.text,
    }));
    const excerpts = chunks
      .map(
        (chunk, index) =>
          `[${index + 1}] "${chunk.recording_title}" (${chunk.recorded_at.toISOString().slice(0, 10)}, at ${formatTimestamp(chunk.start_time)})\n${chunk.text}`,
      )
      .join('\n\n');
    const tasks = openTasks
      .map((task) => {
        const due = task.due_date_time
          ? ` (due ${task.due_date_time.toISOString().slice(0, 10)})`
          : '';
        return `- ${task.text}${due}`;
      })
      .join('\n');

    const system = [
      BASE_RULES,
      'Every statement taken from an excerpt must cite it with its number in square brackets, e.g. [2].',
      'Questions about tasks must be answered from the OPEN TASKS list.',
      '',
      `TODAY: ${new Date().toISOString().slice(0, 10)}`,
      `EXCERPTS FROM THE RECORDINGS:\n${excerpts || '(no matching excerpts)'}`,
      `OPEN TASKS:\n${tasks || '(none)'}`,
    ].join('\n');

    return {
      system,
      extractCitations: (answer) => citationsFromSourceMarkers(answer, sources),
    };
  }
}
