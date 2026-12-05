import { bootShell } from "./site.js";

export async function bootContact() {
  const site = await bootShell();
  if (!site) return;
  const form = document.querySelector("[data-contact-form]");
  if (!form) return;
  const to = (site.email) || (site.conceptContact && site.conceptContact.email) || "marcin.ufniarz@savvyworker.com";
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const d = new FormData(form);
    const name = d.get("name") || "";
    const email = d.get("email") || "";
    const subject = encodeURIComponent(`Website inquiry — ${name || "visitor"}`);
    const body = encodeURIComponent(`${d.get("message") || ""}\n\n— ${name}${email ? ` (${email})` : ""}`);
    window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
  });
}
