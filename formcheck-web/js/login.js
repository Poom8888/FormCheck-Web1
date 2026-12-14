// หน้าเข้าสู่ระบบ / สมัครสมาชิก
import { guard, initNav, login, register, validEmail } from "./auth.js";
guard("index"); initNav(1);

const $ = (id) => document.getElementById(id);
let mode = "login";

document.querySelectorAll("#authSeg button").forEach((b) => (b.onclick = () => {
  mode = b.dataset.m;
  document.querySelectorAll("#authSeg button").forEach((x) => x.classList.toggle("on", x === b));
  $("pw2Box").classList.toggle("hidden", mode === "login");
  $("submitTxt").textContent = mode === "login" ? "เข้าสู่ระบบ" : "สมัครและเข้าสู่ระบบ";
  $("err").textContent = "";
}));

$("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("email").value, pw = $("pw").value, err = $("err");
  if (!validEmail(email)) return (err.textContent = "รูปแบบอีเมลไม่ถูกต้อง");
  if (pw.length < 6) return (err.textContent = "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร");
  if (mode === "register" && pw !== $("pw2").value) return (err.textContent = "รหัสผ่านทั้งสองช่องไม่ตรงกัน");
  try {
    await (mode === "login" ? login(email, pw) : register(email, pw));
    location.href = mode === "register" ? "profile.html" : "check.html";   // check.html จะส่งไปกรอกข้อมูลเองถ้ายังไม่เคยกรอก
  } catch (ex) { err.textContent = ex.message; }
};
