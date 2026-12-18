// A counselling visit is in the Morning or the Evening shift. The shift decides when pharmacy staff are told to mark attendance.
export const SHIFTS = Object.freeze({
  morning: { id: 'morning', label: 'Morning', attendanceAlertHour: 13 },
  evening: { id: 'evening', label: 'Evening', attendanceAlertHour: 18 },
});
export const SHIFT_IDS = Object.freeze(Object.keys(SHIFTS));
export const isShift = (s) => SHIFT_IDS.includes(s);
export const shiftLabel = (s) => SHIFTS[s]?.label ?? '';
// "1:00 PM" / "6:00 PM"
export const attendanceAlertTime = (s) => {
  const h = SHIFTS[s]?.attendanceAlertHour;
  return h === undefined ? '' : `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`;
};
