/**
 * Conta do mini gráfico dos cartões de número (Rotas mais vivas, 29/11/2026). Pura: recebe a série e devolve os
 * caminhos SVG num quadro de 240 x 104 (área útil de x 4 a 206 e y 14 a 82; rótulos à direita e embaixo).
 * Mesma conta do artifact "Painel vivo".
 */
export const CHART_W = 240;
export const CHART_H = 104;
const X0 = 4;
const X1 = 206;
const Y0 = 14;
const Y1 = 82;

export type LiveChart = {
  line: string;
  area: string;
  /** Do ponto de agora até o fim da série, no ritmo médio (só quando a série tem futuro e `project`). */
  projection: string | null;
  avg: number;
  avgY: number;
  /** Topo da escala (arredondado para um número redondo). */
  top: number;
  marker: { x: number; y: number };
  peak: { x: number; y: number; value: number; index: number };
  /** Índice do ponto de agora. */
  upto: number;
  x: (index: number) => number;
  bounds: { x0: number; x1: number; y0: number; y1: number };
};

/** Topo redondo da escala: 1 a 5 inteiros; acima, 1, 2, 2,5, 5 ou 10 vezes a potência de 10. */
export function niceCeil(value: number): number {
  if (value <= 5) return Math.max(1, Math.ceil(value));
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * magnitude >= value) return step * magnitude;
  return 10 * magnitude;
}

const fixed = (value: number) => value.toFixed(1);

export function liveChart(values: readonly number[], options: { nowIndex?: number | null; project?: boolean } = {}): LiveChart | null {
  const n = values.length;
  if (n === 0) return null;
  const upto = options.nowIndex === null || options.nowIndex === undefined ? n - 1 : Math.max(0, Math.min(n - 1, options.nowIndex));
  const seen = values.slice(0, upto + 1);
  const avg = seen.reduce((sum, value) => sum + value, 0) / seen.length;
  const top = niceCeil(Math.max(1, ...values, avg));
  const x = (index: number) => X0 + (n === 1 ? 0 : (index * (X1 - X0)) / (n - 1));
  const y = (value: number) => Y1 - (value / top) * (Y1 - Y0);
  const points = seen.map((value, index) => [x(index), y(value)] as const);
  const clamp = (value: number) => Math.max(Y0 - 4, Math.min(Y1, value));

  // Catmull-Rom em Bézier, com os pontos de controle presos ao quadro (a curva não fura a linha de base).
  let line = `M${fixed(points[0]![0])} ${fixed(points[0]![1])}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] ?? points[index]!;
    const p1 = points[index]!;
    const p2 = points[index + 1]!;
    const p3 = points[index + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, clamp(p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, clamp(p2[1] - (p3[1] - p1[1]) / 6)];
    line += ` C${fixed(c1[0]!)} ${fixed(c1[1]!)} ${fixed(c2[0]!)} ${fixed(c2[1]!)} ${fixed(p2[0])} ${fixed(p2[1])}`;
  }
  const last = points[points.length - 1]!;
  const area = `${line} L${fixed(last[0])} ${Y1} L${fixed(points[0]![0])} ${Y1} Z`;
  const projection = options.project && upto < n - 1
    ? `M${fixed(last[0])} ${fixed(last[1])} L${fixed(x(upto + 1))} ${fixed(y(avg))} L${fixed(x(n - 1))} ${fixed(y(avg))}`
    : null;
  let peakIndex = 0;
  seen.forEach((value, index) => { if (value > seen[peakIndex]!) peakIndex = index; });

  return {
    line,
    area,
    projection,
    avg,
    avgY: y(avg),
    top,
    marker: { x: last[0], y: last[1] },
    peak: { x: x(peakIndex), y: y(seen[peakIndex]!), value: seen[peakIndex]!, index: peakIndex },
    upto,
    x,
    bounds: { x0: X0, x1: X1, y0: Y0, y1: Y1 },
  };
}
