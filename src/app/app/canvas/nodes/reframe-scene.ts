import {
  DepthTexture, Mesh, MeshBasicMaterial, NearestFilter, NoBlending, OrthographicCamera, PlaneGeometry,
  Raycaster, Scene, ShaderMaterial, SRGBColorSpace, Texture, Vector2, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { cameraV1Schema, type CameraV1 } from '@/service/canvas/core/depth-reframe';
import { buildMesh, makeCamera, preset } from './reframe-camera';

export interface ReframeScene {
  readonly width: number;
  readonly height: number;
  readonly hasHoles: boolean;
  render(camera: CameraV1): void;
  pickPivot(u: number, v: number): Pick<CameraV1, 'pivotU' | 'pivotV'> | null;
  exportPng(camera: CameraV1): Promise<Blob>;
  dispose(): void;
}

function fit(width: number, height: number, limit: number) {
  const scale = Math.min(1, limit / Math.max(width, height));
  return [Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale))] as const;
}

function readDepth(bitmap: ImageBitmap, w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Depth readback unavailable');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bitmap, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = new Uint8Array(w * h);
  let varied = false;
  for (let i = 0; i < gray.length; i++) {
    const j = i * 4;
    if (data[j] !== data[j + 1] || data[j] !== data[j + 2] || data[j + 3] !== 255) {
      throw Error('Expected opaque grayscale depth');
    }
    gray[i] = data[j];
    if (gray[i] !== gray[0]) varied = true;
  }
  if (!varied) throw Error('No depth variation');
  return gray;
}

// Only bridge short gaps bounded on both sides. Larger Z is the background.
const fragmentShader = `
  uniform sampler2D original;
  uniform bool identity;
  uniform sampler2D image;
  uniform sampler2D depths;
  uniform int radius;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    ivec2 size = textureSize(image, 0);
    gl_FragColor = texelFetch(image, p, 0);
    if (identity) {
      vec2 uv = gl_FragCoord.xy / vec2(size);
      gl_FragColor = texture(original, vec2(uv.x, 1. - uv.y));
    } else if (texelFetch(depths, p, 0).r == 1.) {
      for (int axis = 0; axis < 2; ++axis) {
        ivec2 stepDir = axis == 0 ? ivec2(1,0) : ivec2(0,1);
        ivec2 a = p, b = p;
        for (int i = 0; i < radius; ++i) {
          if (texelFetch(depths,a,0).r == 1.) a = max(ivec2(0),a-stepDir);
          if (texelFetch(depths,b,0).r == 1.) b = min(size-1,b+stepDir);
        }
        float za = texelFetch(depths,a,0).r, zb = texelFetch(depths,b,0).r;
        if (max(za,zb) < 1.) {
          gl_FragColor = texelFetch(image, za > zb ? a : b, 0);
          break;
        }
      }
    }
    #include <colorspace_fragment>
  }`;

// The scene takes ownership of both bitmaps, including initialization failures.
export function createScene(canvas: HTMLCanvasElement, original: ImageBitmap, depth: ImageBitmap): ReframeScene {
  const cleanup: (() => void)[] = [() => original.close(), () => depth.close()];
  const dispose = () => { while (cleanup.length) cleanup.pop()!(); };
  try {
    const { width, height } = original;
    if (width < 2 || height < 2 || width !== depth.width || height !== depth.height) {
      throw Error('Depth dimensions must match');
    }
    const [w, h] = fit(width, height, 512);
    const gray = readDepth(depth, w, h);
    const renderer = new WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: false });
    const gl = renderer.getContext();
    cleanup.push(() => {
      renderer.dispose();
      if (!gl.isContextLost()) renderer.forceContextLoss();
    });
    const limit = Math.min(4096, renderer.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    const [outW, outH] = fit(width, height, limit);
    const [pw, ph] = fit(outW, outH, 1024);
    renderer.setSize(pw, ph, false);
    const texture = new Texture(original);
    texture.colorSpace = SRGBColorSpace;
    texture.flipY = false;
    texture.needsUpdate = true;
    // Keep straight alpha for both the post pass and PNG; blending here darkens translucent pixels.
    const material = new MeshBasicMaterial({ map: texture, transparent: true, blending: NoBlending });
    const mesh = new Mesh(buildMesh(gray, w, h, 0, width / height), material);
    const world = new Scene();
    world.add(mesh);
    cleanup.push(() => { mesh.geometry.dispose(); material.dispose(); texture.dispose(); });
    const buffer = new WebGLRenderTarget(pw, ph, { depthTexture: new DepthTexture(pw, ph),
      colorSpace: SRGBColorSpace, minFilter: NearestFilter, magFilter: NearestFilter });
    const post = new ShaderMaterial({
      uniforms: {
        original: { value: texture }, identity: { value: false },
        image: { value: buffer.texture }, depths: { value: buffer.depthTexture }, radius: { value: 1 },
      },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), post);
    const screen = new OrthographicCamera();
    cleanup.push(() => { buffer.dispose(); quad.geometry.dispose(); post.dispose(); });
    let strength = 0;
    let view: ReturnType<typeof makeCamera> | undefined;
    let hasHoles = false;
    const pixels = new Uint8Array(pw * ph * 4);
    const originalLens = makeCamera(preset('Original'), width / height, 0);
    function check() {
      if (!cleanup.length || gl.isContextLost()) throw Error('WebGL context unavailable');
    }
    function draw(camera: CameraV1, target: WebGLRenderTarget | null) {
      check();
      const c = cameraV1Schema.parse(camera);
      const x = Math.round(c.pivotU * (w - 1)), y = Math.round(c.pivotV * (h - 1));
      const lens = makeCamera(c, width / height, gray[y * w + x]);
      if (strength !== c.strength) {
        mesh.geometry.dispose();
        mesh.geometry = buildMesh(gray, w, h, c.strength, width / height);
        strength = c.strength;
      }
      const rw = target?.width ?? pw, rh = target?.height ?? ph;
      // No disocclusion at the baseline: preserve exact source pixels across mesh cuts.
      post.uniforms.identity.value = lens.fov === originalLens.fov && lens.matrixWorld.equals(originalLens.matrixWorld);
      buffer.setSize(rw, rh);
      post.uniforms.radius.value = Math.ceil(Math.max(rw / w, rh / h)) + 1;
      renderer.setRenderTarget(buffer);
      renderer.render(world, lens);
      renderer.setRenderTarget(target);
      renderer.render(quad, screen);
      check();
      return lens;
    }
    return {
      width: outW, height: outH,
      get hasHoles() { return hasHoles; },
      render(camera) {
        view = draw(camera, null);
        gl.readPixels(0, 0, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        hasHoles = false;
        for (let i = 3; i < pixels.length; i += 4) {
          if (!pixels[i]) { hasHoles = true; break; }
        }
      },
      pickPivot(u, v) {
        if (!view) return null;
        const ray = new Raycaster();
        ray.setFromCamera(new Vector2(u * 2 - 1, 1 - v * 2), view);
        const uv = ray.intersectObject(mesh)[0]?.uv;
        return uv ? { pivotU: uv.x, pivotV: uv.y } : null;
      },
      async exportPng(camera) {
        const target = new WebGLRenderTarget(outW, outH, { colorSpace: SRGBColorSpace, depthBuffer: false });
        try {
          draw(camera, target);
          const data = new Uint8Array(outW * outH * 4);
          renderer.readRenderTargetPixels(target, 0, 0, outW, outH, data);
          check();
          const output = document.createElement('canvas');
          output.width = outW;
          output.height = outH;
          const ctx = output.getContext('2d');
          if (!ctx) throw Error('PNG canvas unavailable');
          // WebGL row zero is the bottom of the image.
          const image = ctx.createImageData(outW, outH);
          const stride = outW * 4;
          for (let y = 0; y < outH; y++) {
            image.data.set(data.subarray(y * stride, (y + 1) * stride), (outH - y - 1) * stride);
          }
          ctx.putImageData(image, 0, 0);
          return new Promise<Blob>((resolve, reject) => output.toBlob(blob => {
            if (blob && cleanup.length && !gl.isContextLost()) resolve(blob);
            else reject(Error('PNG export failed'));
          }, 'image/png'));
        } finally {
          renderer.setRenderTarget(null);
          target.dispose();
        }
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
