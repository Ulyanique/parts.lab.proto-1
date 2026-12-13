import { build } from './kernel';
self.onmessage = async () => {
  try {
    const geo = await build();
    const position = new Float32Array(geo.getAttribute('position').array);
    const normal = new Float32Array(geo.getAttribute('normal').array);
    const index = new Uint32Array(geo.getIndex().array);
    geo.dispose();
    self.postMessage({ position, normal, index }, [position.buffer, normal.buffer, index.buffer]);
  } catch (error) { self.postMessage({ error: String(error) }); }
};
