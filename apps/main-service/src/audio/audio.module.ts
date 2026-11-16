import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AudioToolsService } from './audio-tools.service';

@Module({
  imports: [ConfigModule],
  providers: [AudioToolsService],
  exports: [AudioToolsService],
})
export class AudioModule {}
