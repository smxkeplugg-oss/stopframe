// Small GIF89a encoder with no dependencies.
// One shared 256-colour palette (median cut over a 5-bit colour histogram),
// LZW compression, and an endless loop.

function tick() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function makeBox(colors) {
  let total = 0;
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  let minB = 255;
  let maxB = 0;
  for (const c of colors) {
    total += c.n;
    if (c.r < minR) minR = c.r;
    if (c.r > maxR) maxR = c.r;
    if (c.g < minG) minG = c.g;
    if (c.g > maxG) maxG = c.g;
    if (c.b < minB) minB = c.b;
    if (c.b > maxB) maxB = c.b;
  }
  return { colors, total, rr: maxR - minR, gr: maxG - minG, br: maxB - minB };
}

function buildPalette(hist, maxColors) {
  const entries = [];
  for (const c of hist.values()) {
    entries.push({ r: c.r / c.n, g: c.g / c.n, b: c.b / c.n, n: c.n });
  }
  const palette = [];
  if (entries.length === 0) {
    palette.push([0, 0, 0]);
  } else {
    let boxes = [makeBox(entries)];
    while (boxes.length < maxColors) {
      let best = -1;
      let bestScore = -1;
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (box.colors.length < 2) continue;
        const score = Math.max(box.rr, box.gr, box.br) * Math.log2(1 + box.total);
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      if (best < 0) break;
      const box = boxes[best];
      const axis = box.rr >= box.gr && box.rr >= box.br ? 'r' : box.gr >= box.br ? 'g' : 'b';
      box.colors.sort((a, b) => a[axis] - b[axis]);
      const half = box.total / 2;
      let acc = 0;
      let cut = 1;
      for (let i = 0; i < box.colors.length - 1; i++) {
        acc += box.colors[i].n;
        if (acc >= half) {
          cut = i + 1;
          break;
        }
      }
      const left = box.colors.slice(0, cut);
      const right = box.colors.slice(cut);
      boxes.splice(best, 1, makeBox(left), makeBox(right));
    }
    for (const box of boxes) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (const c of box.colors) {
        r += c.r * c.n;
        g += c.g * c.n;
        b += c.b * c.n;
        n += c.n;
      }
      palette.push([Math.round(r / n), Math.round(g / n), Math.round(b / n)]);
    }
  }
  while (palette.length < 2) palette.push([0, 0, 0]);
  while (palette.length < 256) palette.push([0, 0, 0]);
  return palette;
}

function mapFrame(data, pixelCount, flatPalette) {
  const out = new Uint8Array(pixelCount);
  const cache = new Int16Array(32768).fill(-1);
  for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let idx = cache[key];
    if (idx < 0) {
      let best = 0;
      let bestDist = Infinity;
      for (let k = 0; k < 256; k++) {
        const dr = flatPalette[k * 3] - r;
        const dg = flatPalette[k * 3 + 1] - g;
        const db = flatPalette[k * 3 + 2] - b;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bestDist) {
          bestDist = dist;
          best = k;
        }
      }
      cache[key] = best;
      idx = best;
    }
    out[p] = idx;
  }
  return out;
}

function lzwSubBlocks(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map();
  const bytes = [];
  let cur = 0;
  let bits = 0;

  const emit = (code) => {
    cur |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      bytes.push(cur & 0xff);
      cur >>>= 8;
      bits -= 8;
    }
  };

  emit(clearCode);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (nextCode < 4096) {
      dict.set(key, nextCode++);
      if (nextCode > (1 << codeSize) && codeSize < 12) codeSize += 1;
    } else {
      emit(clearCode);
      dict = new Map();
      codeSize = minCodeSize + 1;
      nextCode = eoiCode + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoiCode);
  if (bits > 0) bytes.push(cur & 0xff);

  const out = [];
  for (let i = 0; i < bytes.length; i += 255) {
    const end = Math.min(i + 255, bytes.length);
    out.push(end - i);
    for (let j = i; j < end; j++) out.push(bytes[j]);
  }
  out.push(0);
  return out;
}

/**
 * Encode frames as an animated GIF.
 * @param {HTMLImageElement[]} images
 * @param {number} width
 * @param {number} height
 * @param {number} delayMs frame delay in milliseconds
 * @param {(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) => void} drawFrame
 * @param {(stage: string, index: number, total: number) => void} [onProgress]
 * @returns {Promise<Uint8Array>}
 */
export async function makeGif(images, width, height, delayMs, drawFrame, onProgress) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  const pixelCount = width * height;

  // Pass 1: colour histogram, sampling every fourth pixel.
  const hist = new Map();
  for (let f = 0; f < images.length; f++) {
    if (onProgress) onProgress('sample', f, images.length);
    drawFrame(ctx, images[f], width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let cell = hist.get(key);
      if (!cell) {
        cell = { r: 0, g: 0, b: 0, n: 0 };
        hist.set(key, cell);
      }
      cell.r += r;
      cell.g += g;
      cell.b += b;
      cell.n += 1;
    }
    await tick();
  }

  const palette = buildPalette(hist, 256);
  const flatPalette = new Int16Array(768);
  for (let i = 0; i < 256; i++) {
    flatPalette[i * 3] = palette[i][0];
    flatPalette[i * 3 + 1] = palette[i][1];
    flatPalette[i * 3 + 2] = palette[i][2];
  }

  const out = [];
  const pushString = (text) => {
    for (let i = 0; i < text.length; i++) out.push(text.charCodeAt(i));
  };
  const push16 = (value) => {
    out.push(value & 0xff, (value >> 8) & 0xff);
  };

  pushString('GIF89a');
  push16(width);
  push16(height);
  out.push(0xf7, 0x00, 0x00); // global colour table, 256 entries, background 0
  for (let i = 0; i < 256; i++) {
    out.push(palette[i][0], palette[i][1], palette[i][2]);
  }
  // NETSCAPE2.0 application extension: loop forever.
  out.push(0x21, 0xff, 0x0b);
  pushString('NETSCAPE2.0');
  out.push(0x03, 0x01, 0x00, 0x00, 0x00);

  const delayCs = Math.max(2, Math.round(delayMs / 10));
  for (let f = 0; f < images.length; f++) {
    if (onProgress) onProgress('encode', f, images.length);
    drawFrame(ctx, images[f], width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    const indices = mapFrame(data, pixelCount, flatPalette);
    const blocks = lzwSubBlocks(indices, 8);

    // Graphic control extension: disposal 1 (keep), delay, no transparency.
    out.push(0x21, 0xf9, 0x04, 0x04, delayCs & 0xff, (delayCs >> 8) & 0xff, 0x00, 0x00);
    // Image descriptor: full canvas, no local colour table.
    out.push(0x2c);
    push16(0);
    push16(0);
    push16(width);
    push16(height);
    out.push(0x00);
    out.push(8); // LZW minimum code size
    for (let i = 0; i < blocks.length; i++) out.push(blocks[i]);
    await tick();
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}
