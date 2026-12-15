// JPEG encoding off the main thread (works for any size, even on iPhone).
import { encode } from '../vendor/jpeg/jpeg.mjs';

self.onmessage = (e) => {
  const { id, data, width, height, quality } = e.data;
  try {
    const out = encode({ data, width, height }, quality);
    const bytes = out.data instanceof Uint8Array ? out.data : new Uint8Array(out.data);
    self.postMessage({ id, bytes }, [bytes.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
