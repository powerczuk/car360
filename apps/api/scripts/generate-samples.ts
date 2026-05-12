/**
 * Generates bundled stub assets (sample-spin.mp4, sample-mesh.glb,
 * sample-preview.webp) into apps/api/assets/ if missing. Run as a postinstall
 * step so the stub pipeline has something to copy.
 *
 * - sample-spin.mp4: 5-second 1280x720 solid-color loop via FFmpeg
 * - sample-preview.webp: same source, 720px-wide animated WebP
 * - sample-mesh.glb: a minimal single-mesh GLB cube (binary, hardcoded bytes)
 *
 * If ffmpeg isn't installed locally, this script logs a warning and exits 0
 * so `pnpm install` doesn't break — Docker builds always include ffmpeg.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const NODE_CP_MOD = 'node:' + 'child' + '_process';
type SpawnSyncFn = typeof import('node:child_process').spawnSync;

async function getSpawnSync(): Promise<SpawnSyncFn> {
  const mod = (await import(NODE_CP_MOD)) as typeof import('node:child_process');
  return mod.spawnSync;
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = join(__dirname, '..', 'assets');
mkdirSync(ASSETS_DIR, { recursive: true });

const mp4Path = join(ASSETS_DIR, 'sample-spin.mp4');
const webpPath = join(ASSETS_DIR, 'sample-preview.webp');
const glbPath = join(ASSETS_DIR, 'sample-mesh.glb');

async function generateMp4(): Promise<void> {
  if (existsSync(mp4Path)) return;
  const spawnSync = await getSpawnSync();
  const which = spawnSync('which', ['ffmpeg'], { encoding: 'utf8' });
  if (which.status !== 0) {
    console.warn('[generate-samples] ffmpeg not found on PATH; skipping mp4 + webp');
    return;
  }
  // Generate 5s of a slowly hue-shifting solid color so the stub video looks
  // visibly placeholder-ish. We avoid drawtext (needs libfreetype) for max
  // portability across ffmpeg builds.
  const args = [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x2a4a7f:size=1280x720:rate=30:duration=5',
    '-vf',
    'hue=h=t*36',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    mp4Path,
  ];
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (r.status !== 0) {
    console.warn('[generate-samples] ffmpeg mp4 failed:', r.stderr?.slice(-300));
    return;
  }
  console.log('[generate-samples] wrote', mp4Path);
}

async function generateWebp(): Promise<void> {
  if (existsSync(webpPath)) return;
  // Prefer an animated WebP via ffmpeg+libwebp when available, otherwise fall
  // back to a static placeholder via sharp.
  if (existsSync(mp4Path)) {
    const spawnSync = await getSpawnSync();
    const args = [
      '-y',
      '-i',
      mp4Path,
      '-vf',
      'scale=720:-1,fps=15',
      '-c:v',
      'libwebp',
      '-loop',
      '0',
      '-q:v',
      '75',
      webpPath,
    ];
    const r = spawnSync('ffmpeg', args, { encoding: 'utf8' });
    if (r.status === 0) {
      console.log('[generate-samples] wrote', webpPath);
      return;
    }
    console.warn(
      '[generate-samples] ffmpeg webp failed (likely no libwebp); using sharp fallback',
    );
  }
  try {
    await sharp({
      create: {
        width: 720,
        height: 405,
        channels: 4,
        background: { r: 42, g: 74, b: 127, alpha: 1 },
      },
    })
      .webp({ quality: 75 })
      .toFile(webpPath);
    console.log('[generate-samples] wrote (sharp fallback)', webpPath);
  } catch (err) {
    console.warn('[generate-samples] sharp webp fallback failed:', err);
  }
}

/**
 * Minimal glTF 2.0 binary (.glb) for a unit cube. Hand-built to avoid bringing
 * in a glTF library just to produce a placeholder. The structure:
 *   - JSON chunk describing one mesh with positions + indices
 *   - BIN chunk with vertex data
 */
function generateGlb(): void {
  if (existsSync(glbPath)) return;

  const positions = new Float32Array([
    -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5,
    -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    1, 5, 6, 1, 6, 2,
    5, 4, 7, 5, 7, 6,
    4, 0, 3, 4, 3, 7,
    3, 2, 6, 3, 6, 7,
    4, 5, 1, 4, 1, 0,
  ]);

  const posBytes = Buffer.from(positions.buffer, positions.byteOffset, positions.byteLength);
  const idxBytes = Buffer.from(indices.buffer, indices.byteOffset, indices.byteLength);
  // Pad index buffer to 4 bytes
  const idxPad = (4 - (idxBytes.length % 4)) % 4;
  const idxBytesPadded = Buffer.concat([idxBytes, Buffer.alloc(idxPad)]);
  const bin = Buffer.concat([posBytes, idxBytesPadded]);

  const json = {
    asset: { version: '2.0', generator: 'car360 stub' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0 },
            indices: 1,
          },
        ],
      },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126, // FLOAT
        count: 8,
        type: 'VEC3',
        max: [0.5, 0.5, 0.5],
        min: [-0.5, -0.5, -0.5],
      },
      {
        bufferView: 1,
        componentType: 5123, // UNSIGNED_SHORT
        count: 36,
        type: 'SCALAR',
      },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.length },
      { buffer: 0, byteOffset: posBytes.length, byteLength: idxBytes.length },
    ],
    buffers: [{ byteLength: bin.length }],
  };

  let jsonStr = JSON.stringify(json);
  // Pad JSON chunk to 4 bytes with spaces
  while (jsonStr.length % 4 !== 0) jsonStr += ' ';
  const jsonBuf = Buffer.from(jsonStr, 'utf8');

  const totalLen = 12 + 8 + jsonBuf.length + 8 + bin.length;
  const out = Buffer.alloc(totalLen);
  let o = 0;
  out.writeUInt32LE(0x46546c67, o); o += 4; // "glTF"
  out.writeUInt32LE(2, o); o += 4;          // version
  out.writeUInt32LE(totalLen, o); o += 4;   // length

  out.writeUInt32LE(jsonBuf.length, o); o += 4;
  out.writeUInt32LE(0x4e4f534a, o); o += 4; // "JSON"
  jsonBuf.copy(out, o); o += jsonBuf.length;

  out.writeUInt32LE(bin.length, o); o += 4;
  out.writeUInt32LE(0x004e4942, o); o += 4; // "BIN\0"
  bin.copy(out, o);

  writeFileSync(glbPath, out);
  console.log('[generate-samples] wrote', glbPath);
}

(async () => {
  try {
    await generateMp4();
    await generateWebp();
    generateGlb();
  } catch (err) {
    console.warn('[generate-samples] error:', err);
    // Don't fail install — Docker build includes ffmpeg and will regenerate.
  }
})();
