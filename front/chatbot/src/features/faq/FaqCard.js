function faqActionTypeLabel(type) {
  if (type === 'phone') return 'TEL';
  if (type === 'email') return 'MAIL';
  if (type === 'file') return 'PDF';
  return 'LINK';
}

export function FaqCard({ card }) {
  if (!card) return null;
  const actions = Array.isArray(card.actions) ? card.actions.filter(Boolean) : [];
  return (
    <div className="chat-widget__faq-card" role="region" aria-label={card.title || 'Справочная информация'}>
      <div className="chat-widget__faq-card-head">
        <div className="chat-widget__faq-card-kicker">Справочная информация</div>
        <div className="chat-widget__faq-card-title">{card.title || 'Ответ'}</div>
      </div>
      {card.description ? <div className="chat-widget__faq-card-desc">{card.description}</div> : null}
      {actions.length > 0 ? (
        <div className="chat-widget__faq-card-actions">
          {actions.map((action, index) => {
            const href = action.href || '';
            const isDisabled = !href && action.type !== 'text';
            const content = (
              <>
                <span className={`chat-widget__faq-action-badge chat-widget__faq-action-badge--${action.type || 'url'}`}>
                  {faqActionTypeLabel(action.type)}
                </span>
                <span className="chat-widget__faq-action-text">
                  <span className="chat-widget__faq-action-label">{action.label || action.value || 'Открыть'}</span>
                  {action.value && action.value !== action.label ? (
                    <span className="chat-widget__faq-action-value">{action.value}</span>
                  ) : null}
                </span>
              </>
            );
            if (isDisabled) {
              return (
                <div className="chat-widget__faq-action chat-widget__faq-action--disabled" key={`${action.type || 'text'}-${index}`}>
                  {content}
                </div>
              );
            }
            return (
              <a
                className="chat-widget__faq-action"
                key={`${action.type || 'url'}-${index}`}
                href={href}
                target={action.type === 'phone' || action.type === 'email' ? undefined : '_blank'}
                rel={action.type === 'phone' || action.type === 'email' ? undefined : 'noopener noreferrer'}
                download={action.type === 'file' ? true : undefined}
              >
                {content}
              </a>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
