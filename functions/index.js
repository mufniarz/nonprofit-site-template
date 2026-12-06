"use strict";
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const nodemailer = require("nodemailer");
const crypto = require("crypto");
const { renderEmail, fromHeader } = require("./emails");

initializeApp();
const db = getFirestore();
const adminAuth = getAuth();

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

/**
 * Owner-only: add an editor/owner directly.
 * Creates (or finds) the auth user, writes admins/{uid} via the Admin SDK
 * (rules never allow a client to create an owner/active admin), and emails a
 * branded set-password link.
 */
exports.addAdmin = onCall({ region: REGION, cors: ALLOWED_ORIGINS }, async (request) => {
  const caller = request.auth;
  if (!caller) throw new HttpsError("unauthenticated", "Sign in first.");
  const snap = await db.doc(`admins/${caller.uid}`).get();
  const me = snap.exists ? snap.data() : null;
  if (!me || me.role !== "owner" || me.pending === true || me.disabled === true) {
    throw new HttpsError("permission-denied", "Only an owner can add editors.");
  }
  if (!smtpConfigured()) throw new HttpsError("failed-precondition", "Email is not configured for this site.");

  const email = clean(request.data && request.data.email, 254).toLowerCase();
  const role = request.data && request.data.role === "owner" ? "owner" : "editor";
  if (!isEmail(email)) throw new HttpsError("invalid-argument", "Enter a valid email address.");

  let user = null;
  try { user = await adminAuth.getUserByEmail(email); }
  catch (e) { if (e.code !== "auth/user-not-found") throw e; }
  if (!user) user = await adminAuth.createUser({ email, password: crypto.randomBytes(24).toString("hex") });

  await db.doc(`admins/${user.uid}`).set({
    email, role, pending: false, disabled: false,
    addedAt: FieldValue.serverTimestamp(), addedBy: caller.uid,
  }, { merge: true });

  const site = (await db.doc("config/site").get()).data() || {};
  const siteUrl = process.env.SITE_URL || `https://${process.env.GCLOUD_PROJECT || "display-shelter"}.web.app/admin`;
  let link = "";
  try { link = await adminAuth.generatePasswordResetLink(email, { url: siteUrl }); } catch (e) { /* ignore */ }

  const { html, text } = renderEmail({
    brandName: site.name, site, eyebrow: "Editor access",
    preheader: `You were added as an ${role} of ${site.name || "the site"}`,
    status: "Access granted", tone: "application",
    title: `You now have editor access to ${site.name || "this site"}`,
    intro: `${me.email || "The site owner"} added you as ${role === "owner" ? "an owner" : "an editor"} of ${site.name || "this site"}. Set your password with the button below, then sign in to the dashboard.`,
    details: [{ label: "Email", value: email }, { label: "Role", value: role }],
    cta: link ? { label: "Set your password", url: link } : null,
    footerNote: link ? "If the link has expired, use Forgot password on the sign-in page." : "Ask the site owner for the sign-in link.",
  });
  await getTransporter().sendMail({
    from: fromHeader(site.name), to: email,
    subject: `You've been added to ${site.name || "the site"}`,
    text, html,
  });
  return { ok: true, uid: user.uid, role };
});

/**
 * Hourly: flip stale listings to public:false + archived. This closes the
 * list-path window (list queries are public-gated because Firestore cannot
 * express a request.time bound in a production query) so once an item is
 * past visibleUntil it stops appearing in public lists.
 */
exports.archiveStale = onSchedule({ region: REGION, schedule: "every 60 minutes" }, async () => {
  const now = FieldValue.serverTimestamp();
  // Two equality/range reads to stay within a simple query shape.
  const stale = await db.collection("catalogue").where("public", "==", true).get();
  const tsNow = Date.now();
  const batch = db.batch();
  let n = 0;
  stale.docs.forEach((d) => {
    const until = d.get("visibleUntil");
    const ms = until && typeof until.toMillis === "function" ? until.toMillis() : 0;
    if (ms > 0 && ms <= tsNow) {
      batch.update(d.ref, { public: false, status: "archived", updatedAt: now });
      n += 1;
    }
  });
  if (n > 0) await batch.commit();
  console.log(`archiveStale: archived ${n} of ${stale.size} public listings`);
});
