// Access to the passthrough camera through getUserMedia, and frame counting.
//
// Inside an immersive session the browser may stop "painting" the page, which
// freezes <video>.requestVideoFrameCallback. So, when MediaStreamTrackProcessor
// exists, frames are read straight from the track.

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.frame = null; // last VideoFrame (only with MediaStreamTrackProcessor)
    this.frames = 0;
    this.lastFrameAt = 0;
    this.method = 'nenhum';
    this.times = [];
    this.generation = 0;
  }

  static async list() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  }

  // The names reported on the Quest are "camera 1/2, facing back"; the avatar one is front-facing.
  static pickPassthrough(devices) {
    return devices.find((d) => /back|environment|traseira/i.test(d.label)) || null;
  }

  async open({ deviceId, width, height }) {
    this.close();
    const video = { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 60 } };
    if (deviceId) video.deviceId = { exact: deviceId };
    else video.facingMode = { ideal: 'environment' };
    this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.#countFrames();
  }

  close() {
    this.generation++;
    this.reader?.cancel().catch(() => {});
    this.reader = null;
    this.processorTrack?.stop();
    this.processorTrack = null;
    this.frame?.close();
    this.frame = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.times = [];
    this.frames = 0;
    this.lastFrameAt = 0;
  }

  get track() { return this.stream?.getVideoTracks()[0] ?? null; }

  // Source for drawImage, or null if there is no image yet.
  get source() {
    if (this.frame) return this.frame;
    return this.video.readyState >= 2 ? this.video : null;
  }

  get width() { return this.frame?.displayWidth ?? this.video.videoWidth; }
  get height() { return this.frame?.displayHeight ?? this.video.videoHeight; }

  // Frames per second measured over the last 2 s.
  get fps() {
    const now = performance.now();
    while (this.times.length && now - this.times[0] > 2000) this.times.shift();
    if (this.times.length < 2) return 0;
    return (this.times.length - 1) * 1000 / (now - this.times[0]);
  }

  #tick() {
    this.frames++;
    this.lastFrameAt = performance.now();
    this.times.push(this.lastFrameAt);
  }

  async #countFrames() {
    const generation = this.generation;
    if ('MediaStreamTrackProcessor' in window) {
      this.method = 'MediaStreamTrackProcessor';
      this.processorTrack = this.track.clone();
      const processor = new MediaStreamTrackProcessor({ track: this.processorTrack });
      const reader = this.reader = processor.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (generation !== this.generation) { value.close(); break; }
          this.frame?.close();
          this.frame = value;
          this.#tick();
        }
      } catch (error) {
        console.warn('Leitura de quadros interrompida', error);
      }
    } else if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
      this.method = 'requestVideoFrameCallback (pode parar dentro do AR)';
      const next = () => {
        if (generation !== this.generation) return;
        this.#tick();
        this.video.requestVideoFrameCallback(next);
      };
      this.video.requestVideoFrameCallback(next);
    } else {
      this.method = 'indisponível';
    }
  }
}
