import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { UserDbModule } from '../../repositories/users/user-db.module';
import { VoiceDbModule } from '../../repositories/voice/voice-db.module';
import { ActionItemsController } from './action-items/action-items.controller';
import { AiConnectionsController } from './ai-connections/ai-connections.controller';
import { AiConnectionsService } from './ai-connections/ai-connections.service';
import { McpController } from './ai-connections/mcp.controller';
import { McpToolsService } from './ai-connections/mcp-tools.service';
import { OAuthController } from './ai-connections/oauth.controller';
import { ActionItemsService } from './action-items/action-items.service';
import { AiModule } from './ai/ai.module';
import { AudioModule } from './audio/audio.module';
import { ChatController } from './chat/chat.controller';
import { ChatService } from './chat/chat.service';
import { RetrievalService } from './chat/retrieval.service';
import { DevicesController } from './devices/devices.controller';
import { DevicesService } from './devices/devices.service';
import { IntegrationsController } from './integrations/integrations.controller';
import { ExportContentService } from './integrations/export-content.service';
import { GoogleDriveService } from './integrations/google-drive/google-drive.service';
import { IntegrationsService } from './integrations/integrations.service';
import { OneDriveService } from './integrations/onedrive/onedrive.service';
import { TokenVault } from './integrations/token-vault.service';
import { MindMapsController } from './mindmaps/mindmaps.controller';
import { MindMapsService } from './mindmaps/mindmaps.service';
import { PipelineService } from './pipeline/pipeline.service';
import { RecordingAccessService } from './recordings/recording-access.service';
import { RecordingsController } from './recordings/recordings.controller';
import { RecordingsService } from './recordings/recordings.service';
import { SettingsController } from './settings/settings.controller';
import { SettingsService } from './settings/settings.service';
import { StorageModule } from './storage/storage.module';
import { SummariesController } from './summaries/summaries.controller';
import { SummariesService } from './summaries/summaries.service';
import { TemplatesController } from './templates/templates.controller';
import { TemplatesService } from './templates/templates.service';
import { TranscriptionController } from './transcription/transcription.controller';
import { TranscriptionService } from './transcription/transcription.service';
import { SpeechController } from './speech/speech.controller';
import { SpeechService } from './speech/speech.service';
import { TurnSegmenterService } from './transcription/turn-segmenter.service';

/**
 * The voice-notes domain: recordings and everything derived from them
 * (transcripts, summaries, tasks, chat, mind maps) plus devices, settings and
 * the AI connections (OAuth + MCP server for external assistants).
 *
 * The features live in one Nest module because the processing pipeline ties
 * them together; each keeps its own folder, controller and service.
 */
@Module({
  imports: [
    ConfigModule,
    VoiceDbModule,
    UserDbModule,
    AiModule,
    AudioModule,
    StorageModule,
  ],
  controllers: [
    RecordingsController,
    TranscriptionController,
    SummariesController,
    TemplatesController,
    ActionItemsController,
    ChatController,
    MindMapsController,
    DevicesController,
    SettingsController,
    AiConnectionsController,
    OAuthController,
    McpController,
    IntegrationsController,
    SpeechController,
  ],
  providers: [
    RecordingAccessService,
    RecordingsService,
    PipelineService,
    TranscriptionService,
    TurnSegmenterService,
    SummariesService,
    TemplatesService,
    ActionItemsService,
    RetrievalService,
    ChatService,
    MindMapsService,
    DevicesService,
    SettingsService,
    AiConnectionsService,
    McpToolsService,
    IntegrationsService,
    GoogleDriveService,
    OneDriveService,
    ExportContentService,
    TokenVault,
    SpeechService,
  ],
})
export class VoiceNotesModule {}
