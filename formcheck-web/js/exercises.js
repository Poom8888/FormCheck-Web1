// ท่าต้นแบบจาก dataset: โหลด และเทียบท่าของผู้ใช้กับท่าต้นแบบ (เหมือน exercises.py)
import { STICKY_BONUS } from "./config.js";

// ---- ตัวช่วยตัดสินจากท่าทางร่างกายจริง: มุมเข่าและความเอียงของลำตัว (ใช้คู่กับการเทียบเวกเตอร์)
// เช่น คนยืนเข่างอ ย่อตัว ไม่ควรถูกเดาว่าเป็นท่ายืนตรงอย่าง tricep pushdown
const PRIOR_LAMBDA = 0.01, PRIOR_CAP = 25, PRIOR_MIN_STD = 12;
const priorStats = new Map();                            // ชื่อท่า -> { mean:[เข่า, เอียง], std:[...] }

const ang = (a, b, c) => {
  const d = Math.abs((Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(a[1] - b[1], a[0] - b[0])) * 180 / Math.PI);
  return d > 180 ? 360 - d : d;
};
/** ดึง [มุมเข่าที่งอสุด, ความเอียงลำตัว 0=ตั้งตรง 90=แนวนอน] จาก 34 พิกัดแรกของเวกเตอร์ */
function posture(v) {
  const p = (i) => [v[2 * i], v[2 * i + 1]];
  const knee = Math.min(ang(p(11), p(13), p(15)), ang(p(12), p(14), p(16)));
  const dx = (v[10] + v[12]) / 2 - (v[22] + v[24]) / 2, dy = (v[11] + v[13]) / 2 - (v[23] + v[25]) / 2;
  return [knee, Math.atan2(Math.abs(dx), Math.abs(dy) + 1e-9) * 180 / Math.PI];
}
function buildPrior(db) {
  for (const [name, vs] of Object.entries(db)) {
    const f = vs.map(posture), n = f.length, mean = [0, 1].map((k) => f.reduce((a, x) => a + x[k], 0) / n);
    const std = [0, 1].map((k) => Math.max(Math.sqrt(f.reduce((a, x) => a + (x[k] - mean[k]) ** 2, 0) / n), PRIOR_MIN_STD));
    priorStats.set(name, { mean, std });
  }
}
const priorPenalty = (name, userVec) => {
  const s = priorStats.get(name); if (!s) return 0;
  const f = posture(userVec);
  return PRIOR_LAMBDA * [0, 1].reduce((a, k) => a + Math.min(((f[k] - s.mean[k]) / s.std[k]) ** 2, PRIOR_CAP), 0);
};

/** โหลดท่าต้นแบบ { ชื่อท่า: [เวกเตอร์ 42 ค่า, ...] } จาก data/reference.json */
export async function loadReference(url = "data/reference.json") {
  const raw = await (await fetch(url)).json();
  const db = {};
  for (const [name, vectors] of Object.entries(raw)) {
    const vs = vectors.map((v) => Float32Array.from(v));
    db[name] = [...vs, ...vs.map(mirror)];        // เพิ่มภาพสะท้อนซ้าย-ขวา: ผู้ใช้หันซ้ายหรือขวาก็เทียบได้
  }
  buildPrior(db);
  return db;
}

/** สลับซ้าย-ขวาของเวกเตอร์ 42 ค่า (34 พิกัด + 8 มุม): กลับแกน x และสลับคู่ L/R */
function mirror(v) {
  const o = Float32Array.from(v);
  for (let k = 0; k < 17; k++) o[2 * k] = -v[2 * k];
  for (let k = 1; k < 17; k += 2) {                              // จุดซ้าย/ขวา: 1-2, 3-4, ... 15-16
    [o[2 * k], o[2 * (k + 1)]] = [o[2 * (k + 1)], o[2 * k]];
    [o[2 * k + 1], o[2 * (k + 1) + 1]] = [o[2 * (k + 1) + 1], o[2 * k + 1]];
  }
  for (let i = 34; i < 42; i += 2) [o[i], o[i + 1]] = [o[i + 1], o[i]];   // มุม: lEl/rEl, lSh/rSh, lHip/rHip, lKn/rKn
  return o;
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** ความเหมือน = ค่าเฉลี่ยของ 3 เวกเตอร์ต้นแบบที่ใกล้ที่สุด (0-1) */
export function similarity(vectors, userVec) {
  const top = [-2, -2, -2];                       // เก็บ 3 ค่าสูงสุด
  for (const v of vectors) {
    const s = dot(v, userVec);
    if (s > top[0]) { top[0] = s; top.sort((a, b) => a - b); }
  }
  const found = top.filter((x) => x > -2);
  return found.reduce((a, b) => a + b, 0) / found.length;
}

const MOTION_MIN_ROM = 25;      // ข้อต่อที่ขยับมากสุดต้องช่วงขยับ (ROM) อย่างน้อยกี่องศา จึงเริ่มใช้ตัดสิน
const MOTION_MIN_SHARE = 0.4;   // ข้อต่อหลักของท่า ต้องขยับอย่างน้อยกี่เท่าของข้อที่ขยับมากสุด
const MOTION_PENALTY = 0.08;

/** กลุ่มข้อต่อหลักของท่า ดูจากชื่อ (null = ไม่แน่ใจ ไม่ใช้ตัดสิน) */
function mainJoint(name) {
  const n = name.toLowerCase(), has = (ws) => ws.some((w) => n.includes(w));
  if (has(["squat", "lunge", "leg extension", "leg raise"])) return "knee";
  if (has(["deadlift", "row"])) return "hip";
  if (has(["push up", "curl", "press", "dip", "pull", "pushdown"])) return "elbow";
  return null;
}

/** ดูการเคลื่อนไหวหลายเฟรม: ถ้าข้อต่อหลักของท่านั้นแทบไม่ขยับ ทั้งที่ข้ออื่นขยับมาก = ไม่น่าใช่ท่านี้ */
function motionPenalty(name, rom) {
  if (!rom) return 0;
  const joint = mainJoint(name), top = Math.max(rom.knee, rom.hip, rom.elbow);
  if (!joint || top < MOTION_MIN_ROM) return 0;
  return rom[joint] < MOTION_MIN_SHARE * top ? MOTION_PENALTY : 0;
}

/** หาท่าที่เหมือนที่สุด (ให้โบนัสท่าปัจจุบัน กันท่าสลับไปมา) rom = ช่วงขยับของข้อต่อในช่วงเวลาที่ผ่านมา */
export function bestMatch(db, userVec, current = null, rom = null) {
  let bestName = "Unknown Movement", bestScore = 0;
  for (const [name, vectors] of Object.entries(db)) {
    const score = similarity(vectors, userVec) - priorPenalty(name, userVec) - motionPenalty(name, rom) + (name === current ? STICKY_BONUS : 0);
    if (score > bestScore) { bestName = name; bestScore = score; }
  }
  return [bestName, bestScore];
}

/**
 * จัดกลุ่มท่าด้วยท่าทางร่างกายและการเคลื่อนไหวหลายเฟรม (แม่นกว่าเทียบรูปร่างจากภาพนิ่งเฟรมเดียว)
 *   - คนนอนแนวนอน (กรอบคนกว้างกว่าสูง): ศอกขยับ = วิดพื้น, ไม่ขยับ = แพลงก์
 *   - คนยืนตัวตรง: เข่าขยับเด่นกว่าศอก = สควอต
 * win = [{ angles:{knee,hip,elbow}, wide:boolean }] ย้อนหลังหลายเฟรม คืนชื่อท่าหรือ null (ไม่แน่ใจ ให้ใช้การเทียบรูปร่างแทน)
 */
export function ruleClassify(win, db, minFrames = 8) {
  if (win.length < minFrames) return null;
  const rom = (j) => Math.max(...win.map((f) => f.angles[j])) - Math.min(...win.map((f) => f.angles[j]));
  const prone = win.filter((f) => f.wide).length > win.length / 2;
  let name = null;
  if (prone) name = rom("elbow") >= 20 ? "push up" : "plank";
  else if (rom("knee") >= 18 && rom("knee") >= 0.7 * rom("elbow")) name = "squat";
  return name && name in db ? name : null;
}

/** ท่านี้ควรดูข้อต่อไหนเป็นหลัก (เข่า / สะโพก / ศอก) โดยดูจากชื่อท่า */
export function jointGroup(exercise, angles) {
  const name = exercise.toLowerCase();
  const has = (words) => words.some((w) => name.includes(w));
  if (has(["squat", "lunge", "leg", "split", "step"])) return "knee";
  if (has(["deadlift", "row", "hinge", "good morning", "swing"])) return "hip";
  if (has(["push", "curl", "press", "dip", "pull", "chin", "extension"])) return "elbow";
  return Object.keys(angles).reduce((a, b) => (angles[a] <= angles[b] ? a : b));
}
