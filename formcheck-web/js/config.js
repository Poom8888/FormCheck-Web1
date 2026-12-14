// ค่าคงที่ทั้งหมด รวมไว้ที่เดียวเพื่อให้ปรับง่าย (เหมือนกับ config.py ของเวอร์ชัน Python)

// เกณฑ์มุมข้อต่อของแต่ละกลุ่มท่า
// down = มุมที่ถือว่า "ลงลึกพอ"   up = มุมที่ถือว่า "กลับขึ้นมาสุดแล้ว"
// ratio = สัดส่วนความลึก (ใช้ร่วมกับมุม เผื่อกล้องถ่ายเฉียง)
export const JOINT_LIMITS = {
  knee:  { down: 115, up: 155, ratio: 0.45 },
  hip:   { down: 125, up: 160, ratio: 0.55 },
  elbow: { down: 100, up: 150, ratio: 0.45 },
};

export const MIN_DETECT_SCORE = 0.70;   // คะแนนความเหมือนขั้นต่ำที่จะถือว่าเจอท่า
export const FORM_PASS_PCT = 75;        // ความเหมือนท่าต้นแบบขั้นต่ำที่ถือว่าฟอร์มดี (%)
export const SYMMETRY_LIMIT = 55;       // ซ้ายขวาต่างกันได้ไม่เกินกี่องศา (กล้องถ่ายเฉียง/ด้านข้าง ซ้ายขวาจะต่างกันเองอยู่แล้ว จึงตั้งไว้สูง)
export const HIP_FORWARD_LIMIT = 75;    // มุมสะโพกต่ำกว่านี้ = ก้มตัวมากเกินไป (ท่าที่ใช้เข่า)

export const HISTORY_LEN = 25;          // จำนวนเฟรมที่ใช้โหวตว่าเป็นท่าอะไร
export const SWITCH_RATIO = 0.65;       // ต้องได้เสียงโหวตเท่าไรจึงเปลี่ยนท่า
export const STICKY_BONUS = 0.04;       // โบนัสให้ท่าเดิม กันท่าสลับไปมา
export const PRONE_ASPECT = 0.75;       // กรอบคน กว้าง/สูง มากกว่านี้ = คนนอนหรือวิดพื้น (ยืนปกติประมาณ 0.3-0.5)
export const STAND_FRAMES = 12;         // ยืนนิ่งกี่เฟรมจึงถือว่าพักเซ็ต

export const MIN_KEYPOINT_CONF = 0.3;   // ความมั่นใจขั้นต่ำของสะโพก/เข่า จึงจะวิเคราะห์เฟรมนั้น
export const VIDEO_SAMPLE_FPS = 10;     // โหมดวิดีโอ: สุ่มวิเคราะห์กี่เฟรมต่อวินาที

// finder = โมเดลหาตัวคนทั้งภาพ (เล็ก/เร็ว)  pose = โมเดลตรวจจุดข้อต่อในกรอบคน
export const MODELS = {
  fast: {
    finder: { url: "models/yolo11n-pose-320.onnx", size: 320 },
    pose:   { url: "models/yolo11n-pose-320.onnx", size: 320 },
    label: "YOLO11n-pose (เร็วสุด)",
  },
  accurate: {
    finder: { url: "models/yolo11n-pose-320.onnx", size: 320 },
    pose:   { url: "models/yolo11s-pose-480.onnx", size: 480 },
    label: "YOLO11s-pose (แม่นกว่า)",
  },
};

// แชทโค้ช: ถ้า endpoint เว้นว่างไว้ ระบบใช้โค้ชในตัว (ตอบจากผลตรวจ+โปรไฟล์ในเครื่อง)
// ถ้าใส่ endpoint ของเซิร์ฟเวอร์ที่เปิดโมเดลแบบ OpenAI-compatible (เช่น vLLM / Ollama / llama.cpp) จะส่งคำถามไปที่นั้นแทน
// ห้ามใส่ API key ลงในไฟล์ฝั่งเบราว์เซอร์ ให้ใส่ key ที่เซิร์ฟเวอร์ตัวกลางของคุณ
export const CHAT = {
  endpoint: "",                          // เช่น "https://your-server.example.com/v1/chat/completions"
  model: "Qwen4-35B-A4B",                // ชื่อโมเดลตามที่เซิร์ฟเวอร์ของคุณตั้งไว้ (แก้ให้ตรงกับชื่อจริง)
  timeoutMs: 30000,
  maxHistory: 10,                        // จำนวนข้อความย้อนหลังที่ส่งไปด้วย
};
