// SVG number grammar; accept compact signed coordinates but never arbitrary CSS or XML.
function tokens(data: string): string[] {
  const token = /[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?/gy;
  const result: string[] = [];
  for (let i = 0; i < data.length;) {
    if (/[ \t\r\n]/.test(data[i])) { i++; continue; }
    if (data[i] === ',') {
      if (!result.length || !Number.isFinite(+result[result.length - 1]) || !/^,[ \t\r\n]*[+\d.-]/.test(data.slice(i))) invalid();
      i++;
      continue;
    }
    token.lastIndex = i;
    const match = token.exec(data);
    if (!match || result.length >= 2048) invalid();
    result.push(match[0]);
    i = token.lastIndex;
  }
  return result;
}

function invalid(): never { throw new Error('Invalid or overly complex motion geometry'); }
function coordinate(value: number) {
  if (!Number.isFinite(value) || Math.abs(value) > 16384) invalid();
  return value;
}

export function polygonLength(data: string) {
  const nums = tokens(data).map(v => coordinate(+v));
  if (nums.length < 6 || nums.length % 2 || nums.length > 1024) invalid();
  let length = 0;
  for (let i = 0; i < nums.length; i += 2) {
    const j = (i + 2) % nums.length;
    length += Math.hypot(nums[i] - nums[j], nums[i + 1] - nums[j + 1]);
  }
  return length;
}

// Native rasterizers may ignore pathLength. Estimate curved segments in user units.
function sample(point: (t: number) => number[]) {
  let [x, y] = point(0), length = 0;
  for (let i = 1; i <= 48; i++) {
    const [nx, ny] = point(i / 48);
    length += Math.hypot(nx - x, ny - y);
    x = nx; y = ny;
  }
  return length;
}

// SVG endpoint-to-center conversion, in the ellipse's unrotated coordinate system.
function arc(dx: number, dy: number, rx: number, ry: number, angle: number, large: boolean, sweep: boolean) {
  if (!rx || !ry || (!dx && !dy)) return Math.hypot(dx, dy);
  const a = angle * Math.PI / 180;
  const x = -(dx * Math.cos(a) + dy * Math.sin(a)) / 2;
  const y = (dx * Math.sin(a) - dy * Math.cos(a)) / 2;
  const scale = Math.max(1, Math.hypot(x / rx, y / ry));
  rx = coordinate(rx * scale); ry = coordinate(ry * scale);
  const u = x / rx, v = y / ry;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / (u*u + v*v) - 1));
  const start = Math.atan2(v + k*u, u - k*v);
  let delta = Math.atan2(-v + k*u, -u - k*v) - start;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  return sample(t => [rx * Math.cos(start + delta*t), ry * Math.sin(start + delta*t)]);
}

export function pathLength(data: string, animated: boolean) {
  const parts = tokens(data);
  if (parts[0]?.toUpperCase() !== 'M') invalid();
  let i = 0, command = '', previous = '', segments = 0, length = 0;
  let x = 0, y = 0, startX = 0, startY = 0, cx = 0, cy = 0;
  const number = () => coordinate(+parts[i++]);
  const flag = () => {
    const value = parts[i++];
    if (value !== '0' && value !== '1') invalid();
    return value === '1';
  };
  while (i < parts.length) {
    if (/^[a-z]$/i.test(parts[i])) command = parts[i++];
    if (!command || ++segments > 512) invalid();
    const kind = command.toUpperCase(), relative = command !== kind;
    const X = () => coordinate(number() + (relative ? x : 0));
    const Y = () => coordinate(number() + (relative ? y : 0));
    let nx = x, ny = y;
    if (kind === 'M') {
      // Dash phase restarts per subpath, so draw animations require a single contour.
      if (animated && segments > 1) invalid();
      nx = startX = X(); ny = startY = Y();
      command = relative ? 'l' : 'L';
    } else if (kind === 'A') {
      const rx = number(), ry = number(), angle = number(), large = flag(), sweep = flag();
      if (rx < 0 || ry < 0) invalid();
      nx = X(); ny = Y();
      length += arc(nx - x, ny - y, rx, ry, angle, large, sweep);
    } else if ('CSQT'.includes(kind)) {
      const cubic = kind === 'C' || kind === 'S';
      const smooth = kind === 'S' || kind === 'T';
      const reflect = previous && (cubic ? 'CS' : 'QT').includes(previous);
      const ax = smooth ? (reflect ? 2*x - cx : x) : X();
      const ay = smooth ? (reflect ? 2*y - cy : y) : Y();
      cx = cubic ? X() : ax; cy = cubic ? Y() : ay;
      nx = X(); ny = Y();
      length += sample(t => {
        const s = 1 - t;
        const value = (p: number, a: number, b: number, q: number) => cubic
          ? s*s*s*p + 3*s*s*t*a + 3*s*t*t*b + t*t*t*q : s*s*p + 2*s*t*a + t*t*q;
        return [value(x, ax, cx, nx), value(y, ay, cy, ny)];
      });
    } else {
      if (kind === 'Z') {
        nx = startX; ny = startY; command = '';
      } else {
        if (kind !== 'V') nx = X();
        if (kind !== 'H') ny = Y();
      }
      length += Math.hypot(nx - x, ny - y);
    }
    x = nx; y = ny; previous = kind;
  }
  if (!Number.isFinite(length) || segments < 2) invalid();
  return length;
}
