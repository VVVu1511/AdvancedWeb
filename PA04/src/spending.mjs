import { RULES } from './plan-schema.mjs';

// The only place where money is calculated (docs/contracts.md, contract C2).
// The validator's spending rule, the compute_cost tool and the per-person
// estimate on the review screen all call computeSpending, so they can never
// disagree. When the lecturer's eval.mjs arrives, align its Spending reading
// here and nowhere else.
//
// Product owners' README, "Lưu ý khi tính tiền": a stop costs the sum of the
// menu items chosen there. The ticket is already a menu item, so
// ticket_price_vnd is never added: that would count the ticket twice.
//
// Model: itemIds are what each member takes at that stop. Spending per person
// is the same for every member; the group spends that times the party size.
// Each person must stay within the lowest cap in the group, and the group
// within its total (rubric criterion 4). An individual budget is one person.

const budgetKeys = { individual: ['kind', 'amountVnd'], group: ['kind', 'totalVnd', 'memberCapsVnd'] };

function isAmount(value) { return Number.isSafeInteger(value) && value >= 0; }

export function validateBudget(budget) {
  const issues = [];
  const add = (detail) => issues.push({ rule: RULES.SCHEMA, detail });
  if (!budget || typeof budget !== 'object' || Array.isArray(budget) || !Object.hasOwn(budgetKeys, budget.kind)) {
    add('budget.kind must be "individual" or "group".');
    return { ok: false, issues };
  }
  for (const key of Object.keys(budget)) if (!budgetKeys[budget.kind].includes(key)) add(`Unknown budget field ${key}.`);
  if (budget.kind === 'individual' && !isAmount(budget.amountVnd)) add('amountVnd must be a non-negative integer.');
  if (budget.kind === 'group') {
    if (!isAmount(budget.totalVnd)) add('totalVnd must be a non-negative integer.');
    if (!Array.isArray(budget.memberCapsVnd) || budget.memberCapsVnd.length < 1 || !budget.memberCapsVnd.every(isAmount)) {
      add('memberCapsVnd must list one non-negative integer cap per member.');
    }
  }
  return { ok: issues.length === 0, issues };
}

function limitsOf(budget) {
  if (budget.kind === 'individual') return { partySize: 1, perPersonLimitVnd: budget.amountVnd, groupTotalLimitVnd: budget.amountVnd };
  return { partySize: budget.memberCapsVnd.length, perPersonLimitVnd: Math.min(...budget.memberCapsVnd), groupTotalLimitVnd: budget.totalVnd };
}

export function computeSpending({ stops, data, budget }) {
  const budgetCheck = validateBudget(budget);
  if (!budgetCheck.ok) throw new TypeError(budgetCheck.issues.map((issue) => issue.detail).join(' '));
  if (!Array.isArray(stops)) throw new TypeError('stops must be an array.');

  const issues = [];
  const perStop = [];
  let complete = true;
  for (const [stopIndex, stop] of stops.entries()) {
    const place = data.place(stop?.placeId);
    const itemIds = Array.isArray(stop?.itemIds) ? stop.itemIds : [];
    let perPersonVnd = 0;
    let known = Boolean(place) && itemIds.length > 0;
    for (const itemId of itemIds) {
      const item = data.item(itemId);
      // An item must belong to the stop's own place: a free item from another
      // place must not replace this place's ticket.
      if (!item || !place || item.place_id !== place.id) known = false;
      else perPersonVnd += item.price_vnd;
    }
    if (!known) {
      complete = false;
      issues.push({ rule: RULES.PLACE_OR_ITEM_EXISTS, stopIndex, detail: `Stop ${stopIndex + 1} has an unknown place, or an item that is not on that place's menu.` });
    }
    perStop.push({ placeId: stop?.placeId ?? null, itemIds: [...itemIds], perPersonVnd: known ? perPersonVnd : null });
  }

  const { partySize, perPersonLimitVnd, groupTotalLimitVnd } = limitsOf(budget);
  const perPersonVnd = complete ? perStop.reduce((total, stop) => total + stop.perPersonVnd, 0) : null;
  const groupTotalVnd = complete ? perPersonVnd * partySize : null;
  if (complete) {
    if (perPersonVnd > perPersonLimitVnd) {
      issues.push({ rule: RULES.SPENDING, detail: budget.kind === 'group'
        ? `Each member would spend ${perPersonVnd} VND, above the lowest cap in the group (${perPersonLimitVnd} VND).`
        : `The plan costs ${perPersonVnd} VND, above the budget of ${perPersonLimitVnd} VND.` });
    }
    if (budget.kind === 'group' && groupTotalVnd > groupTotalLimitVnd) {
      issues.push({ rule: RULES.SPENDING, detail: `The group would spend ${groupTotalVnd} VND, above the group total of ${groupTotalLimitVnd} VND.` });
    }
  }
  return { perStop, perPersonVnd, partySize, groupTotalVnd, perPersonLimitVnd, groupTotalLimitVnd, issues };
}
