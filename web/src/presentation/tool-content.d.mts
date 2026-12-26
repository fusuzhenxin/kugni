export interface ToolContent {
  name: string;
  title: string;
  description: string;
  keywords: string[];
  intro: string;
  heading: string;
  overview: string;
  capabilities: [string, string][];
  steps: string[];
  results: string;
  faq: [string, string][];
}
export function getToolContent(
  path: string,
  locale?: string,
): ToolContent | undefined;
export function renderToolGuide(path: string, locale?: string): string;
