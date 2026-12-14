/** Карточка контактов после успешной заявки на установку «жидкость». */
export function LiquidVerificationConsultCard() {
  return (
    <div className="chat-widget__liquid-consult" role="region" aria-label="Контакты для консультации">
      <div className="chat-widget__liquid-consult-icon" aria-hidden="true">
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M7 9h10v1.5H7V9zm0 3h6v1.5H7V12z"
            fill="rgba(30,58,95,0.35)"
          />
          <path
            d="M5 5.5h14a1.5 1.5 0 011.5 1.5v10A1.5 1.5 0 0119 18.5H5A1.5 1.5 0 013.5 17V7A1.5 1.5 0 015 5.5z"
            stroke="rgba(30,58,95,0.45)"
            strokeWidth="1.35"
          />
          <path
            d="M8 21.5h8"
            stroke="rgba(30,58,95,0.35)"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <div className="chat-widget__liquid-consult-title">Есть вопросы? Хотите получить консультацию?</div>
      <p className="chat-widget__liquid-consult-sub">Позвоните или напишите нам!</p>
      <div className="chat-widget__liquid-consult-pills">
        <a className="chat-widget__liquid-consult-pill" href="tel:+78632037780">
          <span className="chat-widget__liquid-consult-pill-icon chat-widget__liquid-consult-pill-icon--phone" aria-hidden="true">
            📞
          </span>
          <span>+7 (863) 203-77-80</span>
        </a>
        <a className="chat-widget__liquid-consult-pill" href="mailto:info@turbo-don.ru">
          <span className="chat-widget__liquid-consult-pill-icon chat-widget__liquid-consult-pill-icon--mail" aria-hidden="true">
            ✉️
          </span>
          <span>info@turbo-don.ru</span>
        </a>
      </div>
    </div>
  );
}
