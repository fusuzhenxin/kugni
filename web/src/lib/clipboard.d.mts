export type ClipboardCopyResult = "copied" | "manual";
export function copyText(
  value: string,
  options?: {
    locale?: string;
    manualTarget?: HTMLInputElement | HTMLTextAreaElement | null;
  },
): Promise<ClipboardCopyResult>;
