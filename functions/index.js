"use strict";
const admin = require("firebase-admin");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const nodemailer = require("nodemailer");
const { renderEmail, fromHeader } = require("./emails");

admin.initializeApp();
const db = admin.firestore();

const REGION = process.env.FUNCTIONS_REGION || "asia-southeast1";
const ALLOWED_ORIGINS = true; // demo: any origin; tighten per tenant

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

exports.sendContact = onCall({ region: REGION, cors: ALLOWED_ORIGINS }, async (request) => {
  const data = request.data || {};
  const name = clean(data.name, 80);
  const email = clean(data.email, 120);
  const message = clean(data.message, 2000);
  if (!name || !isEmail(email) || !message) {
    throw new HttpsError("invalid-argument", "Please provide your name, a valid email, and a message.");
  }
  if (!smtpConfigured()) throw new HttpsError("failed-precondition", "Email is not configured for this site.");

  const snap = await db.doc("config/site").get();
  const site = snap.exists ? snap.data() : {};
  const to = clean(site.email, 254);
  if (!to) throw new HttpsError("failed-precondition", "This site has no contact email configured.");

  const { html, text } = renderEmail({
    brandName: site.name,
    site,
    eyebrow: "Website message",
    preheader: `New message from ${name}`,
    status: "New message",
    tone: "contact",
    title: `Message from ${name}`,
    intro: message,
    details: [
      { label: "Name", value: name },
      { label: "Email", value: email },
    ],
    footerNote: "Reply directly to this email to reach the sender.",
  });

  await getTransporter().sendMail({
    from: fromHeader(site.name),
    to,
    replyTo: email,
    subject: `Website message from ${name}`,
    text,
    html,
  });
  return { ok: true };
});
