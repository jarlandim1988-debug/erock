/**
 * Cores do jogo. A interface repete estas em ui/theme.css (CSS não importa TS).
 * Tudo vem de fruta: manga é o fundo, açaí é o traço, goiaba chama a atenção.
 */
export const COLORS = {
  manga: '#ffb322',
  mangaDark: '#f49a0b',
  acai: '#2f0f38',
  goiaba: '#f2385a',
  coco: '#fffaf0',
  mar: '#18a7c4',
  marDark: '#0d7f9d',
  limao: '#8fce2e',
} as const;

/** Cor do contorno de tudo o que é desenhado. */
export const INK = COLORS.acai;
/** Espessura padrão do contorno, em unidades do mundo. */
export const LINE = 0.075;

/** Uma cor por lugar na sala: anel no chão, etiqueta e placar. */
export const SEAT_COLORS = [
  '#f2385a', '#2b7de9', '#ffc71f', '#25b562', '#a04de0', '#ff7a1a', '#17c3cf', '#ff8ccb',
] as const;

export const seatColor = (index: number): string => SEAT_COLORS[index % SEAT_COLORS.length] as string;
