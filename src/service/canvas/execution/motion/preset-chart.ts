import type { MotionElement, MotionKeyframe } from '../../core/motion/scene';
import { chartRows } from './preset-data';

export function chartElements(style: string, data: string, w: number, h: number, duration: number, colors: string[], ink: string) {
  const rows = chartRows(data), n = rows.length, unit = Math.min(w, h);
  const elements: MotionElement[] = [];
  const color = (i: number) => colors[i % colors.length];
  function text(id: string, value: string, x: number, y: number, size: number, width: number, fill = ink, keyframes?: MotionKeyframe[]) {
    const fontSize = Math.max(1, Math.min(1024, size, width / Math.max(1, Array.from(value).length)));
    elements.push({ id, type: 'text', text: value, x, y: y + fontSize * .33, fill, fontSize, fontWeight: 700, textAnchor: 'middle', keyframes });
  }
  function draw(start: number, end: number): MotionKeyframe[] {
    return [{ time: start * duration, progress: 0 }, { time: end * duration, progress: 1, easing: 'ease-out' }];
  }
  const values = rows.map(r => r.value);
  if (style === 'pie' || style === 'donut') {
    const total = values.reduce((a, b) => a + b, 0);
    if (!total || values.some(v => v < 0)) throw new Error('Pie and donut charts require nonnegative values with a positive sum.');
    const wide = w >= h, x = wide ? w * .28 : w / 2, y = wide ? h / 2 : h * .27;
    const radius = Math.min(x, y) * .8, hole = style === 'pie' ? 0 : radius * .56;
    const step = h * (wide ? .84 : .42) / n;
    let sum = 0;
    rows.forEach(({ label, display, value }, i) => {
      const start = sum / total;
      sum += value;
      const end = sum / total;
      if (value > 0) {
        const point = (fraction: number, r: number) => `${r * Math.sin(fraction * Math.PI * 2)} ${-r * Math.cos(fraction * Math.PI * 2)}`;
        // Two half-arcs also represent a single category covering the full circle.
        const arc = (r: number, sweep: number, to: number) => `A${r} ${r} 0 0 ${sweep} ${point((start + end) / 2, r)} A${r} ${r} 0 0 ${sweep} ${point(to, r)}`;
        const d = `M${point(start, radius)} ${arc(radius, 1, end)} L${point(end, hole)} ${hole ? arc(hole, 0, start) : ''} Z`;
        elements.push({ id: `slice-${i}`, type: 'path', x, y, d, fill: color(i), keyframes: [
          ...(i ? [{ time: 0, scale: 0 }] : []),
          { time: .4 * duration * i / n, scale: 0 }, { time: duration * (.4 * i / n + .4), scale: 1, easing: 'ease-out' },
        ] });
      }
      text(`legend-${i}`, `${label} ${display}`.trim(), wide ? w * .76 : w / 2, (wide ? .5 : .75) * h + (i - (n - 1) / 2) * step,
        Math.min(unit * .065, step * .7), w * (wide ? .4 : .9), color(i));
    });
  } else if (style === 'progress' || style === 'counter') {
    const step = h * .84 / n;
    rows.forEach(({ label, display, value }, i) => {
      const y = h * .08 + (i + .5) * step;
      if (style === 'progress') {
        if (value < 0 || value > 100) throw new Error('Progress values must be between 0 and 100.');
        const track = { type: 'line' as const, x: .1 * w, y, y2: y, strokeWidth: Math.min(unit * .06, step * .18) };
        elements.push({ ...track, id: `track-${i}`, x2: .9 * w, stroke: ink, opacity: .18 },
          { ...track, id: `progress-${i}`, x2: track.x + .8 * w * (value / 100), stroke: color(i), keyframes: draw(0, .8) });
        text(`label-${i}`, `${label} ${display}`.trim(), w / 2, y - step * .24, Math.min(step * .2, unit * .08), w * .8);
      } else {
        if (label) text(`label-${i}`, label, w / 2, y - step * .3, step * .15, w * .8);
        // Discrete text swaps are bounded by the scene's 128-element budget.
        const steps = Math.min(48, Math.floor(128 / n) - 2, Math.ceil(Math.abs(value)) || 1);
        const interval = duration * .8 / steps;
        for (let j = 0; j <= steps; j++) {
          const frames: MotionKeyframe[] = [{ time: j * interval, opacity: 1 }];
          if (j < steps) frames.push({ time: (j + .999) * interval, opacity: 1 }, { time: (j + 1) * interval, opacity: 0 });
          const valueText = j === steps ? display : `${+(value * j / steps).toFixed(2)}${display.endsWith('%') ? '%' : ''}`;
          text(`count-${i}-${j}`, valueText, w / 2, y + step * .08, step * .4, w * .8, color(i), frames);
          elements[elements.length - 1].opacity = 0;
          if (j) frames.unshift({ time: (j - .001) * interval, opacity: 0 });
        }
      }
    });
  } else {
    const low = Math.min(0, ...values), high = Math.max(0, ...values), column = .88 * w / n;
    const ordinate = (v: number) => h * (.79 - .6 * ((v - low) / (high - low || 1)));
    const zero = ordinate(0), x = (i: number) => w * .06 + (i + .5) * column;
    if (style === 'line' && n > 32) throw new Error('Line charts support up to 32 rows.');
    elements.push({ id: 'axis', type: 'line', x: .06 * w, x2: .94 * w, y: zero, y2: zero, stroke: ink, opacity: .35 });
    rows.forEach(({ label, value, display }, i) => {
      const y = ordinate(value), size = Math.min(unit * .055, column * .35);
      if (style === 'bar') {
        elements.push({ id: `bar-${i}`, type: 'line', x: x(i), x2: x(i), y: zero, y2: y, stroke: color(i), strokeWidth: Math.min(512, column * .62), keyframes: draw(.3 * i / n, .5 + .3 * i / n) });
      } else {
        const time = .72 * i / Math.max(1, n - 1);
        if (i) elements.push({ id: `segment-${i}`, type: 'line', x: x(i - 1), x2: x(i), y: ordinate(values[i - 1]), y2: y, stroke: color(0), strokeWidth: unit * .007, keyframes: draw(.72 * (i - 1) / (n - 1), time) });
        elements.push({ id: `point-${i}`, type: 'circle', x: x(i), y, r: Math.min(column * .15, unit * .014), fill: color(i), keyframes: [...(i ? [{ time: 0, scale: 0 }] : []), { time: time * duration, scale: 0 }, { time: (time + .08) * duration, scale: 1 }] });
      }
      text(`value-${i}`, display, x(i), y + (value < 0 ? 1 : -1) * size, size, column * .9);
      if (label) text(`label-${i}`, label, x(i), h * .92, size, column * .9);
    });
  }
  return elements;
}
