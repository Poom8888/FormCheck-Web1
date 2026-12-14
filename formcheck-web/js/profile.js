// หน้ากรอกข้อมูล: ต้องกรอกครบทุกช่องและยินยอม จึงจะไปหน้าตรวจท่าได้
import { getProfile, guard, initNav, saveProfile } from "./auth.js";
guard("profile"); initNav(2);

const $ = (id) => document.getElementById(id);
let goal = "";
const setGoal = (g) => { goal = g; document.querySelectorAll("#goalSeg button").forEach((b) => b.classList.toggle("on", b.dataset.g === g)); };
document.querySelectorAll("#goalSeg button").forEach((b) => (b.onclick = () => setGoal(b.dataset.g)));

function bmi() {
  const w = +$("weight").value, h = +$("height").value / 100;
  $("bmi").textContent = w > 0 && h > 0 ? `BMI ${(w / (h * h)).toFixed(1)}` : "";
}
["weight", "height"].forEach((id) => ($(id).oninput = bmi));

const old = getProfile();                       // กลับมาแก้ข้อมูลเดิมได้
if (old) { $("nick").value = old.nick; $("weight").value = old.weight; $("height").value = old.height; $("consent").checked = true; setGoal(old.goal); bmi(); }

$("profileForm").onsubmit = (e) => {
  e.preventDefault();
  const nick = $("nick").value.trim(), weight = +$("weight").value, height = +$("height").value, err = $("err");
  if (!nick) return (err.textContent = "กรุณากรอกชื่อเล่น");
  if (!goal) return (err.textContent = "กรุณาเลือกเป้าหมาย");
  if (!(weight >= 20 && weight <= 250)) return (err.textContent = "น้ำหนักต้องอยู่ระหว่าง 20-250 กก.");
  if (!(height >= 100 && height <= 230)) return (err.textContent = "ส่วนสูงต้องอยู่ระหว่าง 100-230 ซม.");
  if (!$("consent").checked) return (err.textContent = "กรุณาติ๊กยินยอมก่อนไปต่อ");
  saveProfile({ nick, weight, height, goal });
  location.href = "check.html";
};
