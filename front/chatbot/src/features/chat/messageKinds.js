function isLiquidTzBotMessage(msg) {
  if (!msg || msg.from !== 'bot') return false;
  if (msg.kind === 'liquid_tz_prompt') return true;
  const t = msg.text || '';
  return t.includes('техническое задание') && t.includes('10 МБ') && t.includes('Далее');
}

export const BOT_WIDGET_MESSAGE_KINDS = new Set([
  'equipment',
  'equipment_no_match',
  'order_specs_confirm',
  'order_specs_text_clarify',
  'gas_spu_review',
  'gas_spu_card',
  'accessories',
  'tkpPdf',
  'faq_card',
  'competitor_mask_card',
  'competitor_comparison_card',
  'liquid_verification_contact',
  'liquid_tz_prompt',
  'service_center_picker',
]);

/** Только текст/вложение без карточек и интерактивных блоков. */
export function isTextOnlyBotMessage(msg) {
  if (!msg || msg.from !== 'bot') return false;
  if (Array.isArray(msg.ragSources) && msg.ragSources.length > 0) return false;
  if (msg.kind && BOT_WIDGET_MESSAGE_KINDS.has(msg.kind)) return false;
  if (isLiquidTzBotMessage(msg)) return false;
  return true;
}

export { isLiquidTzBotMessage };
