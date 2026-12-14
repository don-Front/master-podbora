function fileNameFromUrl(url) {
  try {
    const pathname = new URL(url).pathname;
    const last = pathname.split('/').filter(Boolean).pop();
    return last ? decodeURIComponent(last) : '';
  } catch {
    const last = String(url || '').split('/').filter(Boolean).pop();
    return last ? decodeURIComponent(last) : '';
  }
}

function attachmentFileKind(filename, url) {
  const name = String(filename || fileNameFromUrl(url) || '')
    .trim()
    .toLowerCase()
    .split('?')[0]
    .split('#')[0];
  if (name.endsWith('.docx')) return 'docx';
  if (name.endsWith('.doc')) return 'doc';
  return 'pdf';
}

function attachmentKindLabel(kind) {
  if (kind === 'docx') return 'DOCX';
  if (kind === 'doc') return 'DOC';
  return 'PDF';
}

export function AttachmentPdfCard({ url, filename, title = 'Файл для скачивания' }) {
  if (!url) return null;
  const displayName = filename || fileNameFromUrl(url) || 'Вложение.pdf';
  const fileKind = attachmentFileKind(displayName, url);
  const kindLabel = attachmentKindLabel(fileKind);
  return (
    <div className={`chat-widget__pdf-card chat-widget__pdf-card--attachment chat-widget__pdf-card--${fileKind}`}>
      <a
        className={`chat-widget__pdf-preview-box chat-widget__pdf-preview-box--${fileKind}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        download
        title={`Скачать ${displayName}`}
      >
        <div className="chat-widget__pdf-placeholder">
          <span className={`chat-widget__pdf-label chat-widget__pdf-label--${fileKind}`}>{kindLabel}</span>
        </div>
        <span className="chat-widget__pdf-download" aria-hidden="true">
          ↓
        </span>
      </a>
      <div className="chat-widget__pdf-name">{title}</div>
      <div className="chat-widget__tz-nested-desc">{displayName}</div>
    </div>
  );
}
