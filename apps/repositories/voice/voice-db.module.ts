import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ActionItem, ActionItemSchema } from './schemas/action-item.schema';
import {
  ChatMessage,
  ChatMessageSchema,
  ChatSession,
  ChatSessionSchema,
} from './schemas/chat.schema';
import { Chunk, ChunkSchema } from './schemas/chunk.schema';
import { Device, DeviceSchema } from './schemas/device.schema';
import { MindMap, MindMapSchema } from './schemas/mind-map.schema';
import { Recording, RecordingSchema } from './schemas/recording.schema';
import { Summary, SummarySchema } from './schemas/summary.schema';
import {
  CustomTemplate,
  CustomTemplateSchema,
} from './schemas/template.schema';
import {
  OAuthClient,
  OAuthClientSchema,
  OAuthConnection,
  OAuthConnectionSchema,
  OAuthRequest,
  OAuthRequestSchema,
} from './schemas/oauth.schema';
import {
  IntegrationAuthState,
  IntegrationAuthStateSchema,
  IntegrationConnection,
  IntegrationConnectionSchema,
  RecordingExport,
  RecordingExportSchema,
} from './schemas/integration.schema';
import { Transcript, TranscriptSchema } from './schemas/transcript.schema';
import {
  UserSettings,
  UserSettingsSchema,
} from './schemas/user-settings.schema';

/**
 * Registers every schema of the voice-notes domain. Feature services inject
 * the models directly with `@InjectModel(X.name)`.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Recording.name, schema: RecordingSchema },
      { name: Device.name, schema: DeviceSchema },
      { name: Transcript.name, schema: TranscriptSchema },
      { name: Summary.name, schema: SummarySchema },
      { name: CustomTemplate.name, schema: CustomTemplateSchema },
      { name: ActionItem.name, schema: ActionItemSchema },
      { name: ChatSession.name, schema: ChatSessionSchema },
      { name: ChatMessage.name, schema: ChatMessageSchema },
      { name: MindMap.name, schema: MindMapSchema },
      { name: Chunk.name, schema: ChunkSchema },
      { name: UserSettings.name, schema: UserSettingsSchema },
      { name: OAuthClient.name, schema: OAuthClientSchema },
      { name: OAuthRequest.name, schema: OAuthRequestSchema },
      { name: OAuthConnection.name, schema: OAuthConnectionSchema },
      { name: IntegrationConnection.name, schema: IntegrationConnectionSchema },
      { name: IntegrationAuthState.name, schema: IntegrationAuthStateSchema },
      { name: RecordingExport.name, schema: RecordingExportSchema },
    ]),
  ],
  exports: [MongooseModule],
})
export class VoiceDbModule {}
