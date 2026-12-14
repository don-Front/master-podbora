import { FLOW_MAX_AT_25_ROW_KEY } from './OrderSpecsConfirmTable';
import { normalizeSpecs } from '../../utils/searchEquipment';

/** Число из строки спецификации («300», «7,35 МПа», «1-2,5%»). preferMax — для диапазонов взять максимум. */
export function numberFromSpecValue(value, { preferMax = false } = {}) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s = String(value).trim().replace(/,/g, '.');
  const matches = s.match(/-?\d+(?:\.\d+)?/g);
  if (!matches?.length) return null;
  const nums = matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
  if (!nums.length) return null;
  return preferMax ? Math.max(...nums) : nums[0];
}

export function jsonNumber(value) {
  return Number.isInteger(value) ? value : value;
}

export function equipmentIdFromItem(equipment) {
  const candidates = [
    equipment?.id,
    equipment?.equipment_id,
    equipment?.equipmentId,
    equipment?.code,
  ];
  const found = candidates.map((x) => (x ?? '').toString().trim()).find(Boolean);
  return found || '';
}

/** Восстановить черновик из таблицы подтверждения в чате. */
export function orderSpecsRowsToDraft(rows) {
  if (!Array.isArray(rows)) return null;
  const draft = {};
  for (const row of rows) {
    if (!row?.key || row.key === FLOW_MAX_AT_25_ROW_KEY) continue;
    const v = (row.value ?? '').toString().trim();
    if (!v || v === '—') continue;
    draft[row.key] = v;
  }
  return Object.keys(draft).length ? normalizeSpecs(draft) : null;
}

function hasUsableOrderSpecs(specs) {
  const s = normalizeSpecs(specs || {});
  return (
    numberFromSpecValue(s.diameter ?? s.dn) != null &&
    numberFromSpecValue(s.pressureMax ?? s.pressure_max ?? s.pressure_max_mpa, { preferMax: true }) !=
      null &&
    numberFromSpecValue(s.accuracy) != null
  );
}

/** Снимок спецификации: ref → сообщение со слайдером → таблица подтверждения. */
export function resolveOrderSpecsForPrice(messages, refSnapshot) {
  if (hasUsableOrderSpecs(refSnapshot)) {
    return normalizeSpecs(refSnapshot);
  }
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.kind === 'equipment' && m.orderSpecs && hasUsableOrderSpecs(m.orderSpecs)) {
      return normalizeSpecs(m.orderSpecs);
    }
  }
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.kind === 'order_specs_confirm' && m.orderSpecsRows?.length) {
      const fromTable = orderSpecsRowsToDraft(m.orderSpecsRows);
      if (hasUsableOrderSpecs(fromTable)) return fromTable;
    }
  }
  return normalizeSpecs(refSnapshot || {});
}

export function resolveEquipmentForPrice(equipmentRef, messages) {
  if (equipmentRef && equipmentIdFromItem(equipmentRef)) {
    return equipmentRef;
  }
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.kind === 'equipment' && Array.isArray(m.equipment) && m.equipment.length) {
      const saved = m.currentEquipment;
      if (saved && equipmentIdFromItem(saved)) return saved;
      const first = m.equipment[0];
      if (first && equipmentIdFromItem(first)) return first;
    }
  }
  return equipmentRef || null;
}

export function buildEstimatePriceBody(equipment, specs) {
  const s = normalizeSpecs(specs || {});
  const eq = equipment && typeof equipment === 'object' ? equipment : {};
  const eqSpecs = eq.specs && typeof eq.specs === 'object' ? eq.specs : {};

  const id = equipmentIdFromItem(eq);
  const name = (eq.name || eq.model || '').toString().trim();

  let diameter = numberFromSpecValue(s.diameter ?? s.dn);
  let pressureMax = numberFromSpecValue(
    s.pressureMax ?? s.pressure_max ?? s.pressure_max_mpa,
    { preferMax: true },
  );
  if (pressureMax == null) {
    pressureMax = numberFromSpecValue(s.pressureMin ?? s.pressure_min, { preferMax: true });
  }
  if (pressureMax == null && eqSpecs.pressureRange) {
    pressureMax = numberFromSpecValue(eqSpecs.pressureRange, { preferMax: true });
  }

  let accuracy = numberFromSpecValue(s.accuracy);
  if (accuracy == null && eqSpecs.accuracy) {
    accuracy = numberFromSpecValue(eqSpecs.accuracy);
  }

  if (!id || !name || diameter == null || pressureMax == null || accuracy == null) {
    if (process.env.NODE_ENV === 'development') {
      // eslint-disable-next-line no-console
      console.warn('[estimate-price] не хватает данных для запроса:', {
        id,
        name,
        diameter,
        pressureMax,
        accuracy,
        specs: s,
        equipment: { id: eq.id, model: eq.model, name: eq.name },
      });
    }
    return null;
  }

  return {
    equipment: { id, name },
    dn: Math.trunc(diameter),
    pressure_max_mpa: jsonNumber(pressureMax),
    accuracy_percent: jsonNumber(accuracy),
  };
}
