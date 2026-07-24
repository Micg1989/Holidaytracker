/**
 * Presenting leave types: looking one up, and drawing its colour. Shared so the
 * dashboard, the leave list, the wallchart and the settings screen all label and colour
 * a type identically.
 */

import { el } from './components.js';

export function findLeaveType(settings, typeId) {
  return settings.leaveTypes.find((type) => type.id === typeId);
}

export function leaveTypeLabel(settings, typeId) {
  return findLeaveType(settings, typeId)?.label ?? typeId;
}

/** The type's colour as a CSS value, falling back to the neutral "other" colour. */
export function leaveTypeColour(settings, typeId) {
  return `var(${findLeaveType(settings, typeId)?.colour ?? '--leave-other'})`;
}

/** A small colour square followed by the type's name. */
export function leaveTypeSwatch(settings, typeId) {
  return el(
    'span', { class: 'nowrap' },
    el('span', { class: 'swatch', style: { background: leaveTypeColour(settings, typeId) } }),
    leaveTypeLabel(settings, typeId),
  );
}
