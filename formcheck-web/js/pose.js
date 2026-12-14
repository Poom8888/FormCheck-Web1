// จุดข้อต่อ มุม และฟีเจอร์ของท่าทาง (เหมือน pose.py)
// kp = array 17 จุด รูปแบบ [x, y, conf] ตามมาตรฐาน COCO

export const L_SHOULDER = 5, R_SHOULDER = 6, L_ELBOW = 7, R_ELBOW = 8, L_WRIST = 9, R_WRIST = 10;
export const L_HIP = 11, R_HIP = 12, L_KNEE = 13, R_KNEE = 14, L_ANKLE = 15, R_ANKLE = 16;

const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function calcAngle(a, b, c) {
  const rad = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(a[1] - b[1], a[0] - b[0]);
  const deg = Math.abs(rad * 180 / Math.PI);
  return deg > 180 ? 360 - deg : deg;
}

/** เห็นสะโพกและเข่าชัดพอหรือไม่ (จำเป็นต่อการวิเคราะห์) */
export function isValid(kp, minConf) {
  return [L_HIP, R_HIP, L_KNEE, R_KNEE].every((i) => kp[i][2] >= minConf);
}

/** มุมข้อต่อ สัดส่วนความลึก และความต่างซ้ายขวา ของท่าทางหนึ่งเฟรม */
export function bodyMetrics(kp) {
  const lEl = calcAngle(kp[L_SHOULDER], kp[L_ELBOW], kp[L_WRIST]);
  const rEl = calcAngle(kp[R_SHOULDER], kp[R_ELBOW], kp[R_WRIST]);
  const lSh = calcAngle(kp[L_HIP], kp[L_SHOULDER], kp[L_ELBOW]);
  const rSh = calcAngle(kp[R_HIP], kp[R_SHOULDER], kp[R_ELBOW]);
  const lHip = calcAngle(kp[L_SHOULDER], kp[L_HIP], kp[L_KNEE]);
  const rHip = calcAngle(kp[R_SHOULDER], kp[R_HIP], kp[R_KNEE]);
  const lKn = calcAngle(kp[L_HIP], kp[L_KNEE], kp[L_ANKLE]);
  const rKn = calcAngle(kp[R_HIP], kp[R_KNEE], kp[R_ANKLE]);

  // มุมที่ใช้ตัดสิน: เอาข้างที่พับมากกว่า
  const angles = { knee: Math.min(lKn, rKn), hip: Math.min(lHip, rHip), elbow: Math.min(lEl, rEl) };
  const allAngles = [lEl, rEl, lSh, rSh, lHip, rHip, lKn, rKn];
  const lrDiff = Math.max(Math.abs(lKn - rKn), Math.abs(lEl - rEl));

  const hipY = (kp[L_HIP][1] + kp[R_HIP][1]) / 2;
  const kneeY = (kp[L_KNEE][1] + kp[R_KNEE][1]) / 2;
  const ankleY = (kp[L_ANKLE][1] + kp[R_ANKLE][1]) / 2;
  const shoulderY = (kp[L_SHOULDER][1] + kp[R_SHOULDER][1]) / 2;
  const wristY = (kp[L_WRIST][1] + kp[R_WRIST][1]) / 2;
  const shoulderW = Math.max(dist(kp[L_SHOULDER], kp[R_SHOULDER]), 1);
  const ratios = {
    knee: (kneeY - hipY) / Math.max(Math.abs(ankleY - kneeY), 1),
    hip: (hipY - shoulderY) / shoulderW,
    elbow: Math.abs(wristY - shoulderY) / shoulderW,
  };
  return { angles, allAngles, ratios, lrDiff };
}

const normalize = (v) => {
  const n = Math.hypot(...v) + 1e-8;
  return v.map((x) => x / n);
};

/** แปลงท่าทางเป็นเวกเตอร์ 42 ค่า (34 พิกัดที่ปรับสเกลแล้ว + 8 มุม) สำหรับเทียบกับท่าต้นแบบ */
export function extractFeatures(kp) {
  const hipC = mid(kp[L_HIP], kp[R_HIP]);
  const shoulderC = mid(kp[L_SHOULDER], kp[R_SHOULDER]);
  const torso = Math.max(dist(shoulderC, hipC), 1e-5);

  const coords = [];
  for (const p of kp) coords.push((p[0] - hipC[0]) / torso, (p[1] - hipC[1]) / torso);
  const angles = bodyMetrics(kp).allAngles.map((a) => a / 180 - 0.5);

  return normalize([...normalize(coords), ...normalize(angles)]);
}

/** ยืนตรงมือห้อยข้างตัว = ท่าพัก ไม่ใช่ท่าออกกำลังกาย */
export function isStanding(kp) {
  const m = bodyMetrics(kp);
  const shoulderY = (kp[L_SHOULDER][1] + kp[R_SHOULDER][1]) / 2;
  const hipY = (kp[L_HIP][1] + kp[R_HIP][1]) / 2;
  const shoulderX = (kp[L_SHOULDER][0] + kp[R_SHOULDER][0]) / 2;
  const hipX = (kp[L_HIP][0] + kp[R_HIP][0]) / 2;
  const handsDown = kp[L_WRIST][1] > shoulderY && kp[R_WRIST][1] > shoulderY;
  const upright = Math.abs(shoulderY - hipY) > Math.abs(shoulderX - hipX);
  return m.angles.knee > 160 && m.angles.hip > 160 && handsDown
    && m.ratios.knee > 0.75 && m.ratios.hip > 0.90 && upright;
}
