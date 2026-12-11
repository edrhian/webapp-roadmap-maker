export function makeTemplate(root?: string): Promise<string>;
export function viewerTemplate(): { name: string; resolveId(id: string): string | null; load(id: string): Promise<string | null> };
