import { bootShell } from "./site.js";
import { app } from "./firebase-init.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-functions.js";

export async function bootContact() {
  const site = await bootShell();
  if (!site) return;
  const form = document.querySelector("[data-contact-form]");
  if (!form) return;
  const statusEl = document.querySelector("[data-contact-status]");
  const to = (site.email) || "marcin.ufniarz@savvyworker.com";
  const send = httpsCallable(getFunctions(app, "asia-southeast1"), "sendContact");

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
      await send({ name, email, message });
      form.reset();
      setStatus("Thanks — your message has been sent.", true);
    } catch (err) {
      // Fallback: open the visitor's mail app if the server is unavailable.
      setStatus("Opening your email app as a fallback…", null);
      const subject = encodeURIComponent(`Website inquiry — ${name || "visitor"}`);
      const body = encodeURIComponent(`${message}\n\n— ${name}${email ? ` (${email})` : ""}`);
      window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}
