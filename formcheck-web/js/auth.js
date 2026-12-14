// ระบบเข้าสู่ระบบแบบจำลอง: เก็บบัญชีใน localStorage ของเบราว์เซอร์ (ไม่มีเซิร์ฟเวอร์)
// หมายเหตุ: เป็นการกันข้ามขั้นตอนในหน้าเว็บ ไม่ใช่ความปลอดภัยจริง ถ้าจะใช้งานจริงต้องมี backend
const USERS = "fc-users", SESSION = "fc-session", THEME = "fc-theme";
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

async function hash(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const norm = (email) => email.trim().toLowerCase();
export const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());

/** สมัครบัญชีใหม่ แล้วเข้าสู่ระบบทันที */
export async function register(email, password) {
  const users = read(USERS, {}), key = norm(email);
  if (users[key]) throw new Error("อีเมลนี้สมัครไว้แล้ว กรุณาเข้าสู่ระบบ");
  users[key] = { pw: await hash(password), profile: null };
  write(USERS, users); localStorage.setItem(SESSION, key);
}

export async function login(email, password) {
  const user = read(USERS, {})[norm(email)];
  if (!user || user.pw !== (await hash(password))) throw new Error("อีเมลหรือรหัสผ่านไม่ถูกต้อง");
  localStorage.setItem(SESSION, norm(email));
}

export const currentUser = () => localStorage.getItem(SESSION);
export function logout() { localStorage.removeItem(SESSION); location.href = "index.html"; }

export const getProfile = () => read(USERS, {})[currentUser()]?.profile ?? null;
export function saveProfile(profile) {
  const users = read(USERS, {}), key = currentUser();
  users[key].profile = profile; write(USERS, users);
}

/** กันข้ามขั้นตอน: ยังไม่ล็อกอิน → index, ยังไม่กรอกข้อมูล → profile */
export function guard(page) {
  const user = currentUser(), hasProfile = !!user && !!getProfile();
  const target = !user ? "index.html" : !hasProfile ? "profile.html" : "check.html";
  if (page === "index") { if (user) location.replace(target); return; }
  if (page === "profile" && !user) location.replace("index.html");
  if (page === "check" && target !== "check.html") location.replace(target);
}

/** ธีมสว่าง/มืด + แถบเมนู (ใช้ร่วมทุกหน้า) */
export function initNav(step) {
  const root = document.documentElement;
  root.dataset.t = localStorage.getItem(THEME) || "light";
  const steps = ["เข้าสู่ระบบ", "ข้อมูลของคุณ", "ตรวจท่า"];
  const user = currentUser();
  document.getElementById("nav").innerHTML = `
    <div class="logo">FormCheck</div>
    ${steps.map((s, i) => `<span class="step ${i + 1 === step ? "cur" : i + 1 < step ? "done" : ""}">${s}</span>`).join("")}
    ${user ? `<span class="who">${user}</span><button class="ghost" id="logoutBtn">ออกจากระบบ</button>` : ""}
    <button class="tbtn" id="themeBtn" aria-label="สลับธีม">◐</button>`;
  document.getElementById("themeBtn").onclick = () => {
    root.dataset.t = root.dataset.t === "dark" ? "light" : "dark";
    localStorage.setItem(THEME, root.dataset.t);
  };
  document.getElementById("logoutBtn")?.addEventListener("click", logout);
}
