// รัน YOLO11-pose ในเบราว์เซอร์ด้วย onnxruntime-web (ไม่ต้องมีเซิร์ฟเวอร์)
//
// ขั้นตอนต่อหนึ่งเฟรม (ตีกรอบคนก่อน แล้วตรวจท่าจากในกรอบ):
//   1) "ตัวหาคน"  : โมเดลเล็ก ดูทั้งภาพ -> ได้กรอบคน (ทำทุก ๆ FINDER_EVERY เฟรม หรือเมื่อตามคนไม่เจอ)
//   2) "ตัวตรวจท่า": ตัดภาพเฉพาะในกรอบ (เผื่อขอบ) แล้วตรวจจุดข้อต่อ 17 จุดจากภาพที่ตัด
//   เฟรมที่ไม่ได้หาคนใหม่ จะใช้กรอบจากเฟรมก่อนหน้า (ติดตามคน) จึงรันโมเดลเพียงรอบเดียวต่อเฟรม
import * as ort from "../vendor/ort.wasm.min.mjs";

ort.env.wasm.wasmPaths = new URL("../vendor/", import.meta.url).href;
// หลายเธรดใช้ได้เมื่อเซิร์ฟเวอร์ส่ง header COOP/COEP (crossOriginIsolated) ไม่งั้นใช้ 1 เธรด
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;

const MIN_PERSON_SCORE = 0.25;   // คะแนนคนขั้นต่ำ
const TRACK_MIN_SCORE = 0.45;    // ตามคนด้วยกรอบเดิม: ถ้าคะแนนต่ำกว่านี้ให้หาคนใหม่ทั้งภาพ
const CROP_MARGIN = 0.2;         // เผื่อขอบกรอบคนด้านละ 20% ตอนหาคนใหม่
const TRACK_MARGIN = 0.35;       // เผื่อขอบมากขึ้นตอนตามคน เพราะคนขยับระหว่างเฟรม
const FINDER_EVERY = 10;         // หาคนใหม่ทั้งภาพทุกกี่เฟรม (กันกรอบหลุดตามคน)
const MIN_VISIBLE_JOINTS = 10;   // ต้องเห็นจุดข้อต่ออย่างน้อยกี่จุด (จาก 17) จึงเชื่อกรอบที่ตามมา
const BOX_SHRINK_LIMIT = 0.55;   // กรอบใหม่เล็กกว่ากรอบเดิมเกินนี้ = ตามหลุด ให้หาคนใหม่
const BOX_GROW_LIMIT = 1.8;      // กรอบใหม่ใหญ่กว่ากรอบเดิมเกินนี้ = ตามหลุด ให้หาคนใหม่
const KEY_JOINTS = [5, 6, 11, 12, 13, 14, 15, 16];

/** โมเดลหนึ่งตัว + แคนวาสสำหรับเตรียมภาพ */
class Net {
  constructor(session, size) {
    this.session = session;
    this.size = size;
    this.input = session.inputNames[0];
    this.canvas = new OffscreenCanvas(size, size);
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
  }

  static async create(url, size) {
    return new Net(await ort.InferenceSession.create(url, { executionProviders: ["wasm"] }), size);
  }

  /** วางส่วนของภาพ crop = [x, y, กว้าง, สูง] ลงกรอบสี่เหลี่ยมจัตุรัส (letterbox) คืน tensor [1,3,S,S] */
  #preprocess(source, [cx, cy, w, h]) {
    const S = this.size, scale = Math.min(S / w, S / h);
    const nw = w * scale, nh = h * scale, padX = (S - nw) / 2, padY = (S - nh) / 2;
    this.ctx.fillStyle = "rgb(114,114,114)";
    this.ctx.fillRect(0, 0, S, S);
    this.ctx.drawImage(source, cx, cy, w, h, padX, padY, nw, nh);   // crop ที่ยื่นเลยขอบภาพจะถูกเติมสีเทา
    const rgba = this.ctx.getImageData(0, 0, S, S).data;
    const plane = S * S, data = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      data[i] = rgba[i * 4] / 255;
      data[plane + i] = rgba[i * 4 + 1] / 255;
      data[2 * plane + i] = rgba[i * 4 + 2] / 255;
    }
    return { tensor: new ort.Tensor("float32", data, [1, 3, S, S]), scale, padX, padY };
  }

  /** รันหนึ่งรอบบน crop คืน { kp, box:[กลางx, กลางy, กว้าง, สูง], score } ในพิกัดภาพต้นฉบับ หรือ null */
  async run(source, crop) {
    const { tensor, scale, padX, padY } = this.#preprocess(source, crop);
    const output = (await this.session.run({ [this.input]: tensor }))[this.session.outputNames[0]];
    const out = output.data, n = output.dims[2];            // รูปแบบ [1, 56, n]: 4 กล่อง + 1 คะแนน + 17x3 จุด
    let best = -1, bestScore = MIN_PERSON_SCORE;
    for (let i = 0; i < n; i++) if (out[4 * n + i] > bestScore) { bestScore = out[4 * n + i]; best = i; }
    if (best < 0) return null;
    const X = (v) => (v - padX) / scale + crop[0], Y = (v) => (v - padY) / scale + crop[1];
    const kp = [];
    for (let k = 0; k < 17; k++) kp.push([X(out[(5 + k * 3) * n + best]), Y(out[(6 + k * 3) * n + best]), out[(7 + k * 3) * n + best]]);
    const box = [X(out[best]), Y(out[n + best]), out[2 * n + best] / scale, out[3 * n + best] / scale];
    return { kp, box, score: bestScore };
  }
}

/** ขยายกรอบคนออกด้านละ margin (ไม่หนีบกับขอบภาพ) เป็น crop [x, y, กว้าง, สูง] */
const expand = ([bx, by, bw, bh], margin) => {
  const w = bw * (1 + 2 * margin), h = bh * (1 + 2 * margin);
  return [bx - w / 2, by - h / 2, w, h];
};

export class PoseDetector {
  constructor(finder, pose) {
    this.finder = finder;     // ตัวหาคน (โมเดลเล็ก)
    this.pose = pose;         // ตัวตรวจท่า (อาจเป็นโมเดลเดียวกับตัวหาคนก็ได้)
    this.box = null;          // กรอบคนล่าสุด ใช้ตามคนในเฟรมถัดไป
    this.sinceFind = 0;
  }

  /** finder/pose = { url, size } ถ้าเป็นไฟล์เดียวกันจะโหลดเพียงครั้งเดียว */
  static async create(finder, pose) {
    const a = await Net.create(finder.url, finder.size);
    const b = pose.url === finder.url && pose.size === finder.size ? a : await Net.create(pose.url, pose.size);
    return new PoseDetector(a, b);
  }

  /** เริ่มวิดีโอ/กล้องใหม่ ให้หาคนใหม่ทั้งภาพ */
  reset() { this.box = null; this.sinceFind = 0; }

  /** คืน array 17 จุด [x, y, conf] ในพิกัดภาพต้นฉบับ แนบกรอบคนไว้ที่ .box หรือ null ถ้าไม่เจอคน */
  async detect(source, w, h) {
    // ตามคนด้วยกรอบเดิม (รอบเดียว) ถ้ายังเชื่อถือได้
    if (this.box && this.sinceFind < FINDER_EVERY) {
      const r = await this.pose.run(source, expand(this.box, TRACK_MARGIN));
      if (r && this.#trackable(r)) { this.sinceFind++; return this.#finish(r); }
    }
    // หาคนใหม่ทั้งภาพ แล้วตรวจท่าในกรอบ
    const first = await this.finder.run(source, [0, 0, w, h]);
    this.sinceFind = 0;
    if (!first) { this.box = null; return null; }
    let best = first;
    const second = await this.pose.run(source, expand(first.box, CROP_MARGIN));
    if (second && quality(second) >= quality(first) - 0.1) best = second;
    return this.#finish(best);
  }

  /** ผลตามคนเชื่อถือได้ไหม: คะแนนพอ เห็นจุดข้อต่อมากพอ และกรอบไม่หดหรือขยายผิดปกติ (กันกรอบหดจนเห็นแค่ครึ่งตัวแล้วตามผิดไปเรื่อยๆ) */
  #trackable(r) {
    if (r.score < TRACK_MIN_SCORE) return false;
    if (r.kp.filter((p) => p[2] >= 0.3).length < MIN_VISIBLE_JOINTS) return false;
    const prev = this.box[2] * this.box[3], cur = r.box[2] * r.box[3];
    return cur >= prev * BOX_SHRINK_LIMIT && cur <= prev * BOX_GROW_LIMIT;
  }

  /** กรอบถัดไป = รวมกรอบที่โมเดลให้ กับขอบเขตของจุดข้อต่อที่เห็นชัด เพื่อให้ครอบทั้งตัวแม้โมเดลตีกรอบเล็กเกินไป */
  #finish(r) {
    const vis = r.kp.filter((p) => p[2] >= 0.3);
    let [cx, cy, bw, bh] = r.box;
    if (vis.length >= MIN_VISIBLE_JOINTS) {
      const xs = vis.map((p) => p[0]), ys = vis.map((p) => p[1]);
      const x0 = Math.min(cx - bw / 2, Math.min(...xs)), x1 = Math.max(cx + bw / 2, Math.max(...xs));
      const y0 = Math.min(cy - bh / 2, Math.min(...ys)), y1 = Math.max(cy + bh / 2, Math.max(...ys));
      cx = (x0 + x1) / 2; cy = (y0 + y1) / 2; bw = x1 - x0; bh = y1 - y0;
    }
    this.box = [cx, cy, bw, bh];
    r.kp.box = this.box;
    return r.kp;
  }
}

/** คุณภาพผลตรวจ = คะแนนคน + ความมั่นใจเฉลี่ยของจุดข้อต่อหลัก */
function quality(r) {
  return r.score + KEY_JOINTS.reduce((a, i) => a + r.kp[i][2], 0) / KEY_JOINTS.length;
}
