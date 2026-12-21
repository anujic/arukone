const icon = (body: string) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  archive: icon('<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9"/><path d="M10 13h4"/>'),
  stats: icon('<path d="M4 20V10M9.3 20V4M14.6 20v-8M20 20V7"/>'),
  back: icon('<path d="M15 5l-7 7 7 7"/>'),
  bulb: icon('<path d="M9 17.5h6M10 20.5h4M9 17.5c0-2.5-3-3.8-3-7.5a6 6 0 0 1 12 0c0 3.7-3 5-3 7.5"/>'),
  share: icon('<path d="M12 15V3.5M8 7l4-3.5 4 3.5M7 11H5.5v9.5h13V11H17"/>'),
  import: icon('<path d="M12 3.5V15M8 11.5l4 3.5 4-3.5M5 15v4.5h14V15"/>'),
  trash: icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
};
