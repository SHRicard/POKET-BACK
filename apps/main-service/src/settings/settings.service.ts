import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User } from '../../../repositories/users/user.schema';
import {
  UserSettings,
  UserSettingsDocument,
} from '../../../repositories/voice/schemas/user-settings.schema';
import { TemplatesService } from '../templates/templates.service';
import { UpdateSettingsDto, UserLanguage } from './dto/settings.dto';

/** `GET /settings` payload: the voice settings plus the language stored on the user profile. */
export type SettingsView = Record<string, unknown> & {
  language: string;
  language_confirmed: boolean;
  tour_completed: boolean;
};

@Injectable()
export class SettingsService {
  constructor(
    @InjectModel(UserSettings.name)
    private readonly settings: Model<UserSettings>,
    @InjectModel(User.name)
    private readonly users: Model<User>,
    private readonly templates: TemplatesService,
  ) {}

  /** Returns the user's settings, creating them with defaults on first use. */
  async get(userId: string): Promise<UserSettingsDocument> {
    return this.settings
      .findOneAndUpdate(
        { user_id: userId },
        { $setOnInsert: { user_id: userId } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      )
      .exec();
  }

  /** Settings as returned to the app, including the profile language. */
  async getView(userId: string): Promise<SettingsView> {
    const [settings, user] = await Promise.all([
      this.get(userId),
      this.users
        .findById(userId, {
          language: 1,
          languageConfirmed: 1,
          tourCompleted: 1,
        })
        .lean()
        .exec(),
    ]);
    if (!user) throw new NotFoundException('User not found');
    return {
      ...(settings.toJSON() as unknown as Record<string, unknown>),
      language: user.language,
      language_confirmed: user.languageConfirmed === true,
      tour_completed: user.tourCompleted === true,
    };
  }

  async update(userId: string, dto: UpdateSettingsDto): Promise<SettingsView> {
    const { tour_completed: tourCompleted, ...voiceSettings } = dto;
    if (tourCompleted !== undefined) {
      const updated = await this.users
        .updateOne({ _id: userId }, { $set: { tourCompleted } })
        .exec();
      if (updated.matchedCount === 0)
        throw new NotFoundException('User not found');
    }
    if (voiceSettings.default_template_id !== undefined) {
      // Throws `template_not_found` for unknown or foreign templates.
      await this.templates.resolve(userId, voiceSettings.default_template_id);
    }
    const current = await this.get(userId);
    current.set(voiceSettings);
    await current.save();
    return this.getView(userId);
  }

  /**
   * Stores the language the user picked on their profile and makes every new transcript, summary,
   * title, task list and mind map use it. Recordings processed before keep their language until
   * they are transcribed / summarized again.
   */
  async setLanguage(
    userId: string,
    language: UserLanguage,
  ): Promise<SettingsView> {
    const updated = await this.users
      .updateOne(
        { _id: userId },
        { $set: { language, languageConfirmed: true } },
      )
      .exec();
    if (updated.matchedCount === 0)
      throw new NotFoundException('User not found');

    const current = await this.get(userId);
    current.set({
      transcription_language: language,
      summary_language: language,
    });
    await current.save();
    return this.getView(userId);
  }
}
