export const materialCategories = ['NOTE', 'PAST_PAPER', 'SLIDES', 'BOOK_LINK'] as const;

export function validMaterialLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch { return null; }
}

export function validMaterialMetadata(input: Record<string, unknown> | null) {
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  const description = typeof input?.description === 'string' ? input.description.trim() : '';
  const category = input?.category;
  const paperYear = input?.paperYear === '' || input?.paperYear == null ? null : Number(input.paperYear);
  if (!title || title.length > 140 || description.length > 1000 ||
      !materialCategories.includes(category as typeof materialCategories[number]) ||
      (paperYear !== null && (!Number.isInteger(paperYear) || paperYear < 1950 || paperYear > new Date().getFullYear() + 1))) return null;
  return { title, description, category: category as typeof materialCategories[number], paperYear };
}
