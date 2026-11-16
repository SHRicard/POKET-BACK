import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  CustomTemplate,
  CustomTemplateDocument,
} from '../../../repositories/voice/schemas/template.schema';
import { notFound } from '../common/errors/api-errors';
import { CreateTemplateDto, UpdateTemplateDto } from './dto/template.dto';
import { ResolvedTemplate, SYSTEM_TEMPLATES } from './system-templates';

@Injectable()
export class TemplatesService {
  constructor(
    @InjectModel(CustomTemplate.name)
    private readonly customTemplates: Model<CustomTemplate>,
  ) {}

  /** System templates followed by the user's own. */
  async list(userId: string): Promise<ResolvedTemplate[]> {
    const own = await this.customTemplates
      .find({ user_id: userId })
      .sort({ created_at: 1 })
      .exec();
    return [...SYSTEM_TEMPLATES, ...own.map(toResolved)];
  }

  /** Finds a system template by key or a custom template owned by the user. */
  async resolve(userId: string, templateId: string): Promise<ResolvedTemplate> {
    const system = SYSTEM_TEMPLATES.find((t) => t.id === templateId);
    if (system) return system;
    return toResolved(await this.findOwned(userId, templateId));
  }

  async create(
    userId: string,
    dto: CreateTemplateDto,
  ): Promise<ResolvedTemplate> {
    const created = await this.customTemplates.create({
      user_id: userId,
      ...dto,
    });
    return toResolved(created);
  }

  async update(
    userId: string,
    templateId: string,
    dto: UpdateTemplateDto,
  ): Promise<ResolvedTemplate> {
    const template = await this.findOwned(userId, templateId);
    template.set(dto);
    return toResolved(await template.save());
  }

  async remove(userId: string, templateId: string): Promise<void> {
    const template = await this.findOwned(userId, templateId);
    await template.deleteOne();
  }

  private async findOwned(
    userId: string,
    templateId: string,
  ): Promise<CustomTemplateDocument> {
    const template = Types.ObjectId.isValid(templateId)
      ? await this.customTemplates
          .findOne({ _id: templateId, user_id: userId })
          .exec()
      : null;
    if (!template) throw notFound('template_not_found', 'Template not found');
    return template;
  }
}

function toResolved(template: CustomTemplateDocument): ResolvedTemplate {
  return {
    id: template.id,
    name: template.name,
    description: template.description,
    sections: template.sections,
    is_system: false,
  };
}
