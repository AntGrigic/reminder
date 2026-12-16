/** Stroke icons as single SVG path strings (24×24 viewBox). */
export const ICONS = {
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z',
  list: 'M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01',
  plus: 'M12 5v14 M5 12h14',
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4.5 20a7.5 7.5 0 0 1 15 0',
  users:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M16 4.5a3.5 3.5 0 0 1 0 6.5 M21.5 20a6.5 6.5 0 0 0-4-6',
  back: 'M15 5l-7 7 7 7',
  chev: 'M9 6l6 6-6 6',
  x: 'M6 6l12 12 M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  basket: 'M4 9h16l-1.5 10a1 1 0 0 1-1 .9H6.5a1 1 0 0 1-1-.9z M9 9l3-5 3 5',
  sparkle:
    'M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20.5a2.2 2.2 0 0 0 4 0',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3.5 2',
  image: 'M4 5h16v14H4z M4 16l4.5-4.5 4 4 2.5-2.5 5 5 M15.5 9.5h.01',
  repeat: 'M17 2l4 4-4 4 M3 11V9a3 3 0 0 1 3-3h15 M7 22l-4-4 4-4 M21 13v2a3 3 0 0 1-3 3H3',
  copy: 'M9 9h11v11H9z M5 15V6a2 2 0 0 1 2-2h9',
  share: 'M12 3v12 M8 7l4-4 4 4 M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7',
  enter: 'M11 4h8v16h-8 M3 12h11 M10 8l4 4-4 4',
  refresh: 'M4 12a8 8 0 1 0 2.5-5.8 M4 4v4h4',
  pencil: 'M4 20h4L19 9l-4-4L4 16v4z M14 6l4 4',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5',
  logout: 'M9 4H5v16h4 M15 8l4 4-4 4 M19 12H9',
  megaphone: 'M3 11v2a1 1 0 0 0 1 1h2l1 5h2.5l-1-5H10l8 4V6l-8 4H4a1 1 0 0 0-1 1z M21 10v4',
  flag: 'M5 21V4 M5 4h11l-2 4 2 4H5',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  minus: 'M5 12h14',
  userplus: 'M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M3 20a7 7 0 0 1 11.5-5.3 M19 14v6 M16 17h6',
  belloff: 'M6 16V11a6 6 0 0 1 9.5-4.9 M18 11v5l1.5 2H8 M10 20.5a2.2 2.2 0 0 0 4 0 M4 4l16 16',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.500 5.7 12 3z',
  rows: 'M4 6h11 M4 12h7 M4 18h7 M18 11v8 M14 15h8',
} as const;

export type IconName = keyof typeof ICONS;
