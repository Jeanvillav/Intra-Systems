import { buildDaySlots, parseDateKey, validateSlot } from '../src/lib/bookingRules';

describe('booking rules', () => {
  // Monday 2026-12-14, 07:00 Ecuador time
  const now = new Date('2026-12-14T07:00:00-05:00');

  it('builds the 08:00-13:00 Ecuador slots for a day', () => {
    const slots = buildDaySlots('2026-12-15').map((d) => d.toISOString());
    expect(slots[0]).toBe('2026-12-15T13:00:00.000Z');
    expect(slots[slots.length - 1]).toBe('2026-12-15T18:00:00.000Z');
    expect(slots).toHaveLength(6);
  });

  it('accepts a slot inside hours and rejects the rest', () => {
    expect(validateSlot('2026-12-15T10:00:00-05:00', now)).toBeNull();
    expect(validateSlot('2026-12-15T15:00:00-05:00', now)).not.toBeNull(); // after 13:00
    expect(validateSlot('2026-12-19T10:00:00-05:00', now)).not.toBeNull(); // Saturday
    expect(validateSlot('2026-12-14T07:20:00-05:00', now)).not.toBeNull(); // not on the hour
    expect(validateSlot('2026-12-14T08:00:00-05:00', new Date('2026-12-14T07:45:00-05:00'))).not.toBeNull(); // < 30 min
    expect(validateSlot('2027-01-20T10:00:00-05:00', now)).not.toBeNull(); // too far ahead
    expect(validateSlot('garbage', now)).not.toBeNull();
  });

  it('parses the calendar day without timezone shifts', () => {
    expect(parseDateKey('2026-12-16T00:00:00-05:00')).toBe('2026-12-16');
    expect(parseDateKey('2026-12-16')).toBe('2026-12-16');
    expect(parseDateKey('nope')).toBeNull();
  });
});
