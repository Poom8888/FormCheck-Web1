// รันโมเดลตรวจท่าในเธรดแยก เพื่อไม่ให้หน้าเว็บและภาพจากกล้องกระตุกตอนประมวลผล
import { PoseDetector } from "./yolo.js";

let det = null;
onmessage = async ({ data: m }) => {
  if (m.type === "init") {
    try { det = await PoseDetector.create(m.finder, m.pose); postMessage({ type: "ready" }); }
    catch (e) { postMessage({ type: "error", message: String(e) }); }
  } else if (m.type === "reset") {
    det?.reset();
  } else if (m.type === "frame") {
    let out = null;
    try {
      const kp = await det.detect(m.bitmap, m.w, m.h);
      if (kp) out = { pts: Array.from(kp, (p) => [...p]), box: kp.box };
    } catch (e) { console.error(e); }
    m.bitmap.close();
    postMessage({ type: "result", id: m.id, out });
  }
};
