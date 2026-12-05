import { httpsCallable } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-functions.js";
import { functions } from "./firebase-init.js";
import { bootShell } from "./site.js";

const submitContact = httpsCallable(functions, "submitContact");

export async function bootContact() {
  const site = await bootShell();
  if (!site) return;
  const form = document.querySelector("[data-contact-form]");
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorElement = document.querySelector("[data-contact-error]");
    const successElement = document.querySelector("[data-contact-success]");
    const submit = form.querySelector("button[type=submit]");
    if (errorElement) errorElement.hidden = true;
    if (successElement) successElement.hidden = true;

    const data = new FormData(form);
    if (submit) {
      submit.disabled = true;
      submit.textContent = "Sending…";
    }

    try {
      const response = await submitContact({
        name: data.get("name"),
        email: data.get("email"),
        message: data.get("message"),
        hp_ref: data.get("hp_ref") || ""
      });
      form.reset();
      if (successElement) {
        const copy = successElement.querySelector("[data-contact-success-copy]");
        if (copy) {
          copy.textContent = response.data.conceptDemo
            ? `Demo message received. This demo sent it to the site builder, not to ${site.name}. In production, it would go to the shop's inbox.`
            : "Message sent. We'll get back to you by email.";
        }
        successElement.hidden = false;
      }
    } catch (error) {
      console.error(error);
      if (errorElement) {
        errorElement.textContent =
          (error && error.message) ||
          "We couldn't send the message. Please try again or use WhatsApp.";
        errorElement.hidden = false;
      }
    } finally {
      if (submit) {
        submit.disabled = false;
        submit.textContent = "Send message";
      }
    }
  });
}
