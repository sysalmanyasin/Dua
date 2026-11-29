// The three Apple Shortcuts an employee adds (docs/ios/SHORTCUTS_BUILD.md). Shortcuts can only be built and shared on an Apple device, so
// these iCloud links are filled in AFTER the three shortcuts exist. They are public, non-secret constants: a shared shortcut holds only the
// two function addresses, never a person, a code or a key (the same link goes to every employee).
// While any link is empty the owner's "Make setup code" button stays off (enrolPageReady in data/attendanceApi.js), so no code can be
// handed out that opens a page with nothing to add.
export const SHORTCUTS = {
  setup: { name: 'Dua Setup', link: '' },
  checkIn: { name: 'Dua Check-in', link: '' },
  checkOut: { name: 'Dua Check-out', link: '' },
};

export const ICLOUD_LINK = /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/;

export const shortcutsReady = (shortcuts = SHORTCUTS) => Object.values(shortcuts).every((s) => ICLOUD_LINK.test(s.link));
