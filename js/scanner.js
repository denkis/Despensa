// Lector de códigos de barras con la cámara en vivo.
// Usa BarcodeDetector (nativo en Chrome/Android) y, si no existe (iPhone), ZXing.

const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"];

export class Scanner {
  constructor(video, onCode) {
    this.video = video;
    this.onCode = onCode;
    this.stream = null;
    this.running = false;
    this.paused = false;
    this.timer = 0;
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    this.detector = null;
    this.zx = null;
  }

  async start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw Object.assign(new Error("Este navegador no permite usar la cámara."), { code: "unsupported" });
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    this.video.srcObject = this.stream;
    this.video.setAttribute("playsinline", "true");
    this.video.muted = true;
    await this.video.play();
    this.#prepareDecoder();
    this.running = true;
    this.#loop();
  }

  #prepareDecoder() {
    if (this.detector || this.zx) return;
    if ("BarcodeDetector" in window) {
      try { this.detector = new window.BarcodeDetector({ formats: FORMATS }); return; } catch {}
    }
    const Z = window.ZXing;
    if (!Z) return;
    const hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
      Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E,
      Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.ITF,
    ]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.MultiFormatReader();
    reader.setHints(hints);
    this.zx = reader;
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; }

  async #decodeFrame() {
    const v = this.video;
    if (!v.videoWidth) return null;
    if (this.detector) {
      try {
        const r = await this.detector.detect(v);
        return r.length ? r[0].rawValue : null;
      } catch { return null; }
    }
    if (!this.zx) return null;
    const Z = window.ZXing;
    // Recorte central: el código casi siempre está en el centro y así decodifica más rápido.
    const sw = v.videoWidth * 0.9, sh = v.videoHeight * 0.5;
    const sx = (v.videoWidth - sw) / 2, sy = (v.videoHeight - sh) / 2;
    const scale = Math.min(1, 900 / sw);
    this.canvas.width = Math.round(sw * scale);
    this.canvas.height = Math.round(sh * scale);
    this.ctx.drawImage(v, sx, sy, sw, sh, 0, 0, this.canvas.width, this.canvas.height);
    try {
      const lum = new Z.HTMLCanvasElementLuminanceSource(this.canvas);
      const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(lum));
      return this.zx.decode(bmp).getText();
    } catch { return null; }
  }

  async #loop() {
    if (!this.running) return;
    if (!this.paused && !document.hidden) {
      const code = await this.#decodeFrame();
      if (code && this.running && !this.paused) this.onCode(code.trim());
    }
    if (this.running) this.timer = setTimeout(() => this.#loop(), this.detector ? 120 : 140);
  }

  // Linterna (solo en dispositivos que la ofrecen, normalmente Android)
  get canTorch() {
    const t = this.stream && this.stream.getVideoTracks()[0];
    try { return !!(t && t.getCapabilities && t.getCapabilities().torch); } catch { return false; }
  }
  async setTorch(on) {
    const t = this.stream && this.stream.getVideoTracks()[0];
    if (!t) return false;
    try { await t.applyConstraints({ advanced: [{ torch: !!on }] }); return true; } catch { return false; }
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
