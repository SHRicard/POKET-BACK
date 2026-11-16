import type { TemplateSection } from '../../../repositories/voice/schemas/template.schema';

export interface ResolvedTemplate {
  /** System templates use their key as id. */
  id: string;
  name: string;
  description?: string;
  sections: TemplateSection[];
  is_system: boolean;
}

/**
 * Built-in summary templates. Section instructions are prompts for the model;
 * the summary itself is written in the language chosen by the user.
 */
export const SYSTEM_TEMPLATES: readonly ResolvedTemplate[] = [
  {
    id: 'general_summary',
    name: 'General summary',
    description: 'Short overview and key points',
    sections: [
      {
        title: 'Overview',
        instructions: 'Summarize the recording in one short paragraph.',
      },
      {
        title: 'Key points',
        instructions: 'List the most important ideas as bullet points.',
      },
    ],
    is_system: true,
  },
  {
    id: 'meeting_actionable_summary',
    name: 'Meeting: action items',
    description: 'Decisions, owners and next steps',
    sections: [
      {
        title: 'Decisions',
        instructions: 'List every decision that was made.',
      },
      {
        title: 'Owners',
        instructions: 'For each commitment, state who is responsible.',
      },
      {
        title: 'Next steps',
        instructions: 'List the next steps with dates when mentioned.',
      },
    ],
    is_system: true,
  },
  {
    id: 'meeting_detailed_summary',
    name: 'Meeting: detailed',
    description: 'Topic by topic, with relevant quotes',
    sections: [
      {
        title: 'Context',
        instructions: 'Explain the purpose of the meeting and who took part.',
      },
      {
        title: 'Topics',
        instructions:
          'For each topic discussed, write a sub-heading, a detailed summary and one or two short relevant quotes.',
      },
      {
        title: 'Open questions',
        instructions: 'List questions that were left unresolved.',
      },
    ],
    is_system: true,
  },
  {
    id: 'meeting_executive_summary',
    name: 'Meeting: executive',
    description: 'Five lines for leadership',
    sections: [
      {
        title: 'Executive summary',
        instructions:
          'Write at most five concise lines aimed at senior management: outcome, impact, risks and required decisions.',
      },
    ],
    is_system: true,
  },
  {
    id: 'meeting_super_summarizer',
    name: 'Super summary',
    description: 'Executive summary, topics, actions and risks',
    sections: [
      {
        title: 'Executive summary',
        instructions: 'Write a short summary for leadership.',
      },
      { title: 'Topics', instructions: 'Summarize each topic discussed.' },
      {
        title: 'Actions',
        instructions: 'List agreed actions with owner and date when available.',
      },
      {
        title: 'Risks',
        instructions: 'List risks, blockers and concerns that were raised.',
      },
    ],
    is_system: true,
  },
  {
    id: 'event_summary',
    name: 'Event / class',
    description: 'Main ideas and takeaways',
    sections: [
      {
        title: 'Main ideas',
        instructions: 'Explain the main ideas presented.',
      },
      {
        title: 'Takeaways',
        instructions: 'List the practical learnings and takeaways.',
      },
    ],
    is_system: true,
  },
  {
    id: 'legal_document_summary',
    name: 'Legal document',
    description: 'Parties, obligations, deadlines and risks',
    sections: [
      { title: 'Parties', instructions: 'Identify the parties involved.' },
      {
        title: 'Obligations',
        instructions: 'List the obligations of each party.',
      },
      { title: 'Deadlines', instructions: 'List dates, terms and deadlines.' },
      {
        title: 'Risks',
        instructions: 'Point out risks, penalties and ambiguous clauses.',
      },
    ],
    is_system: true,
  },
];
