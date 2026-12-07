function issue(rule, detail) { return { rule, detail }; }

function dateValue(value) {
  const match = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const calendarDate = new Date(0);
  calendarDate.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  if (
    calendarDate.getUTCFullYear() !== Number(year)
    || calendarDate.getUTCMonth() !== Number(month) - 1
    || calendarDate.getUTCDate() !== Number(day)
    || Number(hour) > 23
    || Number(minute) > 59
    || Number(second) > 59
  ) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date;
}

function minutesBetween(first, second) { return (second.valueOf() - first.valueOf()) / 60000; }

function stopCost(place, item) { return place.ticketPriceVnd + item.priceVnd; }

function fitsOpeningHours(place, start, end) {
  const firstDay = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const lastDay = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  for (let dayStart = firstDay; dayStart <= lastDay; dayStart += 86400000) {
    const day = new Date(dayStart).getUTCDay();
    if ((place.hours[String(day)] ?? []).some((period) => {
      if (!Array.isArray(period) || period.length !== 2) return false;
      const [opens, closes] = period;
      if (!Number.isInteger(opens) || !Number.isInteger(closes)) return false;
      const periodStart = dayStart + opens * 60000;
      const periodEnd = dayStart + closes * 60000;
      return start.valueOf() >= periodStart && end.valueOf() <= periodEnd;
    })) return true;
  }
  return false;
}

export function validatePlanForSave({ plan, catalog, group }) {
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.stops) || plan.stops.length === 0) return [issue('schema', 'A plan must contain at least one stop.')];
  const issues = [];
  const resolved = [];
  for (const [index, stop] of plan.stops.entries()) {
    const place = catalog.place(stop?.placeId);
    const item = place?.menu?.find((candidate) => candidate.id === stop?.itemId);
    if (!place || !item) { issues.push(issue('place-or-item-exists', `Stop ${index + 1} has an unknown place or menu item.`)); continue; }
    const start = dateValue(stop.startAt);
    const end = dateValue(stop.endAt);
    if (!start || !end || end <= start || !catalog.detail(place.id) || !catalog.detail(place.id).hours) { issues.push(issue('schema', `Stop ${index + 1} must have valid startAt and endAt values.`)); continue; }
    if (!fitsOpeningHours(place, start, end)) issues.push(issue('opening-hours', `Stop ${index + 1} is outside ${place.name}'s opening hours.`));
    const weather = catalog.weatherAt(stop.startAt);
    if (place.outdoor && weather && weather.rainProbability > 0.6) issues.push(issue('rain', `Stop ${index + 1} is outdoors when rain probability is above 60%.`));
    resolved.push({ place, item, start, end });
  }
  for (let index = 1; index < resolved.length; index += 1) {
    const previous = resolved[index - 1];
    const current = resolved[index];
    const travel = catalog.travelMinutes(previous.place.id, current.place.id);
    if (!Number.isInteger(travel) || minutesBetween(previous.end, current.start) < travel) issues.push(issue('travel-gap', `The gap before stop ${index + 1} is shorter than the required motorbike travel time.`));
  }
  if (resolved.length === plan.stops.length) {
    const totalVnd = resolved.reduce((total, stop) => total + stopCost(stop.place, stop.item), 0);
    const members = group?.members ?? [];
    if (!members.length || !Number.isInteger(group.totalCapVnd)) issues.push(issue('spending', 'A group with members and a total spending cap is required.'));
    else {
      const lowestCap = Math.min(...members.map((member) => member.spendingCapVnd));
      const groupTotalVnd = totalVnd * members.length;
      if (totalVnd > lowestCap || groupTotalVnd > group.totalCapVnd) issues.push(issue('spending', 'Calculated spending exceeds a personal/lowest cap or the group total.'));
    }
  }
  return issues;
}
