/** Ícones em SVG, desenhados na mesma grade de 24 e com a cor do texto. */
const PATHS = {
  play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.4-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" fill="currentColor" stroke="none"/>',
  shirt: '<path d="M8 3 3 6l2 5 2-1v10h10V10l2 1 2-5-5-3a4 4 0 0 1-8 0Z"/>',
  bag: '<path d="M5 8h14l1 12H4L5 8Z"/><path d="M8.5 10V7a3.5 3.5 0 0 1 7 0v3"/>',
  gift: '<path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13"/><path d="M12 7S10.500 2.500 8 3.500 9 7 12 7Zm0 0s1.500-4.500 4-3.500S15 7 12 7Z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.300 9.300a2.800 2.800 0 1 1 4 2.600c-.9.500-1.300 1-1.300 2"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  gear: '<circle cx="12" cy="12" r="3.200"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="4"/>',
  coin: '<circle cx="12" cy="12" r="9" fill="#ffc71f"/><circle cx="12" cy="12" r="5.200" fill="none"/>',
  lock: '<rect x="5" y="11" width="14" height="9.500" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  check: '<path d="m4.500 12.500 5 5 10-11" stroke-width="3.200"/>',
  close: '<path d="M6 6l12 12M18 6 6 18" stroke-width="3"/>',
  back: '<path d="M14.500 5 7.500 12l7 7" stroke-width="3"/>',
  next: '<path d="m9.500 5 7 7-7 7" stroke-width="3"/>',
  plus: '<path d="M12 5v14M5 12h14" stroke-width="3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  share: '<circle cx="18" cy="5" r="2.800"/><circle cx="6" cy="12" r="2.800"/><circle cx="18" cy="19" r="2.800"/><path d="m8.500 10.600 7-4.200M8.500 13.400l7 4.200"/>',
  crown: '<path d="M3.500 8 8 12l4-7 4 7 4.500-4-1.500 11H5L3.500 8Z" fill="currentColor"/>',
  bolt: '<path d="M13 2.500 5 13.500h6l-1 8 8-11h-6l1-8Z" fill="currentColor"/>',
  users: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6"/><path d="M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.500c2.200.8 3.500 2.700 3.500 5.500"/>',
  bot: '<rect x="4.500" y="8" width="15" height="11" rx="3"/><path d="M12 8V4.500M2.500 12.500v3M21.500 12.500v3"/><circle cx="9" cy="13" r="1" fill="currentColor"/><circle cx="15" cy="13" r="1" fill="currentColor"/>',
  keyboard: '<rect x="2.500" y="6" width="19" height="12" rx="2.500"/><path d="M6.500 10h.01M10 10h.01M14 10h.01M17.500 10h.01M8 14h8"/>',
  trophy: '<path d="M7 4h10v6a5 5 0 0 1-10 0V4ZM7 6H3.500c0 3 1.500 5 4 5M17 6h3.500c0 3-1.500 5-4 5M12 15v3M8 20.500h8"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, size = 24): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const attributes = {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon',
  };
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, String(value));
  svg.innerHTML = PATHS[name];
  return svg;
}
