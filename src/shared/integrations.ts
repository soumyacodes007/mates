export type IntegrationService = string;

export interface IntegrationServiceInfo {
  slug: string;
  name: string;
  description: string;
  logoUrl?: string;
  categories?: string[];
}

export const integrationServices: Record<
  IntegrationService,
  { name: string; description: string }
> = {
  gmail: {
    name: 'Gmail',
    description: 'Read, search, draft and send email in your Gmail account.',
  },
  googlecalendar: {
    name: 'Google Calendar',
    description: 'See, create and update events across your calendars.',
  },
  googledrive: {
    name: 'Google Drive',
    description: 'Find files and keep documents within reach.',
  },
  googlesheets: { name: 'Google Sheets', description: 'Read and update your spreadsheets.' },
  googledocs: { name: 'Google Docs', description: 'Work with your notes and documents.' },
  slack: { name: 'Slack', description: 'Read channels, search messages and post replies.' },
  notion: { name: 'Notion', description: 'Search pages and databases, create and edit pages.' },
  linear: { name: 'Linear', description: 'Find and work with your projects and issues.' },
  n8n: { name: 'n8n', description: 'Build, test and run your workflows and agents.' },
  outlook: { name: 'Outlook', description: 'Read email and plan your calendar.' },
};

export const integrationServiceIds = Object.keys(integrationServices);

export function integrationMetadata(
  slug: string,
  ...sources: Array<Partial<Pick<IntegrationServiceInfo, 'name' | 'description'>> | undefined>
): Pick<IntegrationServiceInfo, 'name' | 'description'> {
  const metadata = [
    Object.hasOwn(integrationServices, slug) ? integrationServices[slug] : undefined,
    ...sources,
  ];
  return {
    name: metadata.map((source) => source?.name?.trim()).find(Boolean) || slug.replaceAll('_', ' '),
    description: metadata.map((source) => source?.description?.trim()).find(Boolean) || '',
  };
}
