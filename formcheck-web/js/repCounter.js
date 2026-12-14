// นับครั้ง (rep) และตัดสินว่าท่าถูกหรือผิด ทีละเฟรม (เหมือน rep_counter.py)
//
// วงจรของหนึ่งครั้ง (stage):
//   UP --(เริ่มพับข้อต่อ)--> ATTEMPT --(ลงลึกพอและฟอร์มดี)--> GOOD_DOWN
//   กลับขึ้นสุดแล้ว: GOOD_DOWN = ครั้งที่ถูก / ATTEMPT = ครั้งที่ผิด
import * as cfg from "./config.js";
import { bodyMetrics, extractFeatures, isStanding, isValid } from "./pose.js";
import { bestMatch, jointGroup, ruleClassify, similarity } from "./exercises.js";

export const STANDING = "Standing / Ready";
export const NO_PERSON = "No Person";
const UNKNOWN = "Unknown Movement";

/** ค่าสุดขีดที่เกิดระหว่างทำหนึ่งครั้ง (ใช้ตอนสรุปว่าผิดอย่างไร) */
const newTracker = () => ({
  score: 0, lr: 0, frames: 0,
  angle: { knee: 180, hip: 180, elbow: 180 },
  ratio: { knee: 2, hip: 2, elbow: 2 },
});

export class RepAnalyzer {
  /** locked = ชื่อท่าที่ผู้ใช้เลือกเอง (null = ให้ระบบเดาท่าอัตโนมัติ) */
  constructor(refDb, locked = null) {
    this.refDb = refDb;
    this.locked = locked;
    this.stage = "UP";
    this.current = STANDING;       // ท่าที่ล็อกอยู่
    this.active = null;            // ท่าล่าสุดที่นับ rep
    this.standCount = 0;
    this.votes = [];
    this.angleWin = [];            // มุมข้อต่อย้อนหลัง ใช้ดูว่าข้อไหนขยับมากสุด
    this.dt = 0.1;                 // เวลาเฉลี่ยระหว่างเฟรม (วินาที) ใช้ปรับค่าที่นับเป็นจำนวนเฟรมให้เป็นเวลาจริง
    this.lastT = null;
    this.tracker = newTracker();
    this.stats = {};
    for (const name of Object.keys(refDb)) this.stats[name] = { good: 0, bad: 0, scores: [], logs: [] };
  }

  // ------------------------------------------------------------ ภายนอกเรียกใช้
  /** ประมวลผลหนึ่งเฟรม คืนข้อมูลสำหรับแสดงผล (kp = null ถ้าไม่เจอคน) */
  step(kp, t) {
    if (this.lastT !== null && t > this.lastT) this.dt = 0.8 * this.dt + 0.2 * Math.min(t - this.lastT, 0.5);
    this.lastT = t;
    let status = "-", tone = "idle", match = 0, newRep = null;
    if (!kp) {
      if (!this.locked) this.current = NO_PERSON;
    } else if (isValid(kp, cfg.MIN_KEYPOINT_CONF)) {
      const metrics = bodyMetrics(kp);
      newRep = this.#finishRepIfBackUp(metrics, t);
      const wide = !!kp.box && kp.box[2] / kp.box[3] > cfg.PRONE_ASPECT;   // กรอบคนค่อนข้างแบน = นอน/วิดพื้น
      if (!wide && isStanding(kp)) [status, tone] = this.#onStanding();
      else [status, tone, match] = this.#onExercising(kp, metrics, wide);
    }
    return { exercise: this.current, status, tone, matchPct: Math.round(match * 10) / 10, newRep, ...this.counts() };
  }

  /** ค่าที่ตั้งไว้เป็นจำนวนเฟรมที่ 10 เฟรม/วินาที -> แปลงเป็นจำนวนเฟรมที่อัตราจริง (กล้อง/ข้ามเฟรมก็ได้ผลเท่ากัน) */
  #n(base, min = 2) { return Math.max(min, Math.round(base * 0.1 / this.dt)); }

  counts() {
    const s = this.stats[this.active];
    return { active: this.active, good: s ? s.good : 0, bad: s ? s.bad : 0 };
  }

  /** สรุปผลทุกท่าที่นับ rep ได้ */
  summary() {
    const out = {};
    for (const [name, s] of Object.entries(this.stats)) {
      if (s.good + s.bad === 0) continue;
      const avg = s.scores.length ? s.scores.reduce((a, b) => a + b, 0) / s.scores.length : 0;
      out[name] = { total_reps: s.good + s.bad, good_reps: s.good, bad_reps: s.bad,
                    avg_accuracy_pct: Math.round(avg * 10) / 10, rep_logs: s.logs };
    }
    return out;
  }

  // ------------------------------------------------------------ ภายใน
  #onStanding() {
    this.standCount += 1;
    if (this.standCount >= this.#n(cfg.STAND_FRAMES)) {
      this.votes = []; this.angleWin = [];
      if (!this.locked) this.current = STANDING;
      return ["Waiting for exercise...", "idle"];
    }
    return ["TOP / UP", "good"];
  }

  #onExercising(kp, metrics, wide) {
    this.standCount = 0;
    const userVec = extractFeatures(kp);
    if (this.locked) this.current = this.locked;       // ผู้ใช้เลือกท่าเอง ไม่ต้องเดา
    else this.#voteForExercise(userVec, metrics, wide);

    if (!(this.current in this.refDb)) {
      const bestScore = bestMatch(this.refDb, userVec)[1];
      return [`Not matching (${Math.max(0, bestScore * 100).toFixed(1)}%)`, "idle", 0];
    }
    const match = Math.max(0, similarity(this.refDb[this.current], userVec) * 100);
    this.stats[this.current].scores.push(match);
    this.active = this.current;
    this.#updateTracker(metrics, match);
    const [status, tone] = this.#updateStage(metrics, match);
    return [status, tone, match];
  }

  /** โหวตจากหลายเฟรม แล้วค่อยเปลี่ยนท่า (กันสลับไปมา) */
  #voteForExercise(userVec, metrics, wide) {
    this.angleWin.push({ angles: metrics.angles, wide });
    while (this.angleWin.length > this.#n(cfg.HISTORY_LEN)) this.angleWin.shift();
    const rom = {};
    for (const j of ["knee", "hip", "elbow"]) {
      const vals = this.angleWin.map((f) => f.angles[j]);
      rom[j] = Math.max(...vals) - Math.min(...vals);
    }
    const ruled = ruleClassify(this.angleWin, this.refDb, this.#n(8));   // กฎจากท่าทาง/การเคลื่อนไหว ก่อน ถ้าไม่แน่ใจค่อยเทียบรูปร่าง
    const [name, score] = ruled ? [ruled, 1] : bestMatch(this.refDb, userVec, this.current, this.angleWin.length >= this.#n(8) ? rom : null);
    this.votes.push(score >= cfg.MIN_DETECT_SCORE ? name : UNKNOWN);
    while (this.votes.length > this.#n(cfg.HISTORY_LEN)) this.votes.shift();

    const counts = {};
    for (const v of this.votes) counts[v] = (counts[v] || 0) + 1;
    const [top, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (this.votes.length >= this.#n(8) && count / this.votes.length >= cfg.SWITCH_RATIO && top !== this.current) {
      this.current = top; this.stage = "UP"; this.tracker = newTracker();
    }
  }

  #updateTracker(metrics, match) {
    if (this.stage !== "ATTEMPT" && this.stage !== "GOOD_DOWN") return;
    const t = this.tracker;
    t.frames += 1;
    t.score = Math.max(t.score, match);
    t.lr = Math.max(t.lr, metrics.lrDiff);
    for (const joint of Object.keys(t.angle)) {
      t.angle[joint] = Math.min(t.angle[joint], metrics.angles[joint]);
      t.ratio[joint] = Math.min(t.ratio[joint], metrics.ratios[joint]);
    }
  }

  #updateStage(metrics, match) {
    const joint = jointGroup(this.current, metrics.angles);
    const limit = cfg.JOINT_LIMITS[joint];
    if (metrics.angles[joint] < limit.up - 12 && this.stage === "UP") this.stage = "ATTEMPT";
    // สัดส่วนความลึกช่วยกรณีถ่ายเฉียงของท่าเข่า/สะโพก แต่ไม่เหมาะกับศอก (วิดพื้น) จึงใช้มุมศอกอย่างเดียว
    const deepEnough = metrics.angles[joint] <= limit.down || (joint !== "elbow" && metrics.ratios[joint] <= limit.ratio);
    if (deepEnough && match >= cfg.FORM_PASS_PCT) {
      this.stage = "GOOD_DOWN";
      return [`GOOD FORM! (${match.toFixed(1)}%)`, "good"];
    }
    if (this.stage === "GOOD_DOWN") return [`COMING UP... (${match.toFixed(1)}%)`, "good"];
    return [`LOWER (${match.toFixed(1)}%)`, "warn"];
  }

  /** ถ้ากลับขึ้นมาสุดแล้ว ให้ปิดหนึ่งครั้งและบันทึกผล */
  #finishRepIfBackUp(metrics, t) {
    if (!this.active || (this.stage !== "ATTEMPT" && this.stage !== "GOOD_DOWN")) return null;
    const joint = jointGroup(this.active, metrics.angles);
    const limit = cfg.JOINT_LIMITS[joint];
    const backUp = metrics.angles[joint] >= limit.up
      && (joint !== "knee" || metrics.ratios.knee >= 0.75)
      && (joint !== "hip" || metrics.ratios.hip >= 0.95);
    if (!backUp) return null;
    if (this.tracker.frames < this.#n(3, 1)) { this.stage = "UP"; this.tracker = newTracker(); return null; }   // สั่น/ขยับนิดเดียว ไม่นับเป็นหนึ่งครั้ง

    const isGood = this.stage === "GOOD_DOWN";
    const stats = this.stats[this.active];
    stats[isGood ? "good" : "bad"] += 1;
    const issues = isGood ? [] : this.#findIssues(joint, limit);
    const log = {
      rep: stats.good + stats.bad, time_sec: Math.round(t * 10) / 10,
      result: isGood ? "GOOD" : "BAD", primary_joint: joint,
      accuracy_pct: Math.round(this.tracker.score * 10) / 10,
      min_angles: Object.fromEntries(Object.entries(this.tracker.angle).map(([k, v]) => [k, Math.trunc(v)])),
      left_right_diff_deg: Math.trunc(this.tracker.lr),
      issues: isGood ? [] : (issues.length ? issues : ["จังหวะขึ้น-ลงไม่สมบูรณ์"]),
    };
    stats.logs.push(log);
    this.stage = "UP"; this.tracker = newTracker();
    return { ...log, exercise: this.active };
  }

  /** อธิบายว่าครั้งที่ผิดนี้ผิดตรงไหน */
  #findIssues(joint, limit) {
    const t = this.tracker, issues = [];
    if (t.lr > cfg.SYMMETRY_LIMIT) issues.push(`ซ้าย-ขวาเอียงไม่เท่ากัน (ต่างกัน ${Math.trunc(t.lr)}°)`);
    if (t.angle[joint] > limit.down && (joint === "elbow" || t.ratio[joint] > limit.ratio))
      issues.push(`พับ/ย่อข้อต่อ ${joint} ไม่ลึกพอ (${Math.trunc(t.angle[joint])}° จากเกณฑ์ ${limit.down}°)`);
    if (joint === "knee" && t.angle.hip < cfg.HIP_FORWARD_LIMIT)
      issues.push(`ลำตัวก้มไปข้างหน้ามากเกินไป (มุมสะโพก ${Math.trunc(t.angle.hip)}°)`);
    if (t.score < cfg.FORM_PASS_PCT) issues.push(`โครงสร้างท่าเพี้ยน (${(Math.round(t.score * 10) / 10)}%)`);
    return issues;
  }
}
