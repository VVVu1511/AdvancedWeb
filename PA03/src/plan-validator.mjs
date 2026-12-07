function issue(rule, detail) { return { rule, detail }; }

function dateValue(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date;
}

function minutesBetween(first, second) { return (second.valueOf() - first.valueOf()) / 60000; }

function stopCost(place, item) { return place.ticketPriceVnd + item.priceVnd; }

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
    const day = String(start.getUTCDay());
    const startMinute = start.getUTCHours() * 60 + start.getUTCMinutes();
    const endMinute = end.getUTCHours() * 60 + end.getUTCMinutes();
    const open = (place.hours[day] ?? []).some(([opens, closes]) => startMinute >= opens && endMinute <= closes);
    if (!open) issues.push(issue('opening-hours', `Stop ${index + 1} is outside ${place.name}'s opening hours.`));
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
      const perPersonVnd = totalVnd / members.length;
      if (!Number.isInteger(perPersonVnd) || perPersonVnd > lowestCap || totalVnd > group.totalCapVnd) issues.push(issue('spending', 'Calculated spending exceeds a personal/lowest cap or the group total.'));
    }
  }
  return issues;
}
