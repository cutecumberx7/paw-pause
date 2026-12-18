import { processCutoutRgba, type CutoutProcessOptions } from "./petCutout";

interface WorkerRequest {
  jobId: number;
  rgba: ArrayBuffer;
  width: number;
  height: number;
  options: CutoutProcessOptions;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { jobId, rgba, width, height, options } = event.data;
  const input = new Uint8ClampedArray(rgba);
  const result = processCutoutRgba(input, width, height, options);

  if (result.ok && result.rgba) {
    const transferBuf = result.rgba.buffer;
    self.postMessage({ jobId, result }, { transfer: [transferBuf] });
  } else {
    self.postMessage({ jobId, result });
  }
};
