import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExcludeEndpoint,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { pickLanguage } from '../ai-connections/authorization-page';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import {
  renderCallbackPage,
  type CallbackProvider,
  type CallbackResult,
} from './callback-page';
import { GoogleDriveService } from './google-drive/google-drive.service';
import { IntegrationsService } from './integrations.service';
import { OneDriveService } from './onedrive/onedrive.service';

const PAGE_ID_MAX_LENGTH = 64;
const SEARCH_MAX_LENGTH = 100;

export class UpdateNotionDto {
  /** Notion page the recordings are written under. */
  @IsOptional()
  @IsString()
  @MaxLength(PAGE_ID_MAX_LENGTH)
  target_id?: string;

  @IsOptional()
  @IsBoolean()
  auto_export?: boolean;
}

/** Google Drive and OneDrive settings. */
export class UpdateFolderExportDto {
  @IsOptional()
  @IsBoolean()
  auto_export?: boolean;
}

export class SearchPagesQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  q?: string;
}

const optionalParam = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

type CallbackHandler = (params: {
  state?: string;
  code?: string;
  error?: string;
}) => Promise<CallbackResult>;

/** Shared by the providers' OAuth redirects: completes the connection, back to the app. */
async function answerCallback(
  req: Request,
  res: Response,
  provider: CallbackProvider,
  complete: CallbackHandler,
): Promise<void> {
  const query = req.query as Record<string, unknown>;
  const result = await complete({
    state: optionalParam(query.state),
    code: optionalParam(query.code),
    error: optionalParam(query.error),
  });
  res
    .setHeader('Cache-Control', 'no-store')
    .type('html')
    .send(
      renderCallbackPage(
        pickLanguage(req.get('accept-language')),
        provider,
        result,
      ),
    );
}

/**
 * Export integrations (Notion, Google Drive, OneDrive): connect with OAuth, pick where
 * the recordings go, toggle automatic export, export one recording.
 */
@ApiTags('integrations')
@ApiBearerAuth('access-token')
@Controller('integrations')
export class IntegrationsController {
  constructor(
    private readonly service: IntegrationsService,
    private readonly googleDrive: GoogleDriveService,
    private readonly oneDrive: OneDriveService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Export integrations of the user' })
  async overview(@GetUser('id') userId: string) {
    const [notion, googleDrive, oneDrive] = await Promise.all([
      this.service.overview(userId),
      this.googleDrive.overview(userId),
      this.oneDrive.overview(userId),
    ]);
    return { notion, google_drive: googleDrive, onedrive: oneDrive };
  }

  @Post('notion/connect')
  @ApiOperation({
    summary: 'Starts the Notion OAuth flow; returns the page to open',
  })
  async connect(@GetUser('id') userId: string) {
    return { url: await this.service.startConnection(userId) };
  }

  /** Notion redirects the browser here after the user allows (or cancels) the access. */
  @Public()
  @Get('notion/callback')
  @ApiExcludeEndpoint()
  callback(@Req() req: Request, @Res() res: Response): Promise<void> {
    return answerCallback(req, res, 'notion', (params) =>
      this.service.completeConnection(params),
    );
  }

  @Get('notion/pages')
  @ApiOperation({ summary: 'Notion pages shared with the connection' })
  async pages(
    @GetUser('id') userId: string,
    @Query() query: SearchPagesQueryDto,
  ) {
    return { items: await this.service.searchPages(userId, query.q) };
  }

  @Patch('notion')
  @ApiOperation({ summary: 'Target page and automatic export' })
  update(@GetUser('id') userId: string, @Body() dto: UpdateNotionDto) {
    return this.service.update(userId, dto);
  }

  @Delete('notion')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Disconnects Notion (revokes the token)' })
  async disconnect(@GetUser('id') userId: string): Promise<void> {
    await this.service.disconnect(userId);
  }

  @Post('notion/export/:recordingId')
  @ApiOperation({ summary: 'Writes one recording to Notion now' })
  exportRecording(
    @GetUser('id') userId: string,
    @Param('recordingId') recordingId: string,
  ) {
    return this.service.exportNow(userId, recordingId);
  }

  // ---------- Google Drive ----------

  @Post('google-drive/connect')
  @ApiOperation({
    summary: 'Starts the Google Drive OAuth flow; returns the page to open',
  })
  async connectGoogleDrive(@GetUser('id') userId: string) {
    return { url: await this.googleDrive.startConnection(userId) };
  }

  /** Google redirects the browser here after the user allows (or cancels) the access. */
  @Public()
  @Get('google-drive/callback')
  @ApiExcludeEndpoint()
  googleDriveCallback(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    return answerCallback(req, res, 'google_drive', (params) =>
      this.googleDrive.completeConnection(params),
    );
  }

  @Patch('google-drive')
  @ApiOperation({ summary: 'Automatic export to Google Drive' })
  updateGoogleDrive(
    @GetUser('id') userId: string,
    @Body() dto: UpdateFolderExportDto,
  ) {
    return this.googleDrive.update(userId, dto);
  }

  @Delete('google-drive')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Disconnects Google Drive (revokes the access)' })
  async disconnectGoogleDrive(@GetUser('id') userId: string): Promise<void> {
    await this.googleDrive.disconnect(userId);
  }

  @Post('google-drive/export/:recordingId')
  @ApiOperation({ summary: 'Writes one recording to Google Drive now' })
  exportRecordingToGoogleDrive(
    @GetUser('id') userId: string,
    @Param('recordingId') recordingId: string,
  ) {
    return this.googleDrive.exportNow(userId, recordingId);
  }

  // ---------- OneDrive ----------

  @Post('onedrive/connect')
  @ApiOperation({
    summary: 'Starts the OneDrive OAuth flow; returns the page to open',
  })
  async connectOneDrive(@GetUser('id') userId: string) {
    return { url: await this.oneDrive.startConnection(userId) };
  }

  /** Microsoft redirects the browser here after the user allows (or cancels) the access. */
  @Public()
  @Get('onedrive/callback')
  @ApiExcludeEndpoint()
  oneDriveCallback(@Req() req: Request, @Res() res: Response): Promise<void> {
    return answerCallback(req, res, 'onedrive', (params) =>
      this.oneDrive.completeConnection(params),
    );
  }

  @Patch('onedrive')
  @ApiOperation({ summary: 'Automatic export to OneDrive' })
  updateOneDrive(
    @GetUser('id') userId: string,
    @Body() dto: UpdateFolderExportDto,
  ) {
    return this.oneDrive.update(userId, dto);
  }

  @Delete('onedrive')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Disconnects OneDrive (removes the stored tokens)' })
  async disconnectOneDrive(@GetUser('id') userId: string): Promise<void> {
    await this.oneDrive.disconnect(userId);
  }

  @Post('onedrive/export/:recordingId')
  @ApiOperation({ summary: 'Writes one recording to OneDrive now' })
  exportRecordingToOneDrive(
    @GetUser('id') userId: string,
    @Param('recordingId') recordingId: string,
  ) {
    return this.oneDrive.exportNow(userId, recordingId);
  }
}
