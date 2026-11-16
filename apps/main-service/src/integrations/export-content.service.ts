import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ActionItem } from '../../../repositories/voice/schemas/action-item.schema';
import { Summary } from '../../../repositories/voice/schemas/summary.schema';
import { Transcript } from '../../../repositories/voice/schemas/transcript.schema';
import { RecordingAccessService } from '../recordings/recording-access.service';
import { formatSegmentsForPrompt } from '../transcription/transcript-format';
import type { RecordingExportContent } from './export-content';

const MAX_TASKS = 100;

/** Gathers what an export integration writes for one recording of the user. */
@Injectable()
export class ExportContentService {
  constructor(
    @InjectModel(Summary.name) private readonly summaries: Model<Summary>,
    @InjectModel(Transcript.name)
    private readonly transcripts: Model<Transcript>,
    @InjectModel(ActionItem.name)
    private readonly actionItems: Model<ActionItem>,
    private readonly access: RecordingAccessService,
  ) {}

  async load(
    userId: string,
    recordingId: string,
  ): Promise<RecordingExportContent> {
    const recording = await this.access.findOwned(userId, recordingId);
    const [summary, transcript, tasks] = await Promise.all([
      this.summaries
        .findOne({ recording_id: recordingId })
        .sort({ version: -1 })
        .exec(),
      this.transcripts
        .findOne({ recording_id: recordingId })
        .sort({ version: -1 })
        .exec(),
      this.actionItems
        .find({ user_id: userId, recording_id: recordingId })
        .sort({ created_at: 1 })
        .limit(MAX_TASKS)
        .exec(),
    ]);
    const transcriptText = transcript
      ? formatSegmentsForPrompt(transcript.segments, transcript.speaker_names)
      : '';
    const event = recording.calendar_event;
    return {
      title: recording.title,
      recordedAt: recording.recorded_at,
      durationSec: recording.duration_sec,
      meeting: event
        ? {
            title: event.title,
            attendees: event.attendees,
            location: event.location,
          }
        : null,
      summaryMarkdown: summary?.markdown ?? null,
      keyPoints: summary?.key_points ?? [],
      tasks: tasks.map((task) => ({
        text: task.text,
        done: task.is_completed,
        assignee: task.assignee ?? null,
        due: task.due_date_time ?? null,
      })),
      transcriptLines: transcriptText ? transcriptText.split('\n') : [],
      language: summary?.language ?? transcript?.language ?? 'es',
    };
  }
}
