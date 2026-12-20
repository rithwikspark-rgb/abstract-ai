export const types = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;
export function fileType(name: string) {
  const extension = name.toLowerCase().split('.').pop() as keyof typeof types;
  return Object.hasOwn(types, extension) ? types[extension] : undefined;
}
export const TOTAL_UPLOAD = 3_000_000;
