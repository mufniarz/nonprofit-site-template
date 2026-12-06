"use strict";
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const nodemailer = require("nodemailer");
const crypto = require("crypto");
const { renderEmail, fromHeader } = require("./emails");

initializeApp();
const db = getFirestore();
const adminAuth = getAuth();

const REGION = process.env.FUNCTIONS_REGION || "asia-southeast1";

let transporter = null;
function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST && (process.env.SMTP_USER || process.env.SMTP_FROM));
}
function getTransporter() {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE) === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transporter;
}

const clean = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

async function getSite() {
  const snap = await db.doc("config/site").get();
  return snap.exists ? snap.data() : {};
}

async function sendBranded({ site, to, subject, ...opts }) {
  const { html, text } = renderEmail({ brandName: site.name, site, ...opts });
  await getTransporter().sendMail({ from: fromHeader(site.name), to, subject, text, html });
}

/** Public contact form: writes messages/{id}; this trigger emails the org. */
exports.onMessageCreated = onDocumentCreated({ region: REGION, document: "messages/{id}" }, async (event) => {
  const m = (event.data && event.data.data()) || {};
  if (!smtpConfigured()) { console.warn("SMTP not configured; skipping message email"); return; }
  const site = await getSite();
  const to = clean(site.email, 254);
  if (!to) { console.warn("config/site.email missing; skipping"); return; }
  const name = clean(m.name, 80) || "visitor";
  await sendBranded({
    site, to,
    subject: `Website message from ${name}`,
    eyebrow: "Website message",
    preheader: `New message from ${name}`,
    status: "New message",
    tone: "contact",
    title: `Message from ${name}`,
    intro: clean(m.message, 2000),
    details: [{ label: "Name", value: name }, { label: "Email", value: clean(m.email, 120) }],
    footerNote: "Reply directly to this email to reach the sender.",
  });
});

/** Owner asks to add an editor; this trigger creates the user + admins doc + emails. */
exports.onAdminRequestCreated = onDocumentCreated({ region: REGION, document: "adminRequests/{id}" }, async (event) => {
  const req = (event.data && event.data.data()) || {};
  const email = clean(req.email, 254).toLowerCase();
  if (!isEmail(email)) { console.warn("invalid admin request email"); return; }
  if (!smtpConfigured()) { console.warn("SMTP not configured; skipping invite email"); return; }
  const site = await getSite();

  let user = null;
  try { user = await adminAuth.getUserByEmail(email); }
  catch (e) { if (e.code !== "auth/user-not-found") throw e; }
  if (!user) user = await adminAuth.createUser({ email, password: crypto.randomBytes(24).toString("hex") });

  await db.doc(`admins/${user.uid}`).set({
    email, role: "editor", pending: false, disabled: false,
    addedAt: FieldValue.serverTimestamp(), addedBy: clean(req.requestedBy, 128),
  }, { merge: true });

  let link = "";
  try {
    link = await adminAuth.generatePasswordResetLink(email, {
      url: process.env.SITE_URL || `https://${process.env.GCLOUD_PROJECT || "display-shelter"}.web.app/admin`,
    });
  } catch (e) { console.warn("could not build reset link", e.message); }

  await sendBranded({
    site, to: email,
    subject: `You've been added to ${site.name || "the site"}`,
    eyebrow: "Editor access",
    preheader: `You were added as an editor of ${site.name || "the site"}`,
    status: "Access granted",
    tone: "application",
    title: `You now have editor access to ${site.name || "this site"}`,
    intro: "The site owner added you as an editor. Set your password with the button below, then sign in to the dashboard.",
    details: [{ label: "Email", value: email }, { label: "Role", value: "editor" }],
    cta: link ? { label: "Set your password", url: link } : null,
    footerNote: "If the link has expired, use Forgot password on the sign-in page.",
  });

  await event.data.ref.delete();
});

/** Hourly: flip stale listings to public:false + archived. */
exports.archiveStale = onSchedule({ region: REGION, schedule: "every 60 minutes" }, async () => {
  const stale = await db.collection("catalogue").where("public", "==", true).get();
  const tsNow = Date.now();
  const batch = db.batch();
  let n = 0;
  stale.docs.forEach((d) => {
    const until = d.get("visibleUntil");
    const ms = until && typeof until.toMillis === "function" ? until.toMillis() : 0;
    if (ms > 0 && ms <= tsNow) {
      batch.update(d.ref, { public: false, status: "archived", updatedAt: FieldValue.serverTimestamp() });
      n += 1;
    }
  });
  if (n > 0) await batch.commit();
  console.log(`archiveStale: archived ${n} of ${stale.size} public listings`);
});
