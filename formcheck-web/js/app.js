// ส่วนหน้าเว็บ: โปรไฟล์ → ตรวจท่าสดจากกล้อง → ผลและโค้ช
import { MODELS } from "./config.js";
import { loadReference } from "./exercises.js";
import { RepAnalyzer } from "./repCounter.js";

const $ = (id) => document.getElementById(id);
const show = (el, on = true) => el.classList.toggle("hidden", !on);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const canvas = $("stage"), ctx = canvas.getContext("2d"), vid = $("vid"), view = $("view");
const state = { detector: null, refDb: null, running: false, stream: null, facing: "user", camReady: false };

// ตัวตรวจท่ารันใน Web Worker (เธรดแยก) หน้าเว็บและภาพจากกล้องจึงไม่กระตุกตอนประมวลผล
class WorkerDetector {
  constructor(cfg) {
    this.w = new Worker(new URL("./poseWorker.js", import.meta.url), { type: "module" });
    this.pending = new Map(); this.id = 0;
    const abs = (m) => ({ url: new URL(m.url, location.href).href, size: m.size });
    this.ready = new Promise((ok, fail) => { this._ok = ok; this._fail = fail; });
    this.w.onmessage = ({ data: m }) => {
      if (m.type === "ready") this._ok();
      else if (m.type === "error") this._fail(new Error(m.message));
      else if (m.type === "result") { this.pending.get(m.id)?.(m.out); this.pending.delete(m.id); }
    };
    this.w.onerror = (e) => this._fail(new Error(e.message || "worker error"));
    this.w.postMessage({ type: "init", finder: abs(cfg.finder), pose: abs(cfg.pose) });
  }
  reset() { this.w.postMessage({ type: "reset" }); }
  detect(bitmap, w, h) {
    return new Promise((res) => {
      const id = ++this.id;
      this.pending.set(id, (out) => { if (!out) return res(null); const kp = out.pts; kp.box = out.box; res(kp); });
      this.w.postMessage({ type: "frame", id, bitmap, w, h }, [bitmap]);
    });
  }
  close() { this.w.terminate(); }
}

import { getProfile, guard, initNav } from "./auth.js";
import { initChat, setSession } from "./chatbot.js";
guard("check"); initNav(3);
const profile = () => ({ ...getProfile(), use: true });

// ============================================================ โหลดโมเดลและท่าต้นแบบ
function setMessage(text, isError = false) { const m = $("st"); m.textContent = text; m.className = isError ? "err" : ""; }

function refreshButtons() {
  const ready = !!state.detector && !state.running;
  $("goBtn").disabled = !(ready && state.camReady);
  $("modelSel").disabled = state.running;
  $("flipBtn").disabled = state.running;
}

async function loadModel() {
  state.detector?.close(); state.detector = null; refreshButtons();
  const cfg = MODELS[$("modelSel").value];
  setMessage("กำลังโหลดโมเดล...");
  try {
    state.refDb ??= await loadReference();
    const det = new WorkerDetector(cfg);
    await det.ready;
    state.detector = det;
    setMessage(state.camReady ? `พร้อมตรวจ (${cfg.label})` : "โมเดลพร้อมแล้ว รอกล้อง...");
  } catch (e) {
    console.error(e);
    setMessage("โหลดโมเดลไม่ได้ (ต้องเปิดผ่านเซิร์ฟเวอร์ เช่น Live Server ไม่ใช่ดับเบิลคลิกไฟล์)", true);
  }
  refreshButtons();
}
$("modelSel").onchange = loadModel;

// ============================================================ กล้อง: ตรวจสิทธิ์และอธิบายสาเหตุเมื่อเปิดไม่ได้
function cameraProblem(e) {
  if (!navigator.mediaDevices?.getUserMedia)
    return "เบราว์เซอร์นี้เปิดกล้องไม่ได้ ต้องเปิดเว็บผ่าน https:// หรือ localhost (ถ้าเปิดจากแอป LINE/Facebook ให้คัดลอกลิงก์ไปเปิดใน Chrome หรือ Safari)";
  switch (e?.name) {
    case "NotAllowedError": return "ถูกปิดกั้นการใช้กล้อง กดไอคอนกุญแจข้างที่อยู่เว็บแล้วเลือก อนุญาต สำหรับกล้อง จากนั้นรีเฟรชหน้า";
    case "NotFoundError": return "ไม่พบกล้องในอุปกรณ์นี้";
    case "NotReadableError": return "กล้องถูกใช้งานโดยแอปอื่นอยู่ ปิดแอปนั้น (เช่น Zoom, Teams) แล้วลองใหม่";
    default: return "เปิดกล้องไม่ได้ (" + (e?.name || "ไม่ทราบสาเหตุ") + ")";
  }
}
/** เปิดกล้องครั้งเดียวทันทีที่เข้าหน้า (ขนานไปกับการโหลดโมเดล) และคงภาพสดไว้จนกว่าจะออกจากหน้า */
async function openCamera() {
  const box = $("camBox");
  state.camReady = false; refreshButtons();
  state.stream?.getTracks().forEach((t) => t.stop());
  box.textContent = "กำลังเปิดกล้อง... กรุณากด อนุญาต ในหน้าต่างของเบราว์เซอร์";
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: state.facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false });
  } catch (e) { box.textContent = cameraProblem(e) + "  (คลิกที่กล่องนี้เพื่อลองใหม่)"; return; }
  vid.muted = true; vid.setAttribute("playsinline", ""); vid.setAttribute("webkit-playsinline", "");   // iPhone Safari ต้องมีสามอย่างนี้
  vid.srcObject = state.stream;
  try { await vid.play(); } catch (e) { box.textContent = "เริ่มภาพจากกล้องไม่ได้ (" + (e?.name || "play") + ") คลิกที่กล่องนี้เพื่อลองใหม่"; return; }
  if (!vid.videoWidth) await new Promise((res) => { vid.onloadedmetadata = res; setTimeout(res, 3000); });   // iPhone บางรุ่นยังไม่รู้ขนาดภาพทันทีหลัง play
  if (!vid.videoWidth) { box.textContent = "ไม่ได้รับภาพจากกล้อง ลองปิดแท็บอื่นที่ใช้กล้องแล้วคลิกที่กล่องนี้"; return; }
  canvas.width = vid.videoWidth; canvas.height = vid.videoHeight;
  view.classList.add("on"); view.classList.toggle("mirror", state.facing === "user"); show($("ph"), false); show(box, false);
  state.camReady = true; refreshButtons();
  setMessage(state.detector ? "พร้อมตรวจ ตั้งกล้องให้เห็นทั้งตัว ยืนห่าง 2-3 เมตร แล้วกด เริ่มตรวจ" : "กล้องพร้อมแล้ว รอโมเดล...");
}
$("camBox").onclick = () => { if (!state.running) openCamera(); };
$("flipBtn").onclick = () => { if (state.running) return; state.facing = state.facing === "user" ? "environment" : "user"; openCamera(); };

// ============================================================ วาดโครงกระดูกและข้อมูลบนภาพ
const SKELETON = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
const TONE_COLOR = { good: "#3ddc84", warn: "#ffb020", idle: "#8fa1b3" };

function drawFrame(kp, tone, srcW, srcH) {            // วาดเฉพาะโครงกระดูกทับภาพสดจากกล้อง
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!kp) return;
  const sx = canvas.width / srcW, sy = canvas.height / srcH;
  if (kp.box) {                                           // กรอบคนที่ YOLO ตีได้
    const [cx, cy, bw, bh] = kp.box;
    ctx.lineWidth = 2; ctx.strokeStyle = "#4aa3ff"; ctx.setLineDash([8, 5]);
    ctx.strokeRect((cx - bw / 2) * sx, (cy - bh / 2) * sy, bw * sx, bh * sy);
    ctx.setLineDash([]);
  }
  ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.strokeStyle = TONE_COLOR[tone];
  for (const [a, b] of SKELETON) {
    if (kp[a][2] < 0.3 || kp[b][2] < 0.3) continue;
    ctx.beginPath(); ctx.moveTo(kp[a][0] * sx, kp[a][1] * sy); ctx.lineTo(kp[b][0] * sx, kp[b][1] * sy); ctx.stroke();
  }
  ctx.fillStyle = "#fff";
  for (const p of kp) if (p[2] >= 0.3) { ctx.beginPath(); ctx.arc(p[0] * sx, p[1] * sy, 4, 0, 7); ctx.fill(); }
}

function updateHud(info) {
  $("hudExercise").textContent = info.exercise;
  $("hudState").textContent = info.status;
  $("hudGood").textContent = info.good; $("hudBad").textContent = info.bad;
  if (!info.newRep) return;
  const r = info.newRep, al = $("alert");
  al.classList.add("on"); al.classList.toggle("okc", r.result === "GOOD");
  al.textContent = r.result === "GOOD" ? `ครั้งที่ ${r.rep}: ถูก (${r.exercise}, ความเหมือน ${r.accuracy_pct}%)`
    : `ครั้งที่ ${r.rep}: ผิด - ${r.issues.join(", ")}`;
}

// ============================================================ ขั้นที่ 3 ผลและโค้ช
function renderResult(summary, durationSec) {
  const entries = Object.entries(summary), p = profile();
  const total = entries.reduce((a, [, e]) => a + e.total_reps, 0);
  const good = entries.reduce((a, [, e]) => a + e.good_reps, 0);
  const bad = total - good;
  const acc = total ? Math.round(entries.reduce((a, [, e]) => a + e.avg_accuracy_pct * e.total_reps, 0) / total) : null;
  const kcal = Math.round(5 * p.weight * (durationSec / 3600));   // MET ~5 ประมาณการหยาบ ๆ
  const fmt = (v, u = "") => (v == null ? "–" : v + u);

  $("bTotal").textContent = fmt(total || null); $("bGood").textContent = fmt(total ? good : null);
  $("bBad").textContent = fmt(total ? bad : null); $("bAcc").textContent = fmt(acc, "%");
  $("bandTitle").textContent = p.use && p.nick ? `สรุปของ ${p.nick}` : "สรุปเซสชัน";
  $("ring").style.setProperty("--v", total ? Math.round(100 * good / total) : 0);
  $("ringTxt").textContent = total ? Math.round(100 * good / total) + "%" : "–";
  $("pGood").textContent = total ? `${good}/${total}` : "–"; $("pAcc").textContent = fmt(acc, "%");
  $("pKcal").textContent = total ? `~${kcal} kcal` : "–";
  $("pTime").textContent = total ? `${Math.floor(durationSec / 60)}:${String(Math.round(durationSec % 60)).padStart(2, "0")}` : "–";

  $("tables").innerHTML = entries.length ? entries.map(([name, ex]) => `
    <h3>${esc(name)}</h3>
    <table><tr><th>ครั้งที่</th><th>เวลา</th><th>ผล</th><th>ความเหมือน</th><th>สิ่งที่ผิด</th></tr>
    ${ex.rep_logs.map((r) => `<tr><td>${r.rep}</td><td>${r.time_sec}s</td>
      <td><span class="chip ${r.result}">${r.result === "GOOD" ? "ถูก" : "ผิด"}</span></td><td>${r.accuracy_pct}%</td>
      <td>${r.issues.length ? `<ul>${r.issues.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : "-"}</td></tr>`).join("")}</table>`).join("")
    : "<p class='mut'>ยังนับครั้งไม่ได้ ลองให้เห็นทั้งตัวชัดขึ้น หรือทำท่าให้ครบจังหวะลง-ขึ้น</p>";

  renderCoach(entries, total, good, acc, p);
  setSession(summary, durationSec);
  $("results").scrollIntoView({ behavior: "smooth" });
}

/** โค้ชแบบกฎ (ไม่ใช้ LLM): สรุปจากผลนับครั้ง + ปัญหาที่พบบ่อย + เป้าหมายในโปรไฟล์ */
function renderCoach(entries, total, good, acc, p) {
  if (!total) {
    $("cSum").textContent = "ยังไม่พบการทำท่าครบจังหวะ ลองถ่ายให้เห็นทั้งตัวจากด้านข้างหรือด้านหน้า";
    $("cFix").innerHTML = "<li>–</li>"; $("cPlan").innerHTML = "<li>–</li>"; return;
  }
  const count = {};
  for (const [, ex] of entries) for (const r of ex.rep_logs) for (const i of r.issues) count[i] = (count[i] || 0) + 1;
  const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const pct = Math.round(100 * good / total), who = p.use && p.nick ? p.nick + " " : "";
  $("cSum").textContent = `${who}ทำได้ ${total} ครั้ง ถูก ${good} ครั้ง (${pct}%) ความเหมือนท่าต้นแบบเฉลี่ย ${acc}% ` +
    (pct >= 80 ? "ฟอร์มดีมาก" : pct >= 50 ? "ฟอร์มพอใช้ ยังมีจุดให้ปรับ" : "ควรลดความเร็วและเน้นฟอร์มก่อน");
  $("cFix").innerHTML = top.length ? top.map(([t, n]) => `<li>${esc(t)} (${n} ครั้ง)</li>`).join("") : "<li>ไม่พบจุดที่ต้องแก้ ทำต่อได้เลย</li>";
  const plan = [pct >= 80 ? "เพิ่มอีก 2-4 ครั้งต่อเซ็ต หรือเพิ่มน้ำหนัก/ความยากเล็กน้อย" : "ทำ 2-3 เซ็ต เซ็ตละ 6-8 ครั้ง ช้า ๆ โดยเน้นฟอร์ม"];
  if (p.use) plan.push({ fat: "เป้าหมายลดไขมัน: ทำต่อเนื่อง พักระหว่างเซ็ตสั้น ๆ และเดินหรือคาร์ดิโอเบาเสริม",
    muscle: "เป้าหมายเพิ่มกล้ามเนื้อ: ค่อย ๆ เพิ่มน้ำหนัก ฝึกกลุ่มเดิม 2-3 วัน/สัปดาห์ พักให้พอ",
    health: "เป้าหมายสุขภาพทั่วไป: ออกกำลังกายสม่ำเสมออย่างน้อย 150 นาที/สัปดาห์ (แนวทาง WHO)" }[p.goal]);
  plan.push("ตรวจซ้ำด้วยกล้องหลังฝึกเพื่อเทียบผลรอบถัดไป");
  $("cPlan").innerHTML = plan.map((t) => `<li>${esc(t)}</li>`).join("");
}

// ============================================================ ตัวควบคุมการรัน
function beginRun() {
  state.running = true; refreshButtons();
  show($("goBtn"), false); show($("flipBtn"), false); show($("stopBtn")); show($("hud")); $("alert").classList.remove("on");
}

function endRun(analyzer, durationSec) {
  state.running = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);       // เก็บภาพสดจากกล้องไว้ เพื่อกดตรวจรอบใหม่ได้ทันที
  show($("stopBtn"), false); show($("goBtn")); show($("flipBtn")); refreshButtons();
  renderResult(analyzer.summary(), durationSec);
}
$("stopBtn").onclick = () => { state.running = false; };   // ลูปจะจบเองแล้วสรุปผล

async function runCamera() {
  if (!state.camReady || !state.detector) return;
  beginRun(); setMessage("กำลังตรวจ... ทำท่าให้ครบจังหวะลง-ขึ้นเพื่อนับครั้ง");
  const w = vid.videoWidth, h = vid.videoHeight;
  state.detector.reset();
  const analyzer = new RepAnalyzer(state.refDb), start = performance.now();
  while (state.running) {                                   // ส่งเฟรมล่าสุดให้ Worker ทีละเฟรม (เฟรมที่ค้างจะถูกข้าม ไม่สะสมคิว)
    const bmp = await createImageBitmap(vid);
    const kp = await state.detector.detect(bmp, w, h);
    const info = analyzer.step(kp, (performance.now() - start) / 1000);
    drawFrame(kp, info.tone, w, h); updateHud(info);
  }
  setMessage("หยุดแล้ว กดเริ่มตรวจเพื่อทำรอบใหม่ได้");
  endRun(analyzer, (performance.now() - start) / 1000);
}
$("goBtn").onclick = runCamera;

// ============================================================ เริ่มต้น
initChat();
openCamera();     // เปิดกล้องทันที ไม่รอโมเดล
loadModel();
