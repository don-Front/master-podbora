import {
  useEffect,
  useLayoutEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import {
  createChat,
  createMessage,
  finalizeChat,
  fetchQmaxHint,
  getHints,
  fetchSearchEquipment,
  postEstimatePrice,
  postTkpAccessories,
  postTkpPdf,
  transitionHints,
} from '../../api';
import {
  API_BASE_URL,
  getSubmitHouseholdGasRequestUrl,
  getSubmitSpuApplicationUrl,
} from '../../config';
import { FALLBACK_HINTS_START } from '../../data/fallbackHintsStart';
import {
  buildCompetitorMaskCardMessage,
  buildCompetitorComparisonCardMessage,
  enrichBotMessage,
  shouldAppendBotMessageFromApi,
  shouldShowOrderSpecsBotMessage,
} from '../orderSpecs/OrderSpecsConfirmTable';
import { normalizeSpecs } from '../../utils/searchEquipment';
import {
  extractQmaxHintParams,
  isQmaxFlowWarning,
} from '../../utils/qmaxHint';
import {
  applyChatWindowHeight,
  clampChatHeight,
  getDefaultChatWindowHeight,
  getInitialChatWindowHeight,
  isWidgetEmbedded,
  useChatWidgetResize,
} from './ChatWidgetResize';
import { buildTkpPdfCard } from '../priceTkp/tkpPdf';
import {
  CHAT_GREETING_TEASER_TEXT,
  dismissGreetingTeaser,
  shouldScheduleGreetingTeaser,
} from './greetingTeaser';
import {
  isAllowedLiquidTzFile,
  isAllowedOrderSpecsFile,
  LIQUID_TZ_ACCEPT,
  LIQUID_TZ_MAX_BYTES,
  ORDER_SPECS_ACCEPT,
  ORDER_SPECS_MAX_BYTES,
} from '../orderSpecs/files';
import {
  buildEstimatePriceBody,
  equipmentIdFromItem,
  jsonNumber,
  numberFromSpecValue,
  orderSpecsRowsToDraft,
  resolveEquipmentForPrice,
  resolveOrderSpecsForPrice,
} from '../orderSpecs/priceBody';

/** Консоль браузера: фактический POST на turbo-podbor.ru выполняет Django; здесь URL/тело совпадают с серверным запросом. */
/** Текст подсказки и кнопки на карточке СПУ — синхронно с backend (gas_spu_wizard.GAS_SPU_LEAVE_REQUEST). */
export const GAS_SPU_LEAVE_REQUEST = 'Оставить заявку →';

/** Авто-рост поля ввода: одна строка по умолчанию, до ~5 строк, дальше прокрутка. */
const INPUT_MIN_HEIGHT_PX = 34;
const INPUT_MAX_HEIGHT_PX = 120;

/** Консоль: POST заявки СПУ на 1С выполняется в Django — URL и тело соответствуют серверу. */
function logSubmitSpuApplicationResponse(apiResponse) {
  if (!apiResponse?.data?.submit_spu_application) return;
  const lead = apiResponse.data.gas_spu_application_lead;
  const sel = apiResponse.data.gas_spu_selection;
  const request = apiResponse.data.submit_spu_application?._request;
  const email = (lead?.email || '').trim();
  const phone = (lead?.phone || '').trim();
  const requestBody = request?.body || {
    fullname: lead?.full_name || '',
    contact: email || phone,
    comment: lead?.tz_comments || '',
    source: 'my-bot',
    selection: sel?._last_payload || sel || {},
  };
  const method = request?.method || 'POST';
  const url = request?.url || getSubmitSpuApplicationUrl();
  const response = apiResponse.data.submit_spu_application;
  // eslint-disable-next-line no-console
  console.log('[submit-spu-application → podbor] method:', method);
  // eslint-disable-next-line no-console
  console.log('[submit-spu-application → podbor] url:', url);
  // eslint-disable-next-line no-console
  console.log('[submit-spu-application → podbor] body:', JSON.stringify(requestBody, null, 2));
  // eslint-disable-next-line no-console
  console.log('[submit-spu-application → podbor] response:', JSON.stringify(response, null, 2));
}

function logSubmitHouseholdGasResponse(apiResponse) {
  if (!apiResponse?.data?.submit_household_gas) return;
  const lead = apiResponse.data.household_gas_lead;
  const email = (lead?.email || '').trim();
  const phone = (lead?.phone || '').trim();
  const requestBody = lead
    ? {
        fullname: lead.full_name || '',
        contact: email || phone,
        comment: lead.comment || '',
        organization: lead.organization || '',
        phone,
        email,
        source: 'external-bot',
        selected_items: Array.isArray(lead.selected_items) ? lead.selected_items : [],
      }
    : null;
  // eslint-disable-next-line no-console
  console.log('[submit-household-gas → podbor]', {
    method: 'POST',
    url: getSubmitHouseholdGasRequestUrl(),
    body: requestBody,
    response: apiResponse.data.submit_household_gas,
  });
}

function isOrderFinalWithSpecs(data) {
  return data?.hint_state?.current_state === 'order_final' && data?.order_specs_json != null;
}

/** Сообщение в чат, когда search-equipment не нашёл модели. */
function buildEquipmentNoMatchMessage(data, emptyRegistryMessage) {
  if (emptyRegistryMessage) {
    return {
      id: Date.now(),
      from: 'bot',
      text: emptyRegistryMessage,
      time: new Date(),
    };
  }
  const analysis = data?.no_match_analysis;
  if (analysis && typeof analysis === 'object') {
    return {
      id: `eq-no-match-${Date.now()}`,
      from: 'bot',
      kind: 'equipment_no_match',
      noMatchAnalysis: analysis,
      time: new Date(),
    };
  }
  return {
    id: Date.now(),
    from: 'bot',
    text: data?.message || 'Данные приняты, список оборудования пуст.',
    time: new Date(),
  };
}

const COMPETITOR_ANALOG_INTRO_DEFAULT = 'Рекомендуемые аналоги НПО «Турбулентность-Дон»';

async function appendEquipmentSliderFromSpecs({
  specs,
  setMessages,
  updateTypingStage,
  lastOrderSpecsRef,
  sliderEquipmentRef,
  setAwaitingEquipmentSelection,
  intro = '',
  isCompetitorAnalog = false,
  registryOnlyForSearch = false,
  messageIdPrefix = 'eq',
}) {
  if (!specs || typeof specs !== 'object') return;

  const introText = (intro || '').trim();
  if (introText) {
    setMessages((prev) => [
      ...prev,
      {
        id: `${messageIdPrefix}-intro-${Date.now()}`,
        from: 'bot',
        text: introText,
        time: new Date(),
      },
    ]);
  }

  try {
    updateTypingStage(
      isCompetitorAnalog
        ? 'Подбор аналогов Turbo-Don (GET search-equipment)…'
        : 'Подбор оборудования (GET search-equipment)…',
    );
    const res = await fetchSearchEquipment(specs);
    const payload = res.data;
    const foundEquipment = Array.isArray(payload?.equipment) ? payload.equipment : [];
    const equipment = applyGazpromRegistryFilter(foundEquipment, registryOnlyForSearch);
    if (payload?.status === 'success' && equipment.length > 0) {
      lastOrderSpecsRef.current = specs;
      const firstItem = equipment[0];
      if (firstItem) sliderEquipmentRef.current = firstItem;
      setMessages((prev) => [
        ...prev,
        {
          id: `${messageIdPrefix}-${Date.now()}`,
          from: 'bot',
          kind: 'equipment',
          equipment,
          orderSpecs: specs,
          currentEquipment: firstItem || null,
          ...(isCompetitorAnalog ? { isCompetitorAnalog: true } : {}),
          time: new Date(),
        },
      ]);
      setAwaitingEquipmentSelection(true);
      return;
    }
    const emptyRegistryMessage =
      registryOnlyForSearch && foundEquipment.length > 0
        ? 'Среди найденного оборудования нет приборов, внесённых в реестр МТР ПАО "Газпром".'
        : null;
    setMessages((prev) => [...prev, buildEquipmentNoMatchMessage(payload, emptyRegistryMessage)]);
  } catch (err) {
    console.error('[search-equipment] ошибка:', err);
    const msg =
      err?.response?.data?.message ||
      (typeof err?.response?.data === 'string' ? err.response.data : null) ||
      err?.message ||
      'Ошибка сети';
    const errorPrefix = isCompetitorAnalog
      ? 'Не удалось подобрать аналоги Turbo-Don'
      : 'Не удалось получить подбор оборудования';
    setMessages((prev) => [
      ...prev,
      {
        id: Date.now(),
        from: 'bot',
        text: `${errorPrefix}: ${msg}`,
        time: new Date(),
      },
    ]);
  }
}

async function appendEquipmentSliderFromOrderFinalResponse(response, deps) {
  if (!isOrderFinalWithSpecs(response.data)) return;

  const competitorMsg = buildCompetitorMaskCardMessage(response);
  const comparisonMsg = buildCompetitorComparisonCardMessage(response);
  if ((competitorMsg || comparisonMsg) && typeof deps.setMessages === 'function') {
    deps.setMessages((prev) => {
      const next = [...prev];
      if (competitorMsg) next.push(competitorMsg);
      if (comparisonMsg) next.push(comparisonMsg);
      return next;
    });
  }

  const specs = response.data.order_specs_json;
  const introRaw = (response.data.competitor_analog_intro || '').trim();
  const intro =
    comparisonMsg ? '' : introRaw || (response.data.competitor_analog_specs ? COMPETITOR_ANALOG_INTRO_DEFAULT : '');
  const isCompetitorAnalog = Boolean(comparisonMsg || intro);
  await appendEquipmentSliderFromSpecs({
    specs,
    intro,
    isCompetitorAnalog,
    messageIdPrefix: isCompetitorAnalog ? 'competitor-analog-eq' : deps.messageIdPrefix || 'eq',
    ...deps,
  });
}

/** Синхронизация hintState с ответом API (current_state → currentState). */
function applyHintStateFromResponse(data, setHintState, setHintLocked) {
  const hs = data?.hint_state;
  if (!hs) return;
  setHintState({
    currentState: hs.current_state,
    hints: hs.hints || [],
    showBack: hs.show_back,
    isFinal: hs.is_final,
    expectsInput: hs.expects_input,
    hintsOnly: hs.hints_only ?? false,
  });
  if (hs.current_state === 'start' || hs.is_final) {
    setHintLocked(false);
  } else if (hs.hint_locked !== undefined) {
    setHintLocked(hs.hint_locked);
  }
}

/** Шаги сценария «Расходомеры» (кнопка «Назад» — на предыдущий шаг, не на главную). */
const FLOWMETER_HINT_STATES = new Set([
  'order_pdf_request',
  'order_specs_clarify',
  'order_specs_text_clarify',
  'order_specs_confirm',
  'order_final',
  'equipment_price_phone',
  'equipment_price_email',
  'equipment_price_verify_code',
]);

const FLOWMETER_RESUME_MESSAGE_KINDS = new Set([
  'order_specs_text_clarify',
  'order_specs_confirm',
  'equipment',
]);

export const PDF_MODE_ORDER_SPECS = 'order_specs';
const PDF_MODE_LIQUID_TZ = 'liquid_tz';
const ORDER_SPECS_CONFIRM_TEXT = 'Подтвердить и подобрать оборудование';
export const GAZPROM_REGISTRY_HINT_TEXT = 'внесен в реестр  МТР ПАО "Газпром"';
const GAZPROM_REGISTRY_EQUIPMENT_IDS = new Set([
  'ufg2',
  'tfgs1',
  'tfgh1',
  'ufgfc1',
  'ufgh1',
  'ufl1',
]);

function isGazpromRegistryEquipment(item) {
  const id = equipmentIdFromItem(item).toLowerCase();
  return GAZPROM_REGISTRY_EQUIPMENT_IDS.has(id);
}

function applyGazpromRegistryFilter(equipment, enabled) {
  if (!enabled || !Array.isArray(equipment)) return equipment;
  return equipment.filter(isGazpromRegistryEquipment);
}

function findLatestFlowmeterBotMessage(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.from !== 'bot') continue;
    if (FLOWMETER_RESUME_MESSAGE_KINDS.has(msg.kind) || (msg.text || '').trim()) {
      return msg;
    }
  }
  return null;
}

function cloneFlowmeterResumeMessage(message) {
  if (!message) return null;
  const { id, time, ...rest } = message;
  return {
    ...rest,
    id: `flowmeter-resume-${Date.now()}`,
    time: new Date(),
  };
}

/** Временная отладка: кнопка пропуска верификации на шаге телефона (сервер принимает только при DEBUG). */
export const SHOW_EQUIPMENT_PRICE_DEBUG =
  process.env.NODE_ENV === 'development' ||
  String(process.env.REACT_APP_SHOW_EQUIPMENT_PRICE_DEBUG || '').toLowerCase() === 'true';

function formatChatSendError(error) {
  if (!error) return 'Извините, произошла ошибка. Попробуйте позже.';
  if (error.code === 'ECONNABORTED') {
    return 'Превышено время ожидания ответа сервера. Если вы отправляли опросный лист — попробуйте ещё раз.';
  }
  const status = error.response?.status;
  if (status === 413) {
    return 'Файл слишком большой для отправки. Максимальный размер — 15 МБ.';
  }
  const data = error.response?.data;
  if (typeof data === 'string' && data.trim()) return data.trim();
  if (data?.detail) {
    return typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
  }
  if (data?.message) return String(data.message);
  if (error.message) return `Ошибка отправки: ${error.message}`;
  return 'Извините, произошла ошибка. Попробуйте позже.';
}

/** Приборы, для которых estimate-price пока недоступен. */
const EQUIPMENT_IDS_WITHOUT_PRICE = new Set(['gfg2']);

function isEquipmentPriceUnavailable(equipment) {
  const id = equipmentIdFromItem(equipment).toLowerCase();
  return EQUIPMENT_IDS_WITHOUT_PRICE.has(id);
}

function buildPriceUnavailableMessage(equipment) {
  const name = (equipment?.model || equipment?.name || 'выбранное оборудование').trim();
  return (
    `К сожалению, ориентировочный прайс на оборудование «${name}» пока недоступен. ` +
    'Для расчёта стоимости обратитесь к менеджеру.'
  );
}

/** FastAPI /api/tkp-accessories падает с 500 на части id каталога (ufg2, tfgs1, tfgh1). */
const TKP_ACCESSORIES_EQUIPMENT_ID_ALIASES = {
  ufg2: 'ufgfv',
  'ufg-f-v': 'ufgfv',
  tfgs1: 'tfg1',
  tfgh1: 'tfg1',
  tfgs: 'tfg1',
  tfgh: 'tfg1',
  'tfg-s': 'tfg1',
  'tfg-h': 'tfg1',
};

function resolveTkpAccessoriesEquipmentId(rawId, estimateDetail) {
  const id = String(rawId || '').trim().toLowerCase();
  if (!id) return '';
  const calc = String(estimateDetail?.calc || '').trim().toLowerCase();
  if (calc) {
    const fromCalc = TKP_ACCESSORIES_EQUIPMENT_ID_ALIASES[calc] || calc;
    if (fromCalc !== id) return fromCalc;
  }
  return TKP_ACCESSORIES_EQUIPMENT_ID_ALIASES[id] || id;
}

function buildTkpAccessoriesBody(estimateBody, options = {}) {
  if (!estimateBody?.equipment?.id) return null;
  const tkpEquipmentId = resolveTkpAccessoriesEquipmentId(
    estimateBody.equipment.id,
    options.estimateDetail,
  );
  if (!tkpEquipmentId) return null;
  return {
    equipment: {
      id: tkpEquipmentId,
      name: estimateBody.equipment.name || '',
    },
    dn: estimateBody.dn,
    pressure_max_mpa: estimateBody.pressure_max_mpa,
    accuracy_percent: estimateBody.accuracy_percent,
  };
}

function buildTkpSpecsBody(specs) {
  const s = normalizeSpecs(specs || {});
  const dn = numberFromSpecValue(s.dn ?? s.diameter);
  const temperatureMax = numberFromSpecValue(
    s.tempMediumMax ?? s.temperature_max ?? s.temperatureMax,
  );
  const pressureMax = numberFromSpecValue(
    s.pressureMax ?? s.pressure_max ?? s.pressure_max_mpa,
  );
  const accuracy = numberFromSpecValue(s.accuracy);
  const body = {};

  if (dn != null) body.dn = Math.trunc(dn);
  if (temperatureMax != null) body.temperature_max = jsonNumber(temperatureMax);
  if (pressureMax != null) body.pressure_max_mpa = jsonNumber(pressureMax);
  if (accuracy != null) body.accuracy = jsonNumber(accuracy);

  return body;
}

/** Тайминги PDF → OCR → LLM в консоль браузера (сервер + оценка загрузки файла). */
function logOrderSpecsPipelineTiming(serverTiming, clientStartedAt) {
  if (!serverTiming || typeof serverTiming !== 'object') return;
  const ocrMs = Number(serverTiming.ocr_ms) || 0;
  const llmMs = Number(serverTiming.llm_ms) || 0;
  const pipelineMs = Number(serverTiming.pipeline_ms) || 0;
  const ocrChars = serverTiming.ocr_chars ?? 0;
  const clientTotalMs =
    clientStartedAt != null ? Math.round(performance.now() - clientStartedAt) : null;
  const uploadMs =
    clientTotalMs != null && pipelineMs > 0
      ? Math.max(0, Math.round(clientTotalMs - pipelineMs))
      : null;

  // eslint-disable-next-line no-console
  console.log('[PDF → OCR → LLM] тайминги обработки заказа:');
  // eslint-disable-next-line no-console
  console.log(
    `  OCR: ${ocrMs} ms (${(ocrMs / 1000).toFixed(1)} с) — от начала обработки PDF на сервере до отправки текста в LLM`,
  );
  // eslint-disable-next-line no-console
  console.log(
    `  LLM: ${llmMs} ms (${(llmMs / 1000).toFixed(1)} с) — от запроса в DeepSeek до получения ответа`,
  );
  // eslint-disable-next-line no-console
  console.log(
    `  Сервер (OCR + LLM + разбор JSON): ${pipelineMs} ms (${(pipelineMs / 1000).toFixed(1)} с), символов OCR: ${ocrChars}`,
  );
  if (clientTotalMs != null) {
    // eslint-disable-next-line no-console
    console.log(
      `  Клиент (отправка PDF → ответ API): ${clientTotalMs} ms (${(clientTotalMs / 1000).toFixed(1)} с)`,
    );
    if (uploadMs != null && uploadMs > 0) {
      // eslint-disable-next-line no-console
      console.log(
        `  Загрузка файла и сеть (оценка): ${uploadMs} ms (${(uploadMs / 1000).toFixed(1)} с)`,
      );
    }
  }
}

function parsePriceRub(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (value == null) return null;
  const digits = String(value).replace(/[^\d]/g, '');
  return digits ? Number(digits) : null;
}

function buildTkpPdfBody(quote, accessories, contact, specs) {
  if (!quote?.equipmentId || !quote?.equipmentName) return null;
  const price = quote.priceRub ?? parsePriceRub(quote.priceDisplay);
  if (price == null || !Number.isFinite(price)) return null;
  return {
    equipment_name: quote.equipmentName,
    equipment_id: quote.equipmentId,
    price,
    phone: contact?.phone || '',
    email: contact?.email || '',
    ...buildTkpSpecsBody(specs),
    accessories: (accessories || []).map((item) => ({
      name: item.name,
      desc: item.desc,
      price: item.price,
    })),
  };
}

export function useChatWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [showGreetingTeaser, setShowGreetingTeaser] = useState(() => shouldScheduleGreetingTeaser());
  const [chatWindowHeight, setChatWindowHeight] = useState(getInitialChatWindowHeight);
  const [viewportVersion, setViewportVersion] = useState(0);
  const [inputValue, setInputValue] = useState('');
  const [messages, setMessages] = useState(() => [
    {
      id: 1,
      from: 'bot',
      text: FALLBACK_HINTS_START.bot_message,
      time: new Date(),
    },
  ]);
  const [isTyping, setIsTyping] = useState(false);
  const [typingStage, setTypingStage] = useState('');
  const [typingDetailsOpen, setTypingDetailsOpen] = useState(false);
  const [chatId, setChatId] = useState(null);
  const hasMessages = useRef(false);
  const fileInputRef = useRef(null);
  const inputRef = useRef(null);
  const orderFileDragDepthRef = useRef(0);
  const messagesScrollDebounceRef = useRef(null);
  const isTypingRef = useRef(false);
  const lastMessagesScrollHeightRef = useRef(0);
  const chatWidgetRef = useRef(null);
  const chatPanelRef = useRef(null);
  const chatWindowRef = useRef(null);
  const chatHeaderRef = useRef(null);
  const chatMessagesRef = useRef(null);
  const chatFooterRef = useRef(null);
  const chatWindowHeightRef = useRef(chatWindowHeight);
  const greetingTeaserTimerRef = useRef(null);
  const greetingTeaserShownRef = useRef(false);
  const {
    applyDefaultChatSize,
    chatWindowWidth,
    handleViewportMessage,
    notifyEmbedResize,
    renderResizeHandles,
    shouldSkipAutoHeightSync,
  } = useChatWidgetResize({
    isOpen,
    chatWindowHeight,
    setChatWindowHeight,
    chatWindowHeightRef,
    viewportVersion,
    setViewportVersion,
    chatWidgetRef,
    chatPanelRef,
    chatWindowRef,
  });
  /** Защита от двойного нажатия «Получить цену» / debug на шаге телефона (дубли одного и того же ответа бота). */
  const equipmentPriceActionLockRef = useRef(false);

  const [selectedImage, setSelectedImage] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [selectedPdf, setSelectedPdf] = useState(null);
  const [selectedPdfMode, setSelectedPdfMode] = useState(null);
  const [isOrderFileDragActive, setIsOrderFileDragActive] = useState(false);

  const [hintState, setHintState] = useState(() => ({
    currentState: FALLBACK_HINTS_START.current_state,
    hints: FALLBACK_HINTS_START.hints || [],
    showBack: FALLBACK_HINTS_START.show_back,
    isFinal: FALLBACK_HINTS_START.is_final,
    expectsInput: FALLBACK_HINTS_START.expects_input,
    hintsOnly: FALLBACK_HINTS_START.hints_only ?? false,
  }));
  const [hintLocked, setHintLocked] = useState(false);
  const [isEquipmentPriceActionBusy, setIsEquipmentPriceActionBusy] = useState(false);

  const isOrderPdfStep = hintState.currentState === 'order_pdf_request';
  const isFlowmeterScenario = FLOWMETER_HINT_STATES.has(hintState.currentState);
  const isPriceVerificationStep = [
    'equipment_price_phone',
    'equipment_price_email',
    'equipment_price_verify_code',
  ].includes(hintState.currentState);
  const isLiquidTzStep = hintState.currentState === 'verification_installations_liquid_tz';
  const isLiquidTzCommentsStep =
    hintState.currentState === 'verification_installations_liquid_tz_comments';
  const isGasSpuApplicationTzStep =
    hintState.currentState === 'verification_installations_gas_application_tz';
  const isGasSpuApplicationTzCommentsStep =
    hintState.currentState === 'verification_installations_gas_application_tz_comments';
  const isGasSpuApplicationStep =
    hintState.currentState === 'verification_installations_gas_application' ||
    hintState.currentState === 'verification_installations_gas_application_contact' ||
    isGasSpuApplicationTzStep ||
    isGasSpuApplicationTzCommentsStep;
  const isLiquidTzLikeStep = isLiquidTzStep || isGasSpuApplicationTzStep;
  const fileInputAccept = isOrderPdfStep
    ? ORDER_SPECS_ACCEPT
    : isLiquidTzLikeStep
      ? LIQUID_TZ_ACCEPT
      : 'image/*';
  const attachButtonTitle = isOrderPdfStep
    ? 'Прикрепить PDF или DOCX'
    : isLiquidTzLikeStep
      ? 'Прикрепить ТЗ (PDF, DOC, DOCX, TXT, ZIP, RAR до 10 МБ)'
      : 'Прикрепить фото';

  /** Пока показан слайдер оборудования — ждём выбор, подсказки (как в order_final) не показываем. */
  const [awaitingEquipmentSelection, setAwaitingEquipmentSelection] = useState(false);
  /** Текущая карточка на слайдере (для «Получить цену»). */
  const sliderEquipmentRef = useRef(null);
  /** Спецификация из PDF (для расчёта цены на turbo-podbor.ru), заполняется при ответе 1С. */
  const lastOrderSpecsRef = useRef(null);
  const [showExactCostHint, setShowExactCostHint] = useState(false);
  const [showTkpPdfHint, setShowTkpPdfHint] = useState(false);
  const [flowmeterResume, setFlowmeterResume] = useState(null);
  const [isSelectingAccessories, setIsSelectingAccessories] = useState(false);
  const [gazpromRegistryOnly, setGazpromRegistryOnly] = useState(false);
  const [orderSpecsFlowMaxAt25Enabled, setOrderSpecsFlowMaxAt25Enabled] = useState(false);
  const [isDeveloperContactOpen, setIsDeveloperContactOpen] = useState(false);
  const orderSpecsFlowMaxAt25Ref = useRef(false);
  const orderSpecsConfirmSessionRef = useRef(false);
  const orderSpecsEditFocusPendingRef = useRef(false);
  const prevHintStateRef = useRef(hintState.currentState);
  /** На слайдере/аксессуарах не показываем меню order_final («Расходомеры», «Продажа»…). */
  const footerScenarioHints =
    awaitingEquipmentSelection || isSelectingAccessories || showExactCostHint || showTkpPdfHint
      ? []
      : hintState.hints || [];
  const latestOrderSpecsConfirmMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.kind === 'order_specs_confirm' && m.orderSpecsRows?.length) return m;
    }
    return null;
  }, [messages]);
  const latestOrderSpecsConfirmId = latestOrderSpecsConfirmMessage?.id ?? null;
  const latestOrderSpecsRows = latestOrderSpecsConfirmMessage?.orderSpecsRows ?? null;

  const [qmaxHintLoading, setQmaxHintLoading] = useState(false);
  const [qmaxHintData, setQmaxHintData] = useState(null);

  const qmaxHintParams = useMemo(() => {
    if (hintState.currentState !== 'order_specs_confirm') return null;
    return extractQmaxHintParams(latestOrderSpecsRows, lastOrderSpecsRef.current);
  }, [hintState.currentState, latestOrderSpecsRows]);

  useEffect(() => {
    if (!qmaxHintParams?.diameter || !qmaxHintParams?.medium) {
      setQmaxHintData(null);
      setQmaxHintLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    setQmaxHintLoading(true);

    fetchQmaxHint(qmaxHintParams.diameter, qmaxHintParams.medium, { signal: controller.signal })
      .then((res) => {
        if (res.data?.status === 'success') {
          setQmaxHintData(res.data);
        } else {
          setQmaxHintData(null);
        }
      })
      .catch((err) => {
        if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
        setQmaxHintData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setQmaxHintLoading(false);
        }
      });

    return () => controller.abort();
  }, [qmaxHintParams?.diameter, qmaxHintParams?.medium]);

  const qmaxHintView = useMemo(() => {
    if (hintState.currentState !== 'order_specs_confirm') return null;
    if (!qmaxHintLoading && !qmaxHintData) return null;
    const isWarning = isQmaxFlowWarning(qmaxHintData?.qmax_m3h, qmaxHintParams?.userFlowMax);
    return {
      loading: qmaxHintLoading,
      data: qmaxHintData,
      isWarning,
    };
  }, [
    hintState.currentState,
    qmaxHintLoading,
    qmaxHintData,
    qmaxHintParams?.userFlowMax,
  ]);
  const exactCostBodyRef = useRef(null);
  const estimateQuoteRef = useRef(null);
  const pendingEstimateBodyRef = useRef(null);
  const verifiedContactRef = useRef({ phone: '', email: '' });
  /** Сценарий «Поверочные установки» → «Жидкость»: ФИО и контакт (почта или телефон) для последующих шагов. */
  const liquidInstallationLeadRef = useRef({
    fullName: '',
    email: '',
    phone: '',
    tzAttachmentUrl: '',
    tzFileName: '',
    tzComments: '',
  });
  /** Сценарий «СПУ газ — оставить заявку» (анкета как у «жидкости»). */
  const gasSpuApplicationLeadRef = useRef({
    fullName: '',
    email: '',
    phone: '',
    tzAttachmentUrl: '',
    tzFileName: '',
    tzComments: '',
  });
  /** Сценарий «Бытовые счётчики газа»: выбранные позиции и контактные данные заявки. */
  const householdGasLeadRef = useRef({
    fullName: '',
    email: '',
    phone: '',
    organization: '',
    comment: '',
    selectedItems: [],
  });
  /**
   * Временное хранение файла ТЗ на шаге «жидкость»: выбранный File до отправки в чат;
   * после успешного POST — URL и имя вложения с сервера (для последующих запросов).
   */
  const liquidTzFileRef = useRef({
    file: null,
    fileName: '',
    uploadedUrl: '',
    uploadedName: '',
  });
  /** Пошаговый подбор СПУ (газ): сервер возвращает обновлённый JSON в gas_spu_selection. */
  const gasSpuRef = useRef({});
  const selectedAccessoriesRef = useRef([]);
  const [selectedAccessoryIds, setSelectedAccessoryIds] = useState([]);
  const showGazpromRegistryToggle =
    hintState.currentState === 'order_specs_confirm' &&
    footerScenarioHints.some((hint) => hint?.text === ORDER_SPECS_CONFIRM_TEXT);

  const beginTyping = useCallback((stage) => {
    const s = (stage && String(stage).trim()) || 'Обрабатываю запрос…';
    console.log('[Чатбот]', s);
    setTypingStage(s);
    setTypingDetailsOpen(false);
    isTypingRef.current = true;
    setIsTyping(true);
  }, []);

  const updateTypingStage = useCallback((stage) => {
    const s = (stage && String(stage).trim()) || 'Обрабатываю запрос…';
    console.log('[Чатбот]', s);
    setTypingStage(s);
  }, []);

  const endTyping = useCallback(() => {
    isTypingRef.current = false;
    setIsTyping(false);
    setTypingStage('');
    setTypingDetailsOpen(false);
  }, []);

  /** Прокрутка ленты сообщений без изменения высоты окна чата. */
  const scrollMessagesToBottom = useCallback((options = {}) => {
    const container = chatMessagesRef.current;
    if (!container) return;
    window.requestAnimationFrame(() => {
      const target = container.scrollHeight;
      if (!options.force && Math.abs(target - lastMessagesScrollHeightRef.current) < 6) {
        return;
      }
      lastMessagesScrollHeightRef.current = target;
      container.scrollTop = target;
    });
  }, []);

  const toggleTypingDetails = useCallback(() => {
    setTypingDetailsOpen((open) => !open);
  }, []);

  const chatIdRef = useRef(null);
  const chatCreatePromiseRef = useRef(null);

  useEffect(() => {
    chatIdRef.current = chatId;
  }, [chatId]);

  useEffect(() => {
    if (hintState.currentState !== 'order_specs_confirm') {
      setGazpromRegistryOnly(false);
    }
  }, [hintState.currentState]);

  /** Сброс виджета расхода при выходе из таблицы (кроме редактирования параметра). */
  useEffect(() => {
    const prev = prevHintStateRef.current;
    const curr = hintState.currentState;
    prevHintStateRef.current = curr;
    if (
      prev === 'order_specs_confirm' &&
      curr !== 'order_specs_confirm' &&
      curr !== 'order_specs_clarify'
    ) {
      orderSpecsConfirmSessionRef.current = false;
      orderSpecsFlowMaxAt25Ref.current = false;
      setOrderSpecsFlowMaxAt25Enabled(false);
    }
  }, [hintState.currentState]);

  const handleOrderSpecsFlowMaxAt25Toggle = useCallback(() => {
    setOrderSpecsFlowMaxAt25Enabled((prev) => {
      const next = !prev;
      orderSpecsFlowMaxAt25Ref.current = next;
      return next;
    });
  }, []);

  /** Чат в БД создаётся при первом сообщении/подсказке (не при F5), чтобы не дублировать POST и не ловить 500 до действия пользователя. */
  const ensureChatId = useCallback(async () => {
    if (chatIdRef.current != null) return chatIdRef.current;
    if (!chatCreatePromiseRef.current) {
      chatCreatePromiseRef.current = createChat({ title: 'Новый чат' })
        .then((res) => {
          const id = res.data?.id;
          if (id == null || id === '') {
            throw new Error(
              'Сервер не вернул id чата. Проверьте, что Django доступен на порту 8002 (не на порту фронта).',
            );
          }
          chatIdRef.current = id;
          setChatId(id);
          return id;
        })
        .finally(() => {
          chatCreatePromiseRef.current = null;
        });
    }
    return chatCreatePromiseRef.current;
  }, []);

  /** Главное меню (как при открытии чата): GET /api/hints/?state=start */
  const applyMainMenuHints = useCallback(async () => {
    try {
      const hintsResponse = await getHints('start');
      const hintsData = hintsResponse.data;
      setHintState({
        currentState: hintsData.current_state,
        hints: hintsData.hints || [],
        showBack: hintsData.show_back,
        isFinal: hintsData.is_final,
        expectsInput: hintsData.expects_input,
        hintsOnly: hintsData.hints_only ?? false,
      });
    } catch (error) {
      console.error('getHints(start) после заявки:', error);
      const h = FALLBACK_HINTS_START;
      setHintState({
        currentState: h.current_state,
        hints: h.hints || [],
        showBack: h.show_back,
        isFinal: h.is_final,
        expectsInput: h.expects_input,
        hintsOnly: h.hints_only ?? false,
      });
    }
    setHintLocked(false);
  }, []);

  /** После выдачи ТКП: сброс сценария подбора и главное меню подсказок. */
  const resetAfterTkpScenario = useCallback(() => {
    setShowTkpPdfHint(false);
    setIsSelectingAccessories(false);
    setShowExactCostHint(false);
    setAwaitingEquipmentSelection(false);
    setSelectedAccessoryIds([]);
    selectedAccessoriesRef.current = [];
    sliderEquipmentRef.current = null;
    estimateQuoteRef.current = null;
    exactCostBodyRef.current = null;
    pendingEstimateBodyRef.current = null;
  }, []);

  const resetRefsAfterSubmittedApplication = useCallback(() => {
    householdGasLeadRef.current = {
      fullName: '',
      email: '',
      phone: '',
      organization: '',
      comment: '',
      selectedItems: [],
    };
    liquidInstallationLeadRef.current = {
      fullName: '',
      email: '',
      phone: '',
      tzAttachmentUrl: '',
      tzFileName: '',
      tzComments: '',
    };
    gasSpuApplicationLeadRef.current = {
      fullName: '',
      email: '',
      phone: '',
      tzAttachmentUrl: '',
      tzFileName: '',
      tzComments: '',
    };
    liquidTzFileRef.current = {
      file: null,
      fileName: '',
      uploadedUrl: '',
      uploadedName: '',
    };
    gasSpuRef.current = {};
    setAwaitingEquipmentSelection(false);
    sliderEquipmentRef.current = null;
  }, []);

  /** Заявка с карточкой контактов (как на скрине): завершить сценарий на сервере и показать подсказки главной. */
  const finishScenarioWithContactCard = useCallback(
    async (activeChatId) => {
      resetRefsAfterSubmittedApplication();
      if (activeChatId != null) {
        finalizeChat(activeChatId).catch((err) => console.error('finalizeChat:', err));
      }
      await applyMainMenuHints();
    },
    [applyMainMenuHints, resetRefsAfterSubmittedApplication],
  );

  const initializeChat = useCallback(async () => {
    hasMessages.current = false;
    setChatId(null);
    chatIdRef.current = null;
    chatCreatePromiseRef.current = null;

    try {
      const hintsResponse = await getHints('start');
      const hintsData = hintsResponse.data;

      setHintState({
        currentState: hintsData.current_state,
        hints: hintsData.hints || [],
        showBack: hintsData.show_back,
        isFinal: hintsData.is_final,
        expectsInput: hintsData.expects_input,
        hintsOnly: hintsData.hints_only ?? false,
      });

      setMessages([
        {
          id: 1,
          from: 'bot',
          text:
            hintsData.bot_message ||
            'Здравствуйте! Я виртуальный помощник сервиса «Турбо-дон чат». Готов помочь с подбором оборудования по Вашим параметрам и ответить на вопросы по ассортименту и характеристикам изделий. Выберите раздел ниже или опишите задачу в сообщении.',
          time: new Date(),
        },
      ]);

      setHintLocked(false);
      setAwaitingEquipmentSelection(false);
      sliderEquipmentRef.current = null;
      lastOrderSpecsRef.current = null;
      setFlowmeterResume(null);
      exactCostBodyRef.current = null;
      estimateQuoteRef.current = null;
      pendingEstimateBodyRef.current = null;
      verifiedContactRef.current = { phone: '', email: '' };
      selectedAccessoriesRef.current = [];
      setShowExactCostHint(false);
      setShowTkpPdfHint(false);
      setIsSelectingAccessories(false);
      setSelectedAccessoryIds([]);
    } catch (error) {
      console.error('Error initializing chat (hints API):', error);
      const h = FALLBACK_HINTS_START;
      setHintState({
        currentState: h.current_state,
        hints: h.hints || [],
        showBack: h.show_back,
        isFinal: h.is_final,
        expectsInput: h.expects_input,
        hintsOnly: h.hints_only ?? false,
      });
      setMessages([
        {
          id: 1,
          from: 'bot',
          text: h.bot_message,
          time: new Date(),
        },
      ]);
      setHintLocked(false);
      setAwaitingEquipmentSelection(false);
      sliderEquipmentRef.current = null;
      lastOrderSpecsRef.current = null;
      setFlowmeterResume(null);
      exactCostBodyRef.current = null;
      estimateQuoteRef.current = null;
      pendingEstimateBodyRef.current = null;
      verifiedContactRef.current = { phone: '', email: '' };
      selectedAccessoriesRef.current = [];
      setShowExactCostHint(false);
      setShowTkpPdfHint(false);
      setIsSelectingAccessories(false);
      setSelectedAccessoryIds([]);
    }
  }, []);

  useEffect(() => {
    if (hintState.hintsOnly) {
      setInputValue('');
    }
  }, [hintState.hintsOnly, hintState.currentState]);

  const adjustInputHeight = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(
      Math.max(el.scrollHeight, INPUT_MIN_HEIGHT_PX),
      INPUT_MAX_HEIGHT_PX,
    );
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > INPUT_MAX_HEIGHT_PX ? 'auto' : 'hidden';
  }, []);

  useEffect(() => {
    adjustInputHeight();
  }, [inputValue, adjustInputHeight, hintState.hintsOnly, hintState.currentState]);

  useEffect(() => {
    if (isTyping || !orderSpecsEditFocusPendingRef.current) return;
    orderSpecsEditFocusPendingRef.current = false;
    const timer = window.setTimeout(() => {
      const el = inputRef.current;
      if (el && !el.disabled && !el.readOnly) {
        el.focus();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isTyping, hintState.currentState, hintState.hintsOnly]);

  useEffect(() => {
    if (!isOpen) {
      orderFileDragDepthRef.current = 0;
      setIsOrderFileDragActive(false);
    }
  }, [isOpen]);

  const handleInputChange = (e) => {
    setInputValue(e.target.value);
    requestAnimationFrame(adjustInputHeight);
  };

  useEffect(() => {
    initializeChat();
  }, [initializeChat]);

  useEffect(() => {
    if (!shouldScheduleGreetingTeaser()) {
      setShowGreetingTeaser(false);
      return undefined;
    }

    greetingTeaserShownRef.current = true;
    setShowGreetingTeaser(true);

    return () => {
      if (greetingTeaserTimerRef.current) {
        window.clearTimeout(greetingTeaserTimerRef.current);
        greetingTeaserTimerRef.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;
    if (greetingTeaserTimerRef.current) {
      window.clearTimeout(greetingTeaserTimerRef.current);
      greetingTeaserTimerRef.current = null;
    }
    dismissGreetingTeaser(setShowGreetingTeaser);
    applyDefaultChatSize();
    notifyEmbedResize();
    adjustInputHeight();
  }, [isOpen, applyDefaultChatSize, notifyEmbedResize, adjustInputHeight]);

  useLayoutEffect(() => {
    if (shouldSkipAutoHeightSync()) return;
    chatWindowHeightRef.current = chatWindowHeight;
    applyChatWindowHeight(chatPanelRef.current || chatWindowRef.current, chatWindowHeight);
  }, [chatWindowHeight, viewportVersion, shouldSkipAutoHeightSync]);

  /**
   * Высота окна — фиксированная (дефолт или ручной resize).
   * Не подстраиваем под scrollHeight ленты: иначе длинные сообщения (маски UFG-F и т.п.)
   * и ответ бота вызывают цикл resize iframe ↔ viewport ↔ высота.
   */
  const syncChatWindowHeight = useCallback(() => {
    if (!isOpen) return;
    if (shouldSkipAutoHeightSync()) return;

    const next = clampChatHeight(getDefaultChatWindowHeight());
    if (Math.abs(chatWindowHeightRef.current - next) <= 2) {
      return;
    }
    chatWindowHeightRef.current = next;
    setChatWindowHeight((prev) => (Math.abs(prev - next) <= 2 ? prev : next));
  }, [isOpen, shouldSkipAutoHeightSync]);

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    syncChatWindowHeight();
    return undefined;
  }, [isOpen, syncChatWindowHeight, viewportVersion]);

  useLayoutEffect(() => {
    if (!isWidgetEmbedded()) return undefined;

    document.documentElement.style.minHeight = '100vh';
    document.documentElement.style.height = '100vh';
    document.body.style.minHeight = '100vh';
    document.body.style.height = '100vh';
    const root = document.getElementById('root');
    if (root) {
      root.style.minHeight = '100vh';
      root.style.height = '100vh';
    }

    notifyEmbedResize();
    window.parent.postMessage(
      {
        type: 'TEASER',
        show: !isOpen && showGreetingTeaser,
        text: CHAT_GREETING_TEASER_TEXT,
      },
      '*',
    );

    return undefined;
  }, [isOpen, showGreetingTeaser, chatWindowHeight, notifyEmbedResize]);

  useLayoutEffect(() => {
    if (!isWidgetEmbedded()) return undefined;
    document.documentElement.classList.toggle('widget-embed--launcher-only', !isOpen);
    return () => {
      document.documentElement.classList.remove('widget-embed--launcher-only');
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isWidgetEmbedded()) return undefined;

    window.parent.postMessage({ type: 'REQUEST_VIEWPORT' }, '*');

    const onParentMessage = (event) => {
      const data = event.data || {};
      if (data.type === 'VIEWPORT') {
        if (handleViewportMessage(data)) {
          setChatWindowHeight((height) => clampChatHeight(height));
        }
      }
      if (data.type === 'OPEN_CHAT') {
        notifyEmbedResize();
        setIsOpen(true);
        dismissGreetingTeaser(setShowGreetingTeaser);
      }
      if (data.type === 'HIDE_TEASER') {
        dismissGreetingTeaser(setShowGreetingTeaser);
      }
    };

    window.addEventListener('message', onParentMessage);
    return () => window.removeEventListener('message', onParentMessage);
  }, []);

  useEffect(() => {
    const handleBeforeUnload = () => {
      if (chatId) {
        const base = API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL;
        const url = `${base}/chats/${chatId}/finalize/`;
        navigator.sendBeacon(url, JSON.stringify({}));
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && chatId && hasMessages.current) {
        finalizeChat(chatId).catch(console.error);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);

      if (chatId && hasMessages.current) {
        finalizeChat(chatId).catch(console.error);
      }
    };
  }, [chatId]);

  const toggleOpen = () => {
    setIsOpen((prev) => !prev);
  };

  const handleOpenDeveloperContact = useCallback(() => {
    setIsDeveloperContactOpen(true);
  }, []);

  const handleCloseDeveloperContact = useCallback(() => {
    setIsDeveloperContactOpen(false);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setIsDeveloperContactOpen(false);
    }
  }, [isOpen]);

  useEffect(() => {
    const onViewportResize = () => {
      setViewportVersion((v) => v + 1);
    };
    window.addEventListener('resize', onViewportResize);
    return () => window.removeEventListener('resize', onViewportResize);
  }, []);

  const handleOrderSpecsEdit = async (row, options = {}) => {
    if (!row?.key || isTyping) return;
    orderSpecsEditFocusPendingRef.current = true;
    const label = row.label || row.key;
    const hintStateForRequest = options.hintState || hintState.currentState;
    const userMessage = {
      id: Date.now(),
      from: 'user',
      text: `Изменить: ${label}`,
      time: new Date(),
    };
    setMessages((prev) => [...prev, userMessage]);
    hasMessages.current = true;
    beginTyping('Открываю редактирование параметра…');
    try {
      const id = await ensureChatId();
      const response = await createMessage(id, {
        content: userMessage.text,
        hint_state: hintStateForRequest,
        is_hint_selection: false,
        hint_locked: hintLocked,
        order_specs_edit_field: row.key,
      });
      applyHintStateFromResponse(response.data, setHintState, setHintLocked);
      const botMessages = response.data.messages?.filter((msg) => !msg.is_user) || [];
      if (shouldShowOrderSpecsBotMessage(response, botMessages)) {
        const firstBotMessage = botMessages[0] || {};
        const botMsg = {
          id: firstBotMessage?.id || Date.now() + 1,
          from: 'bot',
          text: firstBotMessage?.content || '',
          time: new Date(firstBotMessage?.created_at || Date.now()),
          ...(firstBotMessage.attachment_url ? { attachmentUrl: firstBotMessage.attachment_url } : {}),
          ...(firstBotMessage.attachment_name ? { pdfName: firstBotMessage.attachment_name } : {}),
        };
        setMessages((prev) => [...prev, enrichBotMessage(botMsg, response)]);
      } else if (shouldAppendBotMessageFromApi(response, botMessages)) {
        const firstBotMessage = botMessages[0] || {};
        const fallbackMsg = {
          id: firstBotMessage.id,
          from: 'bot',
          text: firstBotMessage.content || '',
          time: new Date(firstBotMessage.created_at),
          ...(firstBotMessage.attachment_url ? { attachmentUrl: firstBotMessage.attachment_url } : {}),
          ...(firstBotMessage.attachment_name ? { pdfName: firstBotMessage.attachment_name } : {}),
        };
        setMessages((prev) => [...prev, enrichBotMessage(fallbackMsg, response)]);
      }
    } catch (error) {
      console.error('order_specs edit:', error);
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          from: 'bot',
          text: 'Не удалось открыть редактирование. Попробуйте ещё раз.',
          time: new Date(),
        },
      ]);
    } finally {
      endTyping();
    }
  };

  const handleHintSelect = async (hint) => {
    const userMessage = {
      id: Date.now(),
      from: 'user',
      text: hint.text,
      time: new Date(),
      isHint: true,
    };
    setMessages((prev) => [...prev, userMessage]);
    setFlowmeterResume(null);

    hasMessages.current = true;
    beginTyping('Отправляю выбранную подсказку на сервер…');

    try {
      const id = await ensureChatId();
      const hintPayload = {
        content: hint.text,
        hint_state: hintState.currentState,
        is_hint_selection: true,
        hint_locked: hintLocked,
      };
      if (hintState.currentState === 'verification_installations_liquid_tz') {
        const r = liquidInstallationLeadRef.current;
        if (r.fullName) {
          hintPayload.liquid_installation_lead = {
            full_name: r.fullName,
            email: r.email || '',
            phone: r.phone || '',
            tz_attachment_url: r.tzAttachmentUrl || '',
            tz_file_name: r.tzFileName || '',
            tz_comments: r.tzComments || '',
          };
        }
      }
      if (hintState.currentState === 'verification_installations_gas_application_tz') {
        const r = gasSpuApplicationLeadRef.current;
        if (r.fullName) {
          hintPayload.gas_spu_application_lead = {
            full_name: r.fullName,
            email: r.email || '',
            phone: r.phone || '',
            tz_attachment_url: r.tzAttachmentUrl || '',
            tz_file_name: r.tzFileName || '',
            tz_comments: r.tzComments || '',
          };
        }
      }
      if (isGasSpuApplicationStep) {
        hintPayload.gas_spu_selection = { ...gasSpuRef.current };
      }
      if (hintState.currentState === 'verification_installations_gas') {
        hintPayload.gas_spu_selection = { ...gasSpuRef.current };
      }
      const response = await createMessage(id, hintPayload);
      updateTypingStage('Ответ сервера получен, обновляю чат…');
      setAwaitingEquipmentSelection(false);

      if (response.data.hint_state) {
        const newState = response.data.hint_state;
        if (newState.current_state === 'verification_installations_gas_application') {
          gasSpuApplicationLeadRef.current = {
            fullName: '',
            email: '',
            phone: '',
            tzAttachmentUrl: '',
            tzFileName: '',
            tzComments: '',
          };
          liquidTzFileRef.current = {
            file: null,
            fileName: '',
            uploadedUrl: '',
            uploadedName: '',
          };
        }
        if (newState.current_state === 'verification_installations_liquid') {
          liquidInstallationLeadRef.current = {
            fullName: '',
            email: '',
            phone: '',
            tzAttachmentUrl: '',
            tzFileName: '',
            tzComments: '',
          };
          liquidTzFileRef.current = {
            file: null,
            fileName: '',
            uploadedUrl: '',
            uploadedName: '',
          };
        }
        if (newState.current_state === 'equipment_household_gas_dev') {
          householdGasLeadRef.current = {
            fullName: '',
            email: '',
            phone: '',
            organization: '',
            comment: '',
            selectedItems: [],
          };
        }
        if (newState.current_state === 'verification_installations') {
          gasSpuRef.current = {};
        }
        setHintState({
          currentState: newState.current_state,
          hints: newState.hints || [],
          showBack: newState.show_back,
          isFinal: newState.is_final,
          expectsInput: newState.expects_input,
          hintsOnly: newState.hints_only ?? false,
        });

        if (newState.current_state === 'start' || newState.is_final) {
          setHintLocked(false);
        } else if (newState.hint_locked !== undefined) {
          setHintLocked(newState.hint_locked);
        } else {
          setHintLocked(true);
        }
      } else {
        setHintLocked(true);
      }

      if (response.data.liquid_installation_lead) {
        const lead = response.data.liquid_installation_lead;
        const prev = liquidInstallationLeadRef.current;
        liquidInstallationLeadRef.current = {
          fullName: lead.full_name || prev.fullName || '',
          email: lead.email || prev.email || '',
          phone: lead.phone || prev.phone || '',
          tzAttachmentUrl: lead.tz_attachment_url || prev.tzAttachmentUrl || '',
          tzFileName: lead.tz_file_name || prev.tzFileName || '',
          tzComments:
            lead.tz_comments !== undefined && lead.tz_comments !== null
              ? String(lead.tz_comments)
              : prev.tzComments || '',
        };
      }
      if (response.data.gas_spu_application_lead) {
        const lead = response.data.gas_spu_application_lead;
        const prev = gasSpuApplicationLeadRef.current;
        gasSpuApplicationLeadRef.current = {
          fullName: lead.full_name || prev.fullName || '',
          email: lead.email || prev.email || '',
          phone: lead.phone || prev.phone || '',
          tzAttachmentUrl: lead.tz_attachment_url || prev.tzAttachmentUrl || '',
          tzFileName: lead.tz_file_name || prev.tzFileName || '',
          tzComments:
            lead.tz_comments !== undefined && lead.tz_comments !== null
              ? String(lead.tz_comments)
              : prev.tzComments || '',
        };
      }
      if (response.data.household_gas_lead) {
        const lead = response.data.household_gas_lead;
        const prev = householdGasLeadRef.current;
        householdGasLeadRef.current = {
          fullName: lead.full_name || prev.fullName || '',
          email: lead.email || prev.email || '',
          phone: lead.phone || prev.phone || '',
          organization:
            lead.organization !== undefined && lead.organization !== null
              ? String(lead.organization)
              : prev.organization || '',
          comment:
            lead.comment !== undefined && lead.comment !== null
              ? String(lead.comment)
              : prev.comment || '',
          selectedItems: Array.isArray(lead.selected_items)
            ? lead.selected_items
            : prev.selectedItems || [],
        };
      }
      logSubmitHouseholdGasResponse(response);
      logSubmitSpuApplicationResponse(response);
      if (response.data.gas_spu_selection != null) {
        gasSpuRef.current = { ...response.data.gas_spu_selection };
      }
      if (response.data.gas_spu_preview) {
        const p = response.data.gas_spu_preview;
        try {
          if (typeof console.clear === 'function') {
            console.clear();
          }
        } catch (e) {
          /* ignore */
        }
        console.log('[СПУ газ] метод запроса:', p.method);
        console.log('[СПУ газ] URL:', p.url);
        console.log('[СПУ газ] тело запроса (JSON):\n', JSON.stringify(p.body ?? {}, null, 2));
        console.log(
          '[СПУ газ] Реальный POST на URL карточки выполняется на сервере Django после кнопки «Подобрать оборудование»; в Network браузера остаётся только запрос к /api/chats/.../messages/.'
        );
      }

      if (isOrderFinalWithSpecs(response.data)) {
        const registryOnlyForSearch =
          gazpromRegistryOnly && hint?.text === ORDER_SPECS_CONFIRM_TEXT;
        await appendEquipmentSliderFromOrderFinalResponse(response, {
          setMessages,
          updateTypingStage,
          lastOrderSpecsRef,
          sliderEquipmentRef,
          setAwaitingEquipmentSelection,
          registryOnlyForSearch,
          messageIdPrefix: 'eq-hint',
        });
        if (registryOnlyForSearch) {
          setGazpromRegistryOnly(false);
        }
      } else {
        const restoredConfirmTable = tryRestoreOrderSpecsConfirmFromResponse(response);
        if (!restoredConfirmTable) {
          const botMessages = response.data.messages?.filter((msg) => !msg.is_user) || [];
          if (botMessages.length > 0 && shouldShowOrderSpecsBotMessage(response, botMessages)) {
            const hs = response.data.hint_state;
            const firstBotMessage = botMessages[0] || {};
            const botMsg = {
              id: firstBotMessage.id,
              from: 'bot',
              text: firstBotMessage.content || '',
              time: new Date(firstBotMessage.created_at),
              ...(firstBotMessage.attachment_url ? { attachmentUrl: firstBotMessage.attachment_url } : {}),
              ...(firstBotMessage.attachment_name ? { pdfName: firstBotMessage.attachment_name } : {}),
            };
            if (
              response.data.submit_verification_liquid?.status === 'success' ||
              response.data.submit_household_gas?.status === 'success' ||
              response.data.submit_spu_application?.status === 'success'
            ) {
              botMsg.kind = 'liquid_verification_contact';
            } else if (
              hs?.current_state === 'verification_installations_liquid_tz' ||
              hs?.current_state === 'verification_installations_gas_application_tz'
            ) {
              botMsg.kind = 'liquid_tz_prompt';
            }
            setMessages((prev) => [...prev, enrichBotMessage(botMsg, response)]);
          } else if (shouldAppendBotMessageFromApi(response, botMessages)) {
            const firstBotMessage = botMessages[0] || {};
            const fallbackMsg = {
              id: firstBotMessage.id,
              from: 'bot',
              text: firstBotMessage.content || '',
              time: new Date(firstBotMessage.created_at),
              ...(firstBotMessage.attachment_url ? { attachmentUrl: firstBotMessage.attachment_url } : {}),
              ...(firstBotMessage.attachment_name ? { pdfName: firstBotMessage.attachment_name } : {}),
            };
            setMessages((prev) => [...prev, enrichBotMessage(fallbackMsg, response)]);
          }
        }
      }

      if (response.data.verification_passed) {
        const contact = response.data.verified_contact || {};
        verifiedContactRef.current = {
          phone: contact.phone || '',
          email: contact.email || '',
        };
        const pendingEstimate = pendingEstimateBodyRef.current;
        const fallbackLabel = pendingEstimate?.equipment?.name || 'оборудование';
        updateTypingStage('Запрос ориентировочной цены (estimate-price)…');
        await runEstimatePrice(pendingEstimate, fallbackLabel);
      }

      const applicationSubmitted =
        response.data.submit_verification_liquid?.status === 'success' ||
        response.data.submit_household_gas?.status === 'success' ||
        response.data.submit_spu_application?.status === 'success';
      if (applicationSubmitted) {
        void finishScenarioWithContactCard(id);
      }
    } catch (error) {
      console.error('Error selecting hint:', error);
      const errorMsg = {
        id: Date.now() + 1,
        from: 'bot',
        text: 'Извините, произошла ошибка. Попробуйте позже.',
        time: new Date(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      endTyping();
    }
  };

  /** Примерная цена прибора (estimate-price); нужна для ТКП PDF. */
  const ensureEstimateQuote = useCallback(async () => {
    let quote = estimateQuoteRef.current;
    if (quote?.priceRub != null && Number.isFinite(quote.priceRub)) {
      return quote;
    }
    const fromDisplay = parsePriceRub(quote?.priceDisplay);
    if (fromDisplay != null && quote?.equipmentId) {
      quote = { ...quote, priceRub: fromDisplay };
      estimateQuoteRef.current = quote;
      return quote;
    }

    const eq = resolveEquipmentForPrice(sliderEquipmentRef.current, messages);
    const specs = resolveOrderSpecsForPrice(messages, lastOrderSpecsRef.current);
    const estimateBody =
      pendingEstimateBodyRef.current || buildEstimatePriceBody(eq, specs);
    if (!estimateBody) return null;
    if (isEquipmentPriceUnavailable(estimateBody.equipment)) return null;

    const estimateResponse = await postEstimatePrice(estimateBody);
    const estimateData = estimateResponse.data || {};
    const equipmentName = (
      estimateData.equipment_name ||
      estimateBody.equipment.name ||
      ''
    ).trim();
    const equipmentId = (
      estimateData.equipment_id ||
      estimateBody.equipment.id ||
      ''
    )
      .toString()
      .trim();
    const priceRub = parsePriceRub(
      estimateData.price_rub ?? estimateData.price ?? estimateData.price_display,
    );
    const priceDisplay = (estimateData.price_display || '').trim();
    if (priceRub == null) return null;

    quote = {
      equipmentName: equipmentName || estimateBody.equipment.name,
      equipmentId: equipmentId || estimateBody.equipment.id,
      priceRub,
      priceDisplay,
    };
    estimateQuoteRef.current = quote;
    return quote;
  }, [messages]);

  const runEstimatePrice = useCallback(async (estimateBody, fallbackLabel = 'оборудование') => {
    if (!estimateBody) {
      estimateBody = buildEstimatePriceBody(
        resolveEquipmentForPrice(sliderEquipmentRef.current, messages),
        resolveOrderSpecsForPrice(messages, lastOrderSpecsRef.current),
      );
    }
    if (!estimateBody) {
      exactCostBodyRef.current = null;
      estimateQuoteRef.current = null;
      selectedAccessoriesRef.current = [];
      setShowExactCostHint(false);
      setShowTkpPdfHint(false);
      setIsSelectingAccessories(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `estimate-missing-${Date.now()}`,
          from: 'bot',
          text: 'Ориентировочный расчёт не выполнен: не хватает кода прибора или параметров из итоговой спецификации.',
          time: new Date(),
        },
      ]);
      return;
    }

    if (isEquipmentPriceUnavailable(estimateBody.equipment)) {
      exactCostBodyRef.current = null;
      estimateQuoteRef.current = null;
      selectedAccessoriesRef.current = [];
      setShowExactCostHint(false);
      setShowTkpPdfHint(false);
      setIsSelectingAccessories(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `estimate-unavailable-${Date.now()}`,
          from: 'bot',
          text: buildPriceUnavailableMessage(estimateBody.equipment),
          time: new Date(),
        },
      ]);
      return;
    }

    try {
      console.log('[Чатбот] Запрос ориентировочной цены (estimate-price)…');
      const estimateResponse = await postEstimatePrice(estimateBody);
      console.log('[Чатбот] Ответ estimate-price получен.');
      const estimateData = estimateResponse.data || {};
      const equipmentName = (estimateData.equipment_name || estimateBody.equipment.name || fallbackLabel).trim();
      const equipmentId = (estimateData.equipment_id || estimateBody.equipment.id || '').toString().trim();
      const priceRub = parsePriceRub(estimateData.price_rub ?? estimateData.price ?? estimateData.price_display);
      const priceDisplay = (estimateData.price_display || '').trim();
      const text = priceDisplay
        ? `Примерная цена на выбранное оборудование «${equipmentName}»: ${priceDisplay}.`
        : 'Расчёт цены выполнен, но сервис не вернул отображаемую стоимость.';
      setMessages((prev) => [
        ...prev,
        {
          id: `estimate-${Date.now()}`,
          from: 'bot',
          text,
          time: new Date(),
        },
      ]);
      exactCostBodyRef.current = buildTkpAccessoriesBody(estimateBody, {
        estimateDetail: estimateData.detail,
      });
      estimateQuoteRef.current = {
        equipmentName,
        equipmentId,
        priceRub,
        priceDisplay,
      };
      pendingEstimateBodyRef.current = null;
      selectedAccessoriesRef.current = [];
      setShowExactCostHint(Boolean(exactCostBodyRef.current));
      setShowTkpPdfHint(false);
      setIsSelectingAccessories(false);
      setSelectedAccessoryIds([]);
    } catch (estimateError) {
      console.error('[estimate-price] ошибка:', estimateError);
      exactCostBodyRef.current = null;
      estimateQuoteRef.current = null;
      selectedAccessoriesRef.current = [];
      setShowExactCostHint(false);
      setShowTkpPdfHint(false);
      setIsSelectingAccessories(false);
      const msg =
        estimateError?.response?.data?.message ||
        estimateError?.response?.data?.error ||
        estimateError?.message ||
        'Ошибка сети';
      setMessages((prev) => [
        ...prev,
        {
          id: `estimate-error-${Date.now()}`,
          from: 'bot',
          text: `Автоматический расчёт цены недоступен: ${msg}. Точную стоимость уточнит менеджер.`,
          time: new Date(),
        },
      ]);
    }
  }, [messages]);

  const syncSliderEquipment = useCallback((item) => {
    sliderEquipmentRef.current = item;
    if (!item || !equipmentIdFromItem(item)) return;
    setMessages((prev) => {
      let msgIdx = -1;
      for (let i = prev.length - 1; i >= 0; i -= 1) {
        if (prev[i].kind === 'equipment') {
          msgIdx = i;
          break;
        }
      }
      if (msgIdx < 0) return prev;
      const m = prev[msgIdx];
      const curId = equipmentIdFromItem(m.currentEquipment);
      const nextId = equipmentIdFromItem(item);
      if (curId && nextId && curId === nextId) return prev;
      const next = [...prev];
      next[msgIdx] = { ...m, currentEquipment: item };
      return next;
    });
  }, []);

  const handleGetPriceHint = async (equipmentOverride = null) => {
    if (equipmentPriceActionLockRef.current) return;
    if (equipmentOverride && typeof equipmentOverride === 'object') {
      sliderEquipmentRef.current = equipmentOverride;
      syncSliderEquipment(equipmentOverride);
    }
    const eq = resolveEquipmentForPrice(sliderEquipmentRef.current, messages);
    const label = (eq?.model || eq?.name || '').toString().trim();
    if (!label) {
      window.alert('Пролистайте слайдер и выберите прибор, затем нажмите «Получить цену».');
      return;
    }
    const userMessage = {
      id: Date.now(),
      from: 'user',
      text: 'Получить цену',
      time: new Date(),
      isHint: true,
    };
    setMessages((prev) => [...prev, userMessage]);
    hasMessages.current = true;
    setShowExactCostHint(false);
    setShowTkpPdfHint(false);
    setIsSelectingAccessories(false);
    selectedAccessoriesRef.current = [];
    setSelectedAccessoryIds([]);

    if (isEquipmentPriceUnavailable(eq)) {
      setMessages((prev) => [
        ...prev,
        {
          id: `estimate-unavailable-${Date.now()}`,
          from: 'bot',
          text: buildPriceUnavailableMessage(eq),
          time: new Date(),
        },
      ]);
      return;
    }

    beginTyping('Отправляю запрос «Получить цену» на сервер…');
    equipmentPriceActionLockRef.current = true;
    setIsEquipmentPriceActionBusy(true);
    try {
      const id = await ensureChatId();
      const specsForPrice = resolveOrderSpecsForPrice(messages, lastOrderSpecsRef.current);
      lastOrderSpecsRef.current = specsForPrice;
      const estimateBody = buildEstimatePriceBody(eq, specsForPrice);
      pendingEstimateBodyRef.current = estimateBody;
      if (!estimateBody) {
        setMessages((prev) => [
          ...prev,
          {
            id: `estimate-missing-pre-${Date.now()}`,
            from: 'bot',
            text:
              'Не удалось начать запрос цены: у выбранного прибора нет id или в спецификации не хватает DN, максимального давления или точности.',
            time: new Date(),
          },
        ]);
        return;
      }
      const response = await createMessage(id, {
        content: 'Получить цену',
        hint_state: hintState.currentState,
        is_hint_selection: true,
        hint_locked: hintLocked,
        equipment_for_price: {
          id: eq?.id ?? eq?.equipment_id ?? '',
          model: eq?.model ?? '',
          name: eq?.name ?? '',
          image: eq?.image ?? '',
        },
        order_specs_for_price: specsForPrice,
      });
      updateTypingStage('Ответ сервера получен, обновляю чат…');
      setAwaitingEquipmentSelection(false);

      if (response.data.hint_state) {
        const newState = response.data.hint_state;
        setHintState({
          currentState: newState.current_state,
          hints: newState.hints || [],
          showBack: newState.show_back,
          isFinal: newState.is_final,
          expectsInput: newState.expects_input,
          hintsOnly: newState.hints_only ?? false,
        });
        if (newState.is_final) {
          setHintLocked(false);
        } else {
          setHintLocked(true);
        }
      } else {
        setHintLocked(true);
      }

      const botMessages = response.data.messages?.filter((msg) => !msg.is_user) || [];
      if (shouldAppendBotMessageFromApi(response, botMessages)) {
        const firstBotMessage = botMessages[0] || {};
        const botMsg = {
          id: firstBotMessage.id,
          from: 'bot',
          text: firstBotMessage.content || '',
          time: new Date(firstBotMessage.created_at),
          ...(firstBotMessage.attachment_url ? { attachmentUrl: firstBotMessage.attachment_url } : {}),
          ...(firstBotMessage.attachment_name ? { pdfName: firstBotMessage.attachment_name } : {}),
        };
        setMessages((prev) => [...prev, enrichBotMessage(botMsg, response)]);
      }
      if (!estimateBody) {
        exactCostBodyRef.current = null;
        estimateQuoteRef.current = null;
        selectedAccessoriesRef.current = [];
        setShowExactCostHint(false);
        setShowTkpPdfHint(false);
        setIsSelectingAccessories(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `estimate-missing-${Date.now()}`,
            from: 'bot',
            text:
              'Ориентировочный расчёт не выполнен: не хватает кода прибора или параметров из итоговой спецификации.',
            time: new Date(),
          },
        ]);
      }
    } catch (error) {
      console.error('Error get price hint:', error);
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          from: 'bot',
          text: 'Извините, произошла ошибка. Попробуйте позже.',
          time: new Date(),
        },
      ]);
    } finally {
      equipmentPriceActionLockRef.current = false;
      setIsEquipmentPriceActionBusy(false);
      endTyping();
    }
  };

  const handleDebugSkipEquipmentPriceVerify = async () => {
    if (equipmentPriceActionLockRef.current) return;
    beginTyping('Debug: пропуск верификации, загрузка доп. параметров…');
    equipmentPriceActionLockRef.current = true;
    setIsEquipmentPriceActionBusy(true);
    try {
      const eq = resolveEquipmentForPrice(sliderEquipmentRef.current, messages);
      const specs = resolveOrderSpecsForPrice(messages, lastOrderSpecsRef.current);
      let estimateBody =
        pendingEstimateBodyRef.current || buildEstimatePriceBody(eq, specs);
      if (!estimateBody) {
        throw new Error(
          'Не хватает id прибора на слайдере или параметров спецификации (DN, pressureMax, точность). Сначала завершите подбор расходомера.',
        );
      }
      if (isEquipmentPriceUnavailable(estimateBody.equipment)) {
        setMessages((prev) => [
          ...prev,
          {
            id: `estimate-unavailable-${Date.now()}`,
            from: 'bot',
            text: buildPriceUnavailableMessage(estimateBody.equipment),
            time: new Date(),
          },
        ]);
        return;
      }
      pendingEstimateBodyRef.current = estimateBody;

      const debugContact = {
        phone: '+7 (928) 777-77-77',
        email: 'tfdjccyi@trashlify.com',
      };
      const label = estimateBody.equipment?.name || 'оборудование';

      if (hintState.currentState === 'equipment_price_phone') {
        const chatId = await ensureChatId();
        await createMessage(chatId, {
          content: 'debug',
          hint_state: 'equipment_price_phone',
          is_hint_selection: false,
          hint_locked: true,
          debug_skip_equipment_price_verify: true,
        });
      }

      hasMessages.current = true;
      verifiedContactRef.current = debugContact;
      setAwaitingEquipmentSelection(false);
      setShowExactCostHint(false);
      setSelectedAccessoryIds([]);
      selectedAccessoriesRef.current = [];
      setHintLocked(false);
      setHintState((prev) => ({
        ...prev,
        currentState: 'order_final',
        hints: [],
        showBack: false,
        isFinal: true,
        expectsInput: false,
        hintsOnly: false,
      }));

      const tkpBody = buildTkpAccessoriesBody(estimateBody);
      if (!tkpBody) {
        throw new Error('Не удалось собрать запрос аксессуаров для выбранного прибора.');
      }
      exactCostBodyRef.current = tkpBody;
      estimateQuoteRef.current = {
        equipmentName: label,
        equipmentId: estimateBody.equipment.id,
        priceRub: null,
        priceDisplay: '',
      };

      updateTypingStage('Запрос ориентировочной цены для ТКП…');
      const quoteWithPrice = await ensureEstimateQuote();
      const priceNote =
        quoteWithPrice?.priceRub != null
          ? ` Ориентировочная цена прибора: ${quoteWithPrice.priceDisplay || `${quoteWithPrice.priceRub} ₽`}.`
          : '';

      setMessages((prev) => [
        ...prev,
        {
          id: `debug-skip-verify-${Date.now()}`,
          from: 'bot',
          text: `Верификация пропущена (debug). Выберите дополнительные параметры ниже.${priceNote}`,
          time: new Date(),
        },
      ]);

      updateTypingStage('Запрос списка аксессуаров…');
      const response = await postTkpAccessories(tkpBody);
      const accessories = Array.isArray(response.data?.accessories) ? response.data.accessories : [];
      setShowTkpPdfHint(accessories.length > 0);
      setIsSelectingAccessories(accessories.length > 0);
      setMessages((prev) => [
        ...prev,
        {
          id: `accessories-debug-${Date.now()}`,
          from: 'bot',
          kind: 'accessories',
          accessories,
          time: new Date(),
        },
      ]);
      logSelectedAccessories([], accessories);
    } catch (error) {
      console.error('[debug] пропуск верификации цены:', error);
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now(),
          from: 'bot',
          text:
            error?.message ||
            'Не удалось выполнить отладочный пропуск. Нажмите «Получить цену» у карточки прибора и повторите debug.',
          time: new Date(),
        },
      ]);
    } finally {
      equipmentPriceActionLockRef.current = false;
      setIsEquipmentPriceActionBusy(false);
      endTyping();
    }
  };

  const logSelectedAccessories = useCallback((ids, items) => {
    const selected = (items || []).filter((item) => ids.includes(item.id)).map((item) => ({ ...item }));
    if (typeof console.clear === 'function') {
      console.clear();
    }
    console.log(selected);
    return selected;
  }, []);

  const handleAccessoryToggle = useCallback(
    (item, items) => {
      setSelectedAccessoryIds((prev) => {
        const exists = prev.includes(item.id);
        const next = exists ? prev.filter((id) => id !== item.id) : [...prev, item.id];
        const selected = logSelectedAccessories(next, items);
        selectedAccessoriesRef.current = selected;
        setShowTkpPdfHint(true);
        return next;
      });
    },
    [logSelectedAccessories]
  );

  const handleExactCostHint = async () => {
    const body = exactCostBodyRef.current;
    const userMessage = {
      id: Date.now(),
      from: 'user',
      text: 'Рассчитать точную стоимость',
      time: new Date(),
      isHint: true,
    };
    setMessages((prev) => [...prev, userMessage]);
    if (!body) {
      setMessages((prev) => [
        ...prev,
        {
          id: `tkp-missing-${Date.now()}`,
          from: 'bot',
          text: 'Не удалось рассчитать точную стоимость: нет данных выбранного оборудования или спецификации.',
          time: new Date(),
        },
      ]);
      return;
    }

    beginTyping('Запрос списка аксессуаров для точного расчёта…');
    try {
      const response = await postTkpAccessories(body);
      const accessories = Array.isArray(response.data?.accessories) ? response.data.accessories : [];
      setShowExactCostHint(false);
      setShowTkpPdfHint(accessories.length > 0);
      setIsSelectingAccessories(accessories.length > 0);
      selectedAccessoriesRef.current = [];
      setSelectedAccessoryIds([]);
      setMessages((prev) => [
        ...prev,
        {
          id: `accessories-${Date.now()}`,
          from: 'bot',
          kind: 'accessories',
          accessories,
          time: new Date(),
        },
      ]);
      logSelectedAccessories([], accessories);
    } catch (error) {
      console.error('[tkp-accessories] ошибка:', error);
      const msg =
        error?.response?.data?.message ||
        error?.response?.data?.error ||
        error?.message ||
        'Ошибка сети';
      setMessages((prev) => [
        ...prev,
        {
          id: `tkp-error-${Date.now()}`,
          from: 'bot',
          text: `Не удалось получить список аксессуаров: ${msg}`,
          time: new Date(),
        },
      ]);
    } finally {
      endTyping();
    }
  };

  const handleTkpPdfHint = async () => {
    const selectedAccessories = selectedAccessoriesRef.current || [];
    const userMessage = {
      id: Date.now(),
      from: 'user',
      text: 'Получить ТКП',
      time: new Date(),
      isHint: true,
    };
    setMessages((prev) => [...prev, userMessage]);

    beginTyping('Получение цены прибора и формирование PDF ТКП…');
    let tkpDelivered = false;
    try {
      const quote = await ensureEstimateQuote();
      const body = buildTkpPdfBody(
        quote,
        selectedAccessories,
        verifiedContactRef.current,
        lastOrderSpecsRef.current,
      );

      if (!body) {
        setMessages((prev) => [
          ...prev,
          {
            id: `tkp-pdf-missing-${Date.now()}`,
            from: 'bot',
            text:
              'Не удалось сформировать ТКП: сервис не вернул цену прибора (estimate-price). Проверьте id прибора и параметры спецификации.',
            time: new Date(),
          },
        ]);
        setShowTkpPdfHint(false);
        return;
      }

      updateTypingStage('Формирование PDF ТКП на сервере…');
      const response = await postTkpPdf(body);
      const pdf = buildTkpPdfCard(response.data || {}, response.headers || {});
      setMessages((prev) => [
        ...prev,
        {
          id: `tkp-pdf-${Date.now()}`,
          from: 'bot',
          kind: 'tkpPdf',
          text: 'ТКП сформировано. Его можно скачать по карточке ниже.',
          pdf,
          time: new Date(),
        },
      ]);
      tkpDelivered = true;
    } catch (error) {
      console.error('[tkp-pdf] ошибка:', error);
      const detail = error?.response?.data?.detail;
      let msg =
        error?.response?.data?.message ||
        error?.response?.data?.error ||
        error?.message ||
        'Ошибка сети';
      if (Array.isArray(detail) && detail.length > 0) {
        msg = detail.map((d) => d.msg || JSON.stringify(d)).join('; ');
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `tkp-pdf-error-${Date.now()}`,
          from: 'bot',
          text: `Не удалось сформировать PDF ТКП: ${msg}`,
          time: new Date(),
        },
      ]);
    } finally {
      if (tkpDelivered) {
        resetAfterTkpScenario();
        await applyMainMenuHints();
      }
      endTyping();
    }
  };

  const scrollToOrderSpecsConfirmMessage = useCallback((messageId) => {
    if (!messageId) return;
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-order-specs-confirm-id="${messageId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'auto', block: 'nearest' });
      }
    });
  }, []);

  /** Добавляет в чат новую таблицу параметров (не заменяет старые сообщения). */
  const appendOrderSpecsConfirmInChat = useCallback(
    (preview, options = {}) => {
      const rows = preview?.review_rows;
      if (!Array.isArray(rows) || rows.length === 0) return null;

      const preserveFlowMax =
        options.preserveFlowMaxToggle ?? orderSpecsConfirmSessionRef.current;
      if (preserveFlowMax) {
        setOrderSpecsFlowMaxAt25Enabled(orderSpecsFlowMaxAt25Ref.current);
      } else {
        orderSpecsFlowMaxAt25Ref.current = false;
        setOrderSpecsFlowMaxAt25Enabled(false);
      }
      orderSpecsConfirmSessionRef.current = true;

      const draftFromTable = orderSpecsRowsToDraft(rows);
      if (draftFromTable) {
        lastOrderSpecsRef.current = draftFromTable;
      }

      const msgId = `order-specs-confirm-${Date.now()}`;
      const msg = {
        id: msgId,
        from: 'bot',
        kind: 'order_specs_confirm',
        orderSpecsTitle: preview.review_title || 'Проверьте итоговые параметры спецификации:',
        orderSpecsRows: rows,
        text: preview.footer || '',
        time: new Date(),
      };
      setMessages((prev) => [...prev, msg]);

      if (options.scroll !== false) {
        scrollToOrderSpecsConfirmMessage(msgId);
      }
      return msgId;
    },
    [scrollToOrderSpecsConfirmMessage],
  );

  const handleReturnToOrderSpecsConfirm = async (editParam = null) => {
    if (isTyping) return;

    if (editParam?.key) {
      await handleOrderSpecsEdit(
        { key: editParam.key, label: editParam.label || editParam.key },
        { hintState: 'order_specs_confirm' },
      );
      return;
    }

    if (hintState.currentState === 'order_final') {
      await handleBack();
      return;
    }

    const lastConfirm = [...messages]
      .reverse()
      .find((m) => m.kind === 'order_specs_confirm' && m.orderSpecsRows?.length);
    if (lastConfirm) {
      appendOrderSpecsConfirmInChat(
        {
          review_rows: lastConfirm.orderSpecsRows,
          review_title: lastConfirm.orderSpecsTitle,
          footer: lastConfirm.text,
        },
        { scroll: true, preserveFlowMaxToggle: true },
      );
    }
  };

  const tryRestoreOrderSpecsConfirmFromResponse = useCallback(
    (response, options = {}) => {
      const preview = response?.data?.order_specs_preview;
      const state = response?.data?.hint_state?.current_state;
      if (!preview?.review_rows?.length) return false;
      if (state !== 'order_specs_confirm') return false;
      appendOrderSpecsConfirmInChat(preview, {
        scroll: options.scroll !== false,
        preserveFlowMaxToggle: true,
      });
      return true;
    },
    [appendOrderSpecsConfirmInChat],
  );

  const handleResumeFlowmeterScenario = () => {
    if (!flowmeterResume) return;

    const resumedMessage = cloneFlowmeterResumeMessage(flowmeterResume.message);
    setMessages((prev) => [
      ...prev,
      {
        id: `flowmeter-resume-user-${Date.now()}`,
        from: 'user',
        text: 'Вернуться →',
        time: new Date(),
        isHint: true,
      },
      ...(resumedMessage ? [resumedMessage] : []),
    ]);
    setHintState(flowmeterResume.hintState);
    setHintLocked(flowmeterResume.hintLocked);
    lastOrderSpecsRef.current = flowmeterResume.orderSpecs || lastOrderSpecsRef.current;
    setAwaitingEquipmentSelection(flowmeterResume.awaitingEquipmentSelection);
    setShowExactCostHint(flowmeterResume.showExactCostHint);
    setShowTkpPdfHint(flowmeterResume.showTkpPdfHint);
    setIsSelectingAccessories(flowmeterResume.isSelectingAccessories);
    setFlowmeterResume(null);
  };

  const handleBack = async () => {
    try {
      const flowmeterResumeCandidate = isFlowmeterScenario
        ? {
            hintState: {
              currentState: hintState.currentState,
              hints: hintState.hints || [],
              showBack: hintState.showBack,
              isFinal: hintState.isFinal,
              expectsInput: hintState.expectsInput,
              hintsOnly: hintState.hintsOnly,
            },
            hintLocked,
            message: findLatestFlowmeterBotMessage(messages),
            orderSpecs: lastOrderSpecsRef.current,
            awaitingEquipmentSelection,
            showExactCostHint,
            showTkpPdfHint,
            isSelectingAccessories,
          }
        : null;
      let chatIdForBack = null;
      try {
        chatIdForBack = await ensureChatId();
      } catch {
        chatIdForBack = null;
      }

      const response = await transitionHints({
        current_state: hintState.currentState,
        action: 'back',
        chat_id: chatIdForBack,
        order_specs_snapshot: lastOrderSpecsRef.current || undefined,
      });

      const newState = response.data.current_state;
      let hintsPayload = response.data;

      if (newState === 'order_specs_confirm') {
        try {
          const hintsResponse = await getHints('order_specs_confirm');
          hintsPayload = hintsResponse.data;
        } catch (e) {
          console.warn('getHints(order_specs_confirm) after back:', e);
        }
      }

      setHintState({
        currentState: newState,
        hints: hintsPayload.hints || [],
        showBack: hintsPayload.show_back ?? response.data.show_back,
        isFinal: newState === 'order_specs_confirm' ? false : hintsPayload.is_final,
        expectsInput: hintsPayload.expects_input ?? response.data.expects_input,
        hintsOnly: hintsPayload.hints_only ?? false,
      });

      if (newState === 'order_specs_confirm') {
        setHintLocked(true);
      } else if (newState === 'start' || hintsPayload.is_final) {
        setHintLocked(false);
      } else {
        setHintLocked(true);
      }

      if (FLOWMETER_HINT_STATES.has(newState)) {
        if (newState === 'order_final') {
          setAwaitingEquipmentSelection(!!lastOrderSpecsRef.current);
          setShowExactCostHint(false);
          setShowTkpPdfHint(false);
          setIsSelectingAccessories(false);
          selectedAccessoriesRef.current = [];
          setSelectedAccessoryIds([]);
        } else {
          setAwaitingEquipmentSelection(false);
          setShowExactCostHint(false);
          setShowTkpPdfHint(false);
          setIsSelectingAccessories(false);
          selectedAccessoriesRef.current = [];
          setSelectedAccessoryIds([]);
        }
      }

      if (newState === 'verification_installations') {
        gasSpuRef.current = {};
      }

      if (response.data.order_specs_json) {
        lastOrderSpecsRef.current = response.data.order_specs_json;
      }

      if (newState === 'start' && flowmeterResumeCandidate?.message) {
        setFlowmeterResume({
          ...flowmeterResumeCandidate,
          orderSpecs: response.data.order_specs_json || flowmeterResumeCandidate.orderSpecs,
        });
      } else if (newState !== 'start' || isFlowmeterScenario) {
        setFlowmeterResume(null);
      }

      if (newState === 'order_specs_confirm') {
        const preview = response.data.order_specs_preview;
        if (preview?.review_rows?.length) {
          appendOrderSpecsConfirmInChat(preview, { scroll: true, preserveFlowMaxToggle: true });
        } else if (response.data.bot_message) {
          const botMsg = {
            id: Date.now(),
            from: 'bot',
            text: response.data.bot_message,
            time: new Date(),
          };
          setMessages((prev) => [...prev, enrichBotMessage(botMsg, { data: response.data })]);
        }
      } else if (response.data.bot_message && newState !== 'start') {
        const botMsg = {
          id: Date.now(),
          from: 'bot',
          text: response.data.bot_message,
          time: new Date(),
        };
        if (newState === 'verification_installations_liquid_tz' || newState === 'verification_installations_gas_application_tz') {
          botMsg.kind = 'liquid_tz_prompt';
        }
        setMessages((prev) => [...prev, enrichBotMessage(botMsg, { data: response.data })]);
      }
    } catch (error) {
      console.error('Error going back:', error);
    }
  };

  const addMessage = async (text, from = 'user', image = null, pdf = null, options = {}) => {
    if (!text.trim() && !image && !pdf) return;

    const forceOrderSpecsFlow = Boolean(options.forceOrderSpecsFlow);
    const hintStepWhenSending = forceOrderSpecsFlow ? 'order_pdf_request' : hintState.currentState;
    const hintLockedWhenSending = forceOrderSpecsFlow ? true : hintLocked;

    const newMessage = {
      id: Date.now(),
      from,
      text: text.trim(),
      time: new Date(),
      imagePreview: image ? URL.createObjectURL(image) : null,
      pdfName: pdf ? pdf.name : null,
    };

    setMessages((prev) => [...prev, newMessage]);

    if (from === 'user') {
      setFlowmeterResume(null);
      hasMessages.current = true;
      const uploadLabel = pdf
        ? hintStepWhenSending === 'order_pdf_request'
          ? 'Отправляю файл заказа на сервер (OCR или разбор DOCX и DeepSeek, это может занять время)…'
          : 'Отправляю PDF на сервер…'
        : image
          ? 'Отправляю изображение на сервер…'
          : hintStepWhenSending === 'order_pdf_request'
            ? 'Разбираю характеристики расходомера…'
            : 'Отправляю сообщение на сервер…';
      beginTyping(uploadLabel);
      const pdfPipelineClientStart =
        pdf && hintStepWhenSending === 'order_pdf_request' ? performance.now() : null;
      try {
        const id = await ensureChatId();
        const msgPayload = {
          content: text.trim(),
          hint_state: hintStepWhenSending,
          is_hint_selection: false,
          hint_locked: hintLockedWhenSending,
        };
        if (hintStepWhenSending === 'verification_installations_liquid_tz_comments' && text.trim()) {
          liquidInstallationLeadRef.current = {
            ...liquidInstallationLeadRef.current,
            tzComments: text.trim(),
          };
        }
        if (
          hintStepWhenSending === 'verification_installations_gas_application_tz_comments' &&
          text.trim()
        ) {
          gasSpuApplicationLeadRef.current = {
            ...gasSpuApplicationLeadRef.current,
            tzComments: text.trim(),
          };
        }
        if (
          hintState.currentState === 'verification_installations_liquid_contact' ||
          hintState.currentState === 'verification_installations_liquid_tz' ||
          hintState.currentState === 'verification_installations_liquid_tz_comments'
        ) {
          const r = liquidInstallationLeadRef.current;
          if (r.fullName) {
            msgPayload.liquid_installation_lead = {
              full_name: r.fullName,
              email: r.email || '',
              phone: r.phone || '',
              tz_attachment_url: r.tzAttachmentUrl || '',
              tz_file_name: r.tzFileName || '',
              tz_comments: r.tzComments || '',
            };
          }
        }
        if (
          hintState.currentState === 'verification_installations_gas_application' ||
          hintState.currentState === 'verification_installations_gas_application_contact' ||
          hintState.currentState === 'verification_installations_gas_application_tz' ||
          hintState.currentState === 'verification_installations_gas_application_tz_comments'
        ) {
          msgPayload.gas_spu_selection = { ...gasSpuRef.current };
          const rg = gasSpuApplicationLeadRef.current;
          if (rg.fullName) {
            msgPayload.gas_spu_application_lead = {
              full_name: rg.fullName,
              email: rg.email || '',
              phone: rg.phone || '',
              tz_attachment_url: rg.tzAttachmentUrl || '',
              tz_file_name: rg.tzFileName || '',
              tz_comments: rg.tzComments || '',
            };
          }
        }
        if (
          hintState.currentState === 'household_gas_fullname' ||
          hintState.currentState === 'household_gas_contact' ||
          hintState.currentState === 'household_gas_organization' ||
          hintState.currentState === 'household_gas_comment'
        ) {
          const r = householdGasLeadRef.current;
          if (Array.isArray(r.selectedItems) && r.selectedItems.length > 0) {
            msgPayload.household_gas_lead = {
              full_name: r.fullName || '',
              email: r.email || '',
              phone: r.phone || '',
              organization: r.organization || '',
              comment: r.comment || '',
              selected_items: r.selectedItems,
            };
          }
        }
        if (hintState.currentState === 'verification_installations_gas') {
          msgPayload.gas_spu_selection = { ...gasSpuRef.current };
        }
        const response = await createMessage(id, msgPayload, image, pdf);
        updateTypingStage('Ответ сервера получен, обновляю чат…');
        setAwaitingEquipmentSelection(false);

        if (response.data.messages) {
          const userMsg = response.data.messages.find((msg) => msg.is_user);
          if (userMsg) {
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === newMessage.id
                  ? {
                      ...msg,
                      ...(userMsg.image_url ? { imageUrl: userMsg.image_url } : {}),
                      ...(userMsg.attachment_url ? { attachmentUrl: userMsg.attachment_url } : {}),
                    }
                  : msg
              )
            );
            if (
              (hintStepWhenSending === 'verification_installations_liquid_tz' ||
                hintStepWhenSending === 'verification_installations_gas_application_tz') &&
              pdf &&
              userMsg.attachment_url
            ) {
              liquidTzFileRef.current = {
                file: null,
                fileName: '',
                uploadedUrl: userMsg.attachment_url,
                uploadedName: pdf.name || liquidTzFileRef.current.fileName || '',
              };
            }
          }
        }

        if (response.data.hint_state) {
          const newState = response.data.hint_state;
          setHintState({
            currentState: newState.current_state,
            hints: newState.hints || [],
            showBack: newState.show_back,
            isFinal: newState.is_final,
            expectsInput: newState.expects_input,
            hintsOnly: newState.hints_only ?? false,
          });

          if (newState.current_state === 'start' || newState.is_final) {
            setHintLocked(false);
          } else if (newState.hint_locked !== undefined) {
            setHintLocked(newState.hint_locked);
          }
        }

        if (response.data.liquid_installation_lead) {
          const lead = response.data.liquid_installation_lead;
          const prev = liquidInstallationLeadRef.current;
          liquidInstallationLeadRef.current = {
            fullName: lead.full_name || prev.fullName || '',
            email: lead.email || prev.email || '',
            phone: lead.phone || prev.phone || '',
            tzAttachmentUrl: lead.tz_attachment_url || prev.tzAttachmentUrl || '',
            tzFileName: lead.tz_file_name || prev.tzFileName || '',
            tzComments:
              lead.tz_comments !== undefined && lead.tz_comments !== null
                ? String(lead.tz_comments)
                : prev.tzComments || '',
          };
        }
        if (response.data.household_gas_lead) {
          const lead = response.data.household_gas_lead;
          const prev = householdGasLeadRef.current;
          householdGasLeadRef.current = {
            fullName: lead.full_name || prev.fullName || '',
            email: lead.email || prev.email || '',
            phone: lead.phone || prev.phone || '',
            organization:
              lead.organization !== undefined && lead.organization !== null
                ? String(lead.organization)
                : prev.organization || '',
            comment:
              lead.comment !== undefined && lead.comment !== null
                ? String(lead.comment)
                : prev.comment || '',
            selectedItems: Array.isArray(lead.selected_items)
              ? lead.selected_items
              : prev.selectedItems || [],
          };
        }
        if (response.data.gas_spu_application_lead) {
          const lead = response.data.gas_spu_application_lead;
          const prev = gasSpuApplicationLeadRef.current;
          gasSpuApplicationLeadRef.current = {
            fullName: lead.full_name || prev.fullName || '',
            email: lead.email || prev.email || '',
            phone: lead.phone || prev.phone || '',
            tzAttachmentUrl: lead.tz_attachment_url || prev.tzAttachmentUrl || '',
            tzFileName: lead.tz_file_name || prev.tzFileName || '',
            tzComments:
              lead.tz_comments !== undefined && lead.tz_comments !== null
                ? String(lead.tz_comments)
                : prev.tzComments || '',
          };
        }
        logSubmitHouseholdGasResponse(response);
        logSubmitSpuApplicationResponse(response);
        if (response.data.gas_spu_selection != null) {
          gasSpuRef.current = { ...response.data.gas_spu_selection };
        }
        if (response.data.gas_spu_preview) {
          const p = response.data.gas_spu_preview;
          try {
            if (typeof console.clear === 'function') {
              console.clear();
            }
          } catch (e) {
            /* ignore */
          }
          console.log('[СПУ газ] метод запроса:', p.method);
          console.log('[СПУ газ] URL:', p.url);
          console.log('[СПУ газ] тело запроса (JSON):\n', JSON.stringify(p.body ?? {}, null, 2));
          console.log(
            '[СПУ газ] Реальный POST на URL карточки выполняется на сервере Django после кнопки «Подобрать оборудование»; в Network браузера остаётся только запрос к /api/chats/.../messages/.'
          );
        }

        if (response.data.order_specs_pipeline_timing) {
          logOrderSpecsPipelineTiming(
            response.data.order_specs_pipeline_timing,
            pdfPipelineClientStart,
          );
        }
        if (response.data.rag_llm_ms) {
          const ms = Number(response.data.rag_llm_ms) || 0;
          // eslint-disable-next-line no-console
          console.log(
            `[RAG → DeepSeek] ответ получен за ${ms} ms (${(ms / 1000).toFixed(2)} с)`,
          );
        }
        if (response.data.order_specs_llm_response) {
          console.log('[ORDER_SPECS_LLM_RESPONSE]', response.data.order_specs_llm_response);
        }
        if (response.data.order_specs_ocr_text) {
          console.log('[ORDER_SPECS_OCR_TEXT]', response.data.order_specs_ocr_text);
        }

        if (isOrderFinalWithSpecs(response.data)) {
          const registryOnlyForSearch = gazpromRegistryOnly;
          await appendEquipmentSliderFromOrderFinalResponse(response, {
            setMessages,
            updateTypingStage,
            lastOrderSpecsRef,
            sliderEquipmentRef,
            setAwaitingEquipmentSelection,
            registryOnlyForSearch,
            messageIdPrefix: 'eq',
          });
          if (registryOnlyForSearch) {
            setGazpromRegistryOnly(false);
          }
        } else {
          const restoredConfirmTable = tryRestoreOrderSpecsConfirmFromResponse(response);
          if (!restoredConfirmTable) {
            const botMessages = response.data.messages?.filter((msg) => !msg.is_user) || [];
            if (botMessages.length > 0 && shouldShowOrderSpecsBotMessage(response, botMessages)) {
              const hs = response.data.hint_state;
              const firstBotMessage = botMessages[0] || {};
              const botMsg = {
                id: firstBotMessage.id,
                from: 'bot',
                text: firstBotMessage.content || '',
                time: new Date(firstBotMessage.created_at),
                ...(firstBotMessage.attachment_url ? { attachmentUrl: firstBotMessage.attachment_url } : {}),
                ...(firstBotMessage.attachment_name ? { pdfName: firstBotMessage.attachment_name } : {}),
              };
              if (
                response.data.submit_verification_liquid?.status === 'success' ||
                response.data.submit_household_gas?.status === 'success' ||
                response.data.submit_spu_application?.status === 'success'
              ) {
                botMsg.kind = 'liquid_verification_contact';
              } else if (
                hs?.current_state === 'verification_installations_liquid_tz' ||
                hs?.current_state === 'verification_installations_gas_application_tz'
              ) {
                botMsg.kind = 'liquid_tz_prompt';
              }
              setMessages((prev) => [...prev, enrichBotMessage(botMsg, response)]);
            } else if (shouldAppendBotMessageFromApi(response, botMessages)) {
              const firstBotMessage = botMessages[0] || {};
              const fallbackMsg = {
                id: firstBotMessage.id,
                from: 'bot',
                text: firstBotMessage.content || '',
                time: new Date(firstBotMessage.created_at),
                ...(firstBotMessage.attachment_url ? { attachmentUrl: firstBotMessage.attachment_url } : {}),
                ...(firstBotMessage.attachment_name ? { pdfName: firstBotMessage.attachment_name } : {}),
              };
              setMessages((prev) => [...prev, enrichBotMessage(fallbackMsg, response)]);
            }
          }
          if (response.data.verification_passed) {
            const contact = response.data.verified_contact || {};
            verifiedContactRef.current = {
              phone: contact.phone || '',
              email: contact.email || '',
            };
            const pendingEstimate = pendingEstimateBodyRef.current;
            const fallbackLabel = pendingEstimate?.equipment?.name || 'оборудование';
            updateTypingStage('Запрос ориентировочной цены (estimate-price)…');
            await runEstimatePrice(pendingEstimate, fallbackLabel);
          }
        }

        const applicationSubmitted =
          response.data.submit_verification_liquid?.status === 'success' ||
          response.data.submit_household_gas?.status === 'success' ||
          response.data.submit_spu_application?.status === 'success';
        if (applicationSubmitted) {
          void finishScenarioWithContactCard(id);
        }
      } catch (error) {
        console.error('Error saving message:', error);
        const errorMsg = {
          id: Date.now() + 1,
          from: 'bot',
          text: formatChatSendError(error),
          time: new Date(),
        };
        setMessages((prev) => [...prev, errorMsg]);
      } finally {
        endTyping();
        scrollMessagesToBottom({ force: true });
      }
    }
  };

  const selectOrderSpecsFile = (file) => {
    if (!file) return false;
    if (!isAllowedOrderSpecsFile(file)) {
      alert('Пожалуйста, выберите файл в формате PDF или DOCX');
      return false;
    }
    if (file.size > ORDER_SPECS_MAX_BYTES) {
      alert('Размер файла не должен превышать 15 МБ');
      return false;
    }
    setSelectedPdf(file);
    setSelectedPdfMode(PDF_MODE_ORDER_SPECS);
    setSelectedImage(null);
    setImagePreview(null);
    return true;
  };

  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (isOrderPdfStep) {
      selectOrderSpecsFile(file);
    } else if (isLiquidTzLikeStep) {
      if (!isAllowedLiquidTzFile(file)) {
        alert('Допустимые форматы: PDF, DOC, DOCX, TXT, ZIP, RAR (до 10 МБ)');
        return;
      }
      if (file.size > LIQUID_TZ_MAX_BYTES) {
        alert('Размер файла не должен превышать 10 МБ');
        return;
      }
      setSelectedPdf(file);
      setSelectedPdfMode(PDF_MODE_LIQUID_TZ);
      setSelectedImage(null);
      setImagePreview(null);
      liquidTzFileRef.current = {
        file,
        fileName: file.name || '',
        uploadedUrl: '',
        uploadedName: '',
      };
    } else {
      if (!file.type.startsWith('image/')) {
        alert('Пожалуйста, выберите изображение');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        alert('Размер файла не должен превышать 5MB');
        return;
      }
      setSelectedImage(file);
      setImagePreview(URL.createObjectURL(file));
      setSelectedPdf(null);
      setSelectedPdfMode(null);
    }
  };

  const isOrderFileDropEnabled = isOpen;

  const eventHasFiles = (event) =>
    Array.from(event.dataTransfer?.types || []).includes('Files');

  const handleOrderFileDragEnter = (event) => {
    if (!isOrderFileDropEnabled || !eventHasFiles(event)) return;
    event.preventDefault();
    orderFileDragDepthRef.current += 1;
    setIsOrderFileDragActive(true);
  };

  const handleOrderFileDragOver = (event) => {
    if (!isOrderFileDropEnabled || !eventHasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setIsOrderFileDragActive(true);
  };

  const handleOrderFileDragLeave = (event) => {
    if (!isOrderFileDropEnabled || !eventHasFiles(event)) return;
    event.preventDefault();
    orderFileDragDepthRef.current = Math.max(0, orderFileDragDepthRef.current - 1);
    if (orderFileDragDepthRef.current === 0) {
      setIsOrderFileDragActive(false);
    }
  };

  const handleOrderFileDrop = (event) => {
    if (!isOrderFileDropEnabled || !eventHasFiles(event)) return;
    event.preventDefault();
    orderFileDragDepthRef.current = 0;
    setIsOrderFileDragActive(false);
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;

    if (isOrderPdfStep || hintState.currentState === 'start') {
      if (!isAllowedOrderSpecsFile(file)) {
        alert('Пожалуйста, выберите файл в формате PDF или DOCX');
        return;
      }
      if (file.size > ORDER_SPECS_MAX_BYTES) {
        alert('Размер файла не должен превышать 15 МБ');
        return;
      }
      addMessage('', 'user', null, file, { forceOrderSpecsFlow: true });
    } else if (isLiquidTzLikeStep) {
      if (!isAllowedLiquidTzFile(file)) {
        alert('Допустимые форматы: PDF, DOC, DOCX, TXT, ZIP, RAR (до 10 МБ)');
        return;
      }
      if (file.size > LIQUID_TZ_MAX_BYTES) {
        alert('Размер файла не должен превышать 10 МБ');
        return;
      }
      setSelectedPdf(file);
      setSelectedPdfMode(PDF_MODE_LIQUID_TZ);
      setSelectedImage(null);
      setImagePreview(null);
      liquidTzFileRef.current = {
        file,
        fileName: file.name || '',
        uploadedUrl: '',
        uploadedName: '',
      };
    } else if (file.type?.startsWith('image/')) {
      if (file.size > 5 * 1024 * 1024) {
        alert('Размер файла не должен превышать 5MB');
        return;
      }
      setSelectedImage(file);
      setImagePreview(URL.createObjectURL(file));
      setSelectedPdf(null);
      setSelectedPdfMode(null);
    } else if (isAllowedOrderSpecsFile(file)) {
      addMessage('', 'user', null, file, { forceOrderSpecsFlow: true });
    } else {
      alert('Для подбора оборудования используйте PDF или DOCX.');
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = () => {
    setSelectedImage(null);
    setImagePreview(null);
    setSelectedPdf(null);
    setSelectedPdfMode(null);
    if (
      hintState.currentState === 'verification_installations_liquid_tz' ||
      hintState.currentState === 'verification_installations_gas_application_tz'
    ) {
      liquidTzFileRef.current = {
        ...liquidTzFileRef.current,
        file: null,
        fileName: '',
      };
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSend = () => {
    const isOrderSpecsPdf = selectedPdf && selectedPdfMode === PDF_MODE_ORDER_SPECS;
    if (hintState.hintsOnly && !isOrderSpecsPdf) return;
    if (!inputValue.trim() && !selectedImage && !selectedPdf) return;
    addMessage(inputValue, 'user', selectedImage, selectedPdf, {
      forceOrderSpecsFlow: isOrderSpecsPdf,
    });
    setSelectedImage(null);
    setImagePreview(null);
    setSelectedPdf(null);
    setSelectedPdfMode(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setInputValue('');
  };

  const handleKeyDown = (e) => {
    if (hintState.hintsOnly && e.key === 'Enter') {
      e.preventDefault();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  useEffect(() => {
    if (isTyping || !isOpen) return undefined;

    if (messagesScrollDebounceRef.current) {
      window.clearTimeout(messagesScrollDebounceRef.current);
    }

    messagesScrollDebounceRef.current = window.setTimeout(() => {
      messagesScrollDebounceRef.current = null;
      scrollMessagesToBottom();
    }, 120);

    return () => {
      if (messagesScrollDebounceRef.current) {
        window.clearTimeout(messagesScrollDebounceRef.current);
      }
    };
  }, [messages, isOpen, isTyping, hintState.currentState, scrollMessagesToBottom]);

  const handleGrandGasLeaveRequest = useCallback(async (payload = {}) => {
    const selectedItems = Array.isArray(payload.selected_items) ? payload.selected_items : [];
    const selectedText = selectedItems.length
      ? `\n\nВыбранные позиции:\n${selectedItems
          .map((item) => `- ${item.name} × ${item.quantity}`)
          .join('\n')}`
      : '';
    const localMessage = {
      id: `grand-req-${Date.now()}`,
      from: 'user',
      text: `Оставить заявку на бытовой счётчик газа Гранд${selectedText}`,
      selected_items: selectedItems,
      time: new Date(),
    };
    setMessages((prev) => [...prev, localMessage]);
    hasMessages.current = true;

    const lead = {
      full_name: '',
      email: '',
      phone: '',
      organization: '',
      comment: '',
      selected_items: selectedItems,
    };
    householdGasLeadRef.current = {
      fullName: '',
      email: '',
      phone: '',
      organization: '',
      comment: '',
      selectedItems,
    };

    beginTyping('Передаю выбранные счётчики и запускаю оформление заявки…');
    try {
      const id = await ensureChatId();
      const response = await createMessage(id, {
        content: 'Оставить заявку',
        hint_state: 'equipment_household_gas_dev',
        is_hint_selection: true,
        hint_locked: hintLocked,
        household_gas_lead: lead,
      });
      updateTypingStage('Ответ сервера получен, обновляю чат…');

      if (response.data.hint_state) {
        const newState = response.data.hint_state;
        setHintState({
          currentState: newState.current_state,
          hints: newState.hints || [],
          showBack: newState.show_back,
          isFinal: newState.is_final,
          expectsInput: newState.expects_input,
          hintsOnly: newState.hints_only ?? false,
        });
        setHintLocked(newState.hint_locked !== undefined ? newState.hint_locked : true);
      }

      if (response.data.household_gas_lead) {
        const nextLead = response.data.household_gas_lead;
        householdGasLeadRef.current = {
          fullName: nextLead.full_name || '',
          email: nextLead.email || '',
          phone: nextLead.phone || '',
          organization: nextLead.organization || '',
          comment: nextLead.comment || '',
          selectedItems: Array.isArray(nextLead.selected_items) ? nextLead.selected_items : selectedItems,
        };
      }

      const botMessages = response.data.messages?.filter((msg) => !msg.is_user) || [];
      if (botMessages.length > 0) {
        const botMsg = botMessages[0];
        setMessages((prev) => [
          ...prev,
          {
            id: botMsg.id,
            from: 'bot',
            text: botMsg.content || 'Пустой ответ сервера.',
            time: new Date(botMsg.created_at),
          },
        ]);
      }
    } catch (error) {
      console.error('Error starting household gas request:', error);
      setMessages((prev) => [
        ...prev,
        {
          id: `grand-req-error-${Date.now()}`,
          from: 'bot',
          text: 'Не удалось начать оформление заявки. Попробуйте ещё раз.',
          time: new Date(),
        },
      ]);
    } finally {
      endTyping();
    }
  }, [beginTyping, ensureChatId, hintLocked, updateTypingStage]);

  return {
    chatWidgetRef,
    isOpen,
    chatWindowWidth,
    showGreetingTeaser,
    setShowGreetingTeaser,
    toggleOpen,
    chatPanelRef,
    chatWindowHeight,
    chatWindowRef,
    isOrderFileDropEnabled,
    isOrderFileDragActive,
    isDeveloperContactOpen,
    handleOrderFileDragEnter,
    handleOrderFileDragOver,
    handleOrderFileDragLeave,
    handleOrderFileDrop,
    chatHeaderRef,
    handleOpenDeveloperContact,
    chatMessagesRef,
    messages,
    awaitingEquipmentSelection,
    isEquipmentPriceActionBusy,
    handleGetPriceHint,
    syncSliderEquipment,
    isTyping,
    handleReturnToOrderSpecsConfirm,
    hintState,
    latestOrderSpecsConfirmId,
    handleOrderSpecsEdit,
    orderSpecsFlowMaxAt25Enabled,
    handleOrderSpecsFlowMaxAt25Toggle,
    qmaxHintView,
    gasSpuRef,
    handleHintSelect,
    selectedAccessoryIds,
    handleAccessoryToggle,
    handleGrandGasLeaveRequest,
    typingDetailsOpen,
    toggleTypingDetails,
    typingStage,
    chatFooterRef,
    handleDebugSkipEquipmentPriceVerify,
    showExactCostHint,
    handleExactCostHint,
    isPriceVerificationStep,
    showTkpPdfHint,
    handleTkpPdfHint,
    isFlowmeterScenario,
    handleBack,
    footerScenarioHints,
    showGazpromRegistryToggle,
    gazpromRegistryOnly,
    setGazpromRegistryOnly,
    isSelectingAccessories,
    flowmeterResume,
    handleResumeFlowmeterScenario,
    imagePreview,
    handleRemoveAttachment,
    selectedPdf,
    fileInputRef,
    handleFileSelect,
    fileInputAccept,
    attachButtonTitle,
    inputRef,
    handleInputChange,
    handleKeyDown,
    inputValue,
    isLiquidTzLikeStep,
    isLiquidTzCommentsStep,
    isGasSpuApplicationTzCommentsStep,
    isOrderPdfStep,
    handleSend,
    selectedImage,
    selectedPdfMode,
    handleCloseDeveloperContact,
    renderResizeHandles,
  };
}
