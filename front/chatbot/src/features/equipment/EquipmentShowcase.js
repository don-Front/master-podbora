import { useEffect, useMemo, useState } from 'react';
import { getEquipmentImageCandidateUrlsFromItem } from '../../config';
import { getBundledEquipmentImageUrls } from '../../assets/equipmentImages';

export function EquipmentShowcase({ items, onPick, onCurrentItemChange, pickDisabled = false }) {
  const [idx, setIdx] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);
  const [urlIndex, setUrlIndex] = useState(0);

  const n = Array.isArray(items) ? items.length : 0;
  const item = n > 0 ? items[idx] || {} : {};
  const label = (item.model || item.name || '').trim() || '—';
  const single = n === 1;

  const imageCandidates = useMemo(
    () => [
      ...getEquipmentImageCandidateUrlsFromItem(item),
      ...getBundledEquipmentImageUrls(item),
    ],
    [item.id, item.image, item.image_url, item.image_path, item.model, item.name]
  );
  const src = imageCandidates[urlIndex] || '';

  useEffect(() => {
    setImageFailed(false);
    setUrlIndex(0);
  }, [idx, items]);

  useEffect(() => {
    if (typeof onCurrentItemChange !== 'function') return;
    onCurrentItemChange(n > 0 ? items[idx] || {} : {});
  }, [idx, items, n, onCurrentItemChange]);

  if (!Array.isArray(items) || items.length === 0) return null;

  const handleSelectCurrent = () => {
    if (pickDisabled) return;
    if (typeof onPick !== 'function' || !item || Object.keys(item).length === 0) return;
    onPick({ ...item });
  };

  return (
    <div className="chat-widget__equipment">
      {!single && (
        <div className="chat-widget__equipment-toolbar" aria-label="Слайдер приборов">
          <button
            type="button"
            className="chat-widget__eq-nav"
            disabled={idx <= 0}
            onClick={() => setIdx((i) => Math.max(0, i - 1))}
            aria-label="Предыдущий"
          >
            ‹
          </button>
          <span className="chat-widget__eq-counter">
            {idx + 1} / {n}
          </span>
          <button
            type="button"
            className="chat-widget__eq-nav"
            disabled={idx >= n - 1}
            onClick={() => setIdx((i) => Math.min(n - 1, i + 1))}
            aria-label="Следующий"
          >
            ›
          </button>
        </div>
      )}
      <div
        className={`chat-widget__equipment-card chat-widget__equipment-card--selectable${
          pickDisabled ? ' chat-widget__equipment-card--disabled' : ''
        }`}
        role="button"
        tabIndex={pickDisabled ? -1 : 0}
        onClick={handleSelectCurrent}
        onKeyDown={(e) => {
          if (pickDisabled) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleSelectCurrent();
          }
        }}
        aria-disabled={pickDisabled}
        aria-label={`Получить цену: ${label}`}
      >
        {src && !imageFailed ? (
          <img
            key={`${src}-${urlIndex}`}
            className="chat-widget__equipment-img"
            src={src}
            alt={label}
            onError={() => {
              if (process.env.NODE_ENV === 'development') {
                // eslint-disable-next-line no-console
                console.warn('[equipment image] load failed, tried:', src, 'raw:', item?.image);
              }
              if (urlIndex + 1 < imageCandidates.length) {
                setUrlIndex((i) => i + 1);
              } else {
                setImageFailed(true);
              }
            }}
          />
        ) : null}
        {(!src || imageFailed) && (
          <div className="chat-widget__equipment-placeholder">
            {imageFailed
              ? 'Превью не загрузилось (проверьте поле image в ответе и файл в templates/static/equipment на сервере Django).'
              : 'Нет изображения'}
            {imageFailed && src && (
              <div className="chat-widget__equipment-url-hint" title={src}>
                {src.length > 48 ? `${src.slice(0, 46)}…` : src}
              </div>
            )}
          </div>
        )}
        <div className="chat-widget__equipment-model">{label}</div>
        {item.name && item.name !== item.model && (item.name || '').trim() && (
          <div className="chat-widget__equipment-name">{item.name}</div>
        )}
      </div>
    </div>
  );
}
