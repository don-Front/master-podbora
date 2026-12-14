export const LIQUID_TZ_MAX_BYTES = 10 * 1024 * 1024;
const LIQUID_TZ_EXTS = ['.pdf', '.doc', '.docx', '.txt', '.zip', '.rar'];

export const ORDER_SPECS_MAX_BYTES = 15 * 1024 * 1024;
const ORDER_SPECS_EXTS = ['.pdf', '.docx'];
export const ORDER_SPECS_ACCEPT =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** accept для input[type=file] на шаге ТЗ */
export const LIQUID_TZ_ACCEPT =
  '.pdf,.doc,.docx,.txt,.zip,.rar,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,application/zip,application/x-zip-compressed,application/x-rar-compressed,application/vnd.rar';

export function isAllowedOrderSpecsFile(file) {
  if (!file) return false;
  const n = (file.name || '').toLowerCase();
  if (ORDER_SPECS_EXTS.some((ext) => n.endsWith(ext))) return true;
  const t = (file.type || '').toLowerCase();
  return (
    t === 'application/pdf' ||
    t === 'application/x-pdf' ||
    t === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

export function isAllowedLiquidTzFile(file) {
  if (!file?.name) return false;
  const n = file.name.toLowerCase();
  return LIQUID_TZ_EXTS.some((ext) => n.endsWith(ext));
}
