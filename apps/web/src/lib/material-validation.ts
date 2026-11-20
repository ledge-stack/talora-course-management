export const materialCategories = ['NOTE', 'PAST_PAPER', 'SLIDES', 'BOOK_LINK'] as const;

export type MaterialFileExtension = 'pdf' | 'md' | 'doc' | 'docx' | 'ppt' | 'pptx';

export type MaterialFileTypeSpec = {
  extension: MaterialFileExtension;
  label: string;
  contentType: string;
  acceptedMimeTypes: readonly string[];
  minSizeBytes: number;
  disposition: 'inline' | 'attachment';
};

export const MATERIAL_FILE_TYPES: Record<MaterialFileExtension, MaterialFileTypeSpec> = {
  pdf: {
    extension: 'pdf',
    label: 'PDF',
    contentType: 'application/pdf',
    acceptedMimeTypes: ['application/pdf'],
    minSizeBytes: 5,
    disposition: 'inline',
  },
  md: {
    extension: 'md',
    label: 'MD',
    contentType: 'text/markdown',
    acceptedMimeTypes: ['text/markdown', 'text/x-markdown', 'text/plain', 'application/octet-stream', ''],
    minSizeBytes: 1,
    disposition: 'attachment',
  },
  doc: {
    extension: 'doc',
    label: 'DOC',
    contentType: 'application/msword',
    acceptedMimeTypes: ['application/msword', 'application/octet-stream', ''],
    minSizeBytes: 8,
    disposition: 'attachment',
  },
  docx: {
    extension: 'docx',
    label: 'DOCX',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    acceptedMimeTypes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/octet-stream',
      '',
    ],
    minSizeBytes: 8,
    disposition: 'attachment',
  },
  ppt: {
    extension: 'ppt',
    label: 'PPT',
    contentType: 'application/vnd.ms-powerpoint',
    acceptedMimeTypes: ['application/vnd.ms-powerpoint', 'application/octet-stream', ''],
    minSizeBytes: 8,
    disposition: 'attachment',
  },
  pptx: {
    extension: 'pptx',
    label: 'PPTX',
    contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    acceptedMimeTypes: [
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/octet-stream',
      '',
    ],
    minSizeBytes: 8,
    disposition: 'attachment',
  },
};

export const MATERIAL_FILE_ACCEPT =
  '.pdf,.md,.markdown,.doc,.docx,.ppt,.pptx,application/pdf,text/markdown,text/x-markdown,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation';

const UNAMBIGUOUS_MIME_TO_EXTENSION: Record<string, MaterialFileExtension> = {
  'application/pdf': 'pdf',
  'text/markdown': 'md',
  'text/x-markdown': 'md',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

export function resolveMaterialFileType(input: {
  fileName?: unknown;
  mimeType?: unknown;
}): MaterialFileTypeSpec | null {
  const normalizedMime =
    typeof input.mimeType === 'string' ? input.mimeType.trim().toLowerCase().split(';')[0].trim() : '';

  if (typeof input.fileName === 'string' && input.fileName.trim().length > 0) {
    const extMatch = /\.([a-z0-9]+)$/i.exec(input.fileName.trim());
    if (!extMatch) return null;
    const rawExt = extMatch[1].toLowerCase();
    const mappedExt = (rawExt === 'markdown' ? 'md' : rawExt) as MaterialFileExtension;
    if (!Object.prototype.hasOwnProperty.call(MATERIAL_FILE_TYPES, mappedExt)) {
      return null;
    }
    const spec = MATERIAL_FILE_TYPES[mappedExt];
    if (!spec.acceptedMimeTypes.includes(normalizedMime)) {
      return null;
    }
    return spec;
  }

  const extFromMime = UNAMBIGUOUS_MIME_TO_EXTENSION[normalizedMime];
  return extFromMime ? MATERIAL_FILE_TYPES[extFromMime] : null;
}

export function validMaterialLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function validMaterialMetadata(input: Record<string, unknown> | null) {
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  const description = typeof input?.description === 'string' ? input.description.trim() : '';
  const category = input?.category;
  const paperYear = input?.paperYear === '' || input?.paperYear == null ? null : Number(input.paperYear);
  if (
    !title ||
    title.length > 140 ||
    description.length > 1000 ||
    !materialCategories.includes(category as (typeof materialCategories)[number]) ||
    (paperYear !== null &&
      (!Number.isInteger(paperYear) || paperYear < 1950 || paperYear > new Date().getFullYear() + 1))
  ) {
    return null;
  }
  return { title, description, category: category as (typeof materialCategories)[number], paperYear };
}
