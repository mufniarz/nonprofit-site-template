import { bootShell } from "./site.js";
import { db } from "./firebase-init.js";
import { collection, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

export async function bootContact() {
  const site = await bootShell();
  if (!site) return;
  const form = document.querySelector("[data-contact-form]");
  if (!form) return;
  const statusEl = document.querySelector("[data-contact-status]");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const d = new FormData(form);
    const name = String(d.get("name") || "").trim();
    const email = String(d.get("email") || "").trim();
    const message = String(d.get("message") || "").trim();
    const setStatus = (text, ok) => {
      if (!statusEl) return;
      statusEl.textContent = text;
      statusEl.hidden = false;
      statusEl.classList.toggle("ok", ok === true);
      statusEl.classList.toggle("error", ok === false);
    };
    const btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      await addDoc(collection(db, "messages"), { name, email, message, createdAt: serverTimestamp() });
      form.reset();
      setStatus("Thanks — your message has been sent.", true);
    } catch (err) {
      setStatus("Could not send: " + (err && err.message ? err.message : "try again."), false);
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}
