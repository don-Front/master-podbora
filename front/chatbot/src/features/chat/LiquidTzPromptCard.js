/** Карточка-подсказка для шага загрузки ТЗ (стиль как в макете). */
export function LiquidTzPromptCard({ templateUrl }) {
  const previewBox = (
    <div className="chat-widget__pdf-preview-box chat-widget__tz-preview-box">
      <div className="chat-widget__pdf-placeholder">
        <span className="chat-widget__pdf-label">DOC</span>
      </div>
      <span className="chat-widget__pdf-download" aria-hidden="true">
        ↓
      </span>
    </div>
  );

  return (
    <div className="chat-widget__tz-card" role="region" aria-label="Загрузка технического задания">
      <div className="chat-widget__tz-clipboard-row">
        <span className="chat-widget__tz-clipboard" aria-hidden="true">
          📋
        </span>
      </div>

      <div className="chat-widget__tz-card-headline">Прикрепите своё ТЗ или заполните опросный лист</div>

      <div className="chat-widget__tz-card-sub">
        <p className="chat-widget__tz-card-sub-p">
          Допустимые форматы: PDF, DOC, DOCX, TXT, ZIP, RAR — до 10 МБ.
        </p>
        <p className="chat-widget__tz-card-sub-p">
          Документ можно подписать электронной подписью или вручную — по желанию. Без вложения нажмите
          «Далее».
        </p>
      </div>

      <a
        className="chat-widget__tz-download-anchor"
        href={templateUrl}
        target="_blank"
        rel="noopener noreferrer"
        download
        title="Скачать опросный лист (Опросный_лист_PURS.doc)"
      >
        {previewBox}
      </a>

      <div className="chat-widget__tz-file-caption">
        <div className="chat-widget__tz-nested-title">Опросный лист (шаблон)</div>
        <div className="chat-widget__tz-nested-desc">
          Скачайте шаблон, заполните его и прикрепите файл ниже кнопкой «📎». Если используете своё ТЗ —
          просто прикрепите его или нажмите «Далее».
        </div>
      </div>
    </div>
  );
}
