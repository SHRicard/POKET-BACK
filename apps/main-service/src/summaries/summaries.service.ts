import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  Recording,
  RecordingDocument,
} from '../../../repositories/voice/schemas/recording.schema';
import {
  Summary,
  SummaryDocument,
} from '../../../repositories/voice/schemas/summary.schema';
import { DEFAULT_TEMPLATE_ID } from '../../../repositories/voice/schemas/user-settings.schema';
import { ActionItemsService } from '../action-items/action-items.service';
import { LLM_PROVIDER } from '../ai/ai.types';
import type { LlmProvider } from '../ai/ai.types';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
  errorMessage,
} from '../common/errors/pipeline-error';
import { formatMeetingContext } from '../recordings/calendar-event';
import { RecordingAccessService } from '../recordings/recording-access.service';
import { SettingsService } from '../settings/settings.service';
import { ResolvedTemplate } from '../templates/system-templates';
import { TemplatesService } from '../templates/templates.service';
import {
  formatSegmentsForPrompt,
  plainText,
} from '../transcription/transcript-format';
import {
  SEARCH_TEXT_MAX_CHARS,
  TranscriptionService,
} from '../transcription/transcription.service';
import {
  PART_NOTES_SCHEMA,
  PART_NOTES_SCHEMA_NAME,
  SUMMARY_SCHEMA,
  SUMMARY_SCHEMA_NAME,
  SummaryDraft,
  buildPartNotesSystemPrompt,
  buildSummarySystemPrompt,
  resolveOutputLanguage,
  splitByLines,
  validateSummaryDraft,
} from './summary-prompt';

/** Above this size the transcript is condensed part by part first (map-reduce). */
const SINGLE_PASS_MAX_CHARS = 120_000;
const PART_MAX_CHARS = 60_000;

export interface GenerateSummaryOptions {
  template_id?: string;
  language?: string;
}

@Injectable()
export class SummariesService {
  private readonly logger = new Logger(SummariesService.name);

  constructor(
    @InjectModel(Summary.name) private readonly summaries: Model<Summary>,
    @InjectModel(Recording.name) private readonly recordings: Model<Recording>,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly transcription: TranscriptionService,
    private readonly templates: TemplatesService,
    private readonly actionItems: ActionItemsService,
    private readonly settings: SettingsService,
    private readonly access: RecordingAccessService,
  ) {}

  /**
   * Generates a new summary version from the latest transcript, then updates
   * the title (unless the user edited it) and stores the detected tasks.
   */
  async generate(
    recording: RecordingDocument,
    options: GenerateSummaryOptions = {},
  ): Promise<SummaryDocument> {
    const transcript = await this.transcription.getLatest(recording.id);
    if (!transcript || plainText(transcript.segments).trim().length === 0) {
      throw new PipelineError(
        PIPELINE_ERROR_CODES.EMPTY_TRANSCRIPT,
        'The transcript is empty, there is nothing to summarize',
      );
    }

    const userId = recording.user_id;
    const settings = await this.settings.get(userId);
    const language = resolveOutputLanguage(
      options.language ?? settings.summary_language,
      transcript.language,
    );
    const template = await this.resolveTemplate(
      userId,
      options.template_id ?? settings.default_template_id,
    );

    const transcriptText = formatSegmentsForPrompt(
      transcript.segments,
      transcript.speaker_names,
    );
    const source = await this.condenseIfLong(transcriptText, language);
    const draft = await this.requestDraft(
      template,
      language,
      recording,
      source,
    );

    const summary = await this.saveNewVersion(
      recording,
      template,
      language,
      draft,
    );
    await this.recordings.updateOne(
      // A user title or a calendar event title is better than a generated one.
      { _id: recording._id, title_edited_by_user: false, calendar_event: null },
      { $set: { title: draft.title } },
    );
    await this.recordings.updateOne(
      { _id: recording._id },
      {
        $set: {
          search_text:
            `${plainText(transcript.segments)}\n${draft.markdown}`.slice(
              0,
              SEARCH_TEXT_MAX_CHARS,
            ),
        },
      },
    );
    await this.actionItems.addDetected(
      userId,
      recording.id,
      draft.action_items,
    );
    return summary;
  }

  async list(userId: string, recordingId: string): Promise<SummaryDocument[]> {
    await this.access.findOwned(userId, recordingId);
    return this.summaries
      .find({ recording_id: recordingId })
      .sort({ version: -1 })
      .exec();
  }

  getLatest(recordingId: string): Promise<SummaryDocument | null> {
    return this.summaries
      .findOne({ recording_id: recordingId })
      .sort({ version: -1 })
      .exec();
  }

  // ---------- helpers ----------

  /** A deleted custom template must not block processing: use the default. */
  private async resolveTemplate(
    userId: string,
    templateId: string,
  ): Promise<ResolvedTemplate> {
    try {
      return await this.templates.resolve(userId, templateId);
    } catch (error) {
      this.logger.warn(
        `Template ${templateId} is not available (${errorMessage(error)}), using ${DEFAULT_TEMPLATE_ID}`,
      );
      return this.templates.resolve(userId, DEFAULT_TEMPLATE_ID);
    }
  }

  /** Map step: long transcripts are reduced to notes, part by part. */
  private async condenseIfLong(
    transcriptText: string,
    language: string,
  ): Promise<string> {
    if (transcriptText.length <= SINGLE_PASS_MAX_CHARS) {
      return `TRANSCRIPT ([time] Speaker: text):\n${transcriptText}`;
    }
    const parts = splitByLines(transcriptText, PART_MAX_CHARS);
    const system = buildPartNotesSystemPrompt(language);
    const notes: string[] = [];
    for (const [index, part] of parts.entries()) {
      const result = await this.llm.completeJson<{ notes: string }>({
        system,
        user: `PART ${index + 1} OF ${parts.length}:\n${part}`,
        schemaName: PART_NOTES_SCHEMA_NAME,
        schema: PART_NOTES_SCHEMA,
        tier: 'light',
        background: true,
      });
      notes.push(`--- Part ${index + 1} ---\n${result.notes}`);
    }
    return `NOTES TAKEN FROM CONSECUTIVE PARTS OF THE TRANSCRIPT:\n${notes.join('\n\n')}`;
  }

  private async requestDraft(
    template: ResolvedTemplate,
    language: string,
    recording: RecordingDocument,
    source: string,
  ): Promise<SummaryDraft> {
    const raw = await this.llm.completeJson<unknown>({
      system: buildSummarySystemPrompt({
        template,
        language,
        recordedAt: recording.recorded_at,
        meetingContext: formatMeetingContext(recording.calendar_event),
      }),
      user: source,
      schemaName: SUMMARY_SCHEMA_NAME,
      schema: SUMMARY_SCHEMA,
      background: true,
    });
    return validateSummaryDraft(raw);
  }

  private async saveNewVersion(
    recording: RecordingDocument,
    template: ResolvedTemplate,
    language: string,
    draft: SummaryDraft,
  ): Promise<SummaryDocument> {
    const previous = await this.getLatest(recording.id);
    return this.summaries.create({
      user_id: recording.user_id,
      recording_id: recording.id,
      template_id: template.id,
      version: (previous?.version ?? 0) + 1,
      title: draft.title,
      markdown: draft.markdown,
      key_points: draft.key_points,
      model: this.llm.defaultModel,
      language,
    });
  }
}
