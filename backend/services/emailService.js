const nodemailer = require("nodemailer");

let cachedTransportInfo = null;
let lastSentForTest = [];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch]);
}

function resetEmailTransportCache() {
  cachedTransportInfo = null;
}

function getSentEmailsForTest() {
  return [...lastSentForTest];
}

function clearSentEmailsForTest() {
  lastSentForTest = [];
}

function resolveSmtpConfig() {
  const host = typeof process.env.SMTP_HOST === "string" ? process.env.SMTP_HOST.trim() : "";
  const user = typeof process.env.SMTP_USER === "string" ? process.env.SMTP_USER.trim() : "";
  const pass = typeof process.env.SMTP_PASS === "string" ? process.env.SMTP_PASS : "";
  const portRaw = Number(process.env.SMTP_PORT || 587);
  const port = Number.isInteger(portRaw) && portRaw > 0 ? portRaw : 587;
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const from =
    (typeof process.env.SMTP_FROM === "string" && process.env.SMTP_FROM.trim()) ||
    (user ? `CampusConnect BMSCE <${user}>` : "CampusConnect BMSCE <no-reply@campusconnect.edu>");

  return { host, port, secure, user, pass, from };
}

async function getMailerTransport() {
  const modeEnv = typeof process.env.EMAIL_MODE === "string"
    ? process.env.EMAIL_MODE.trim().toLowerCase()
    : "";

  if (modeEnv === "disabled") {
    return { mode: "disabled", transporter: null, from: resolveSmtpConfig().from };
  }

  const smtp = resolveSmtpConfig();

  if (modeEnv === "mock" || (process.env.NODE_ENV === "test" && modeEnv !== "smtp")) {
    return {
      mode: "mock",
      from: smtp.from,
      transporter: nodemailer.createTransport({ jsonTransport: true })
    };
  }

  if (smtp.host && smtp.user && smtp.pass && modeEnv !== "ethereal") {
    const cacheKey = `smtp:${smtp.host}:${smtp.port}:${smtp.user}:${smtp.secure}`;
    if (cachedTransportInfo && cachedTransportInfo.cacheKey === cacheKey) {
      return cachedTransportInfo;
    }

    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: {
        user: smtp.user,
        pass: smtp.pass
      },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000
    });

    cachedTransportInfo = {
      cacheKey,
      mode: "smtp",
      from: smtp.from,
      transporter
    };
    return cachedTransportInfo;
  }

  // Dev preview fallback using Ethereal when real SMTP credentials are not configured yet
  if (process.env.EMAIL_ENABLE_ETHEREAL !== "0") {
    if (cachedTransportInfo && cachedTransportInfo.mode === "ethereal") {
      return cachedTransportInfo;
    }
    try {
      const testAccount = await Promise.race([
        nodemailer.createTestAccount(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Ethereal test account timeout")), 4500)
        )
      ]);
      const transporter = nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass
        },
        connectionTimeout: 6000,
        greetingTimeout: 6000
      });
      cachedTransportInfo = {
        cacheKey: "ethereal",
        mode: "ethereal",
        from: smtp.from,
        transporter
      };
      return cachedTransportInfo;
    } catch (_) {
      // Fall back to non-blocking local JSON transport if offline
    }
  }

  return {
    mode: "local",
    from: smtp.from,
    transporter: nodemailer.createTransport({ jsonTransport: true })
  };
}

function buildConfirmationMessage({
  to,
  studentName,
  studentId,
  department = "",
  yearOfStudy = null,
  registrationId,
  event
}) {
  const safeTitle = event?.title || "Campus Event";
  const safeClub = event?.club || "CampusConnect Club";
  const safeDate = event?.date || "Date TBA";
  const safeTime = event?.time || "Time TBA";
  const safeVenue = event?.location || "BMSCE Campus";
  const safeRules = event?.rules ? String(event.rules).trim() : "";

  const subject = `Registration Confirmed: ${safeTitle} | CampusConnect BMSCE`;

  const detailsLines = [
    `Registration ID: #${registrationId}`,
    `Event: ${safeTitle}`,
    `Organised By: ${safeClub}`,
    `Date & Time: ${safeDate} at ${safeTime}`,
    `Venue: ${safeVenue}`,
    `Participant: ${studentName} (${studentId})`,
    department ? `Department: ${department}` : "",
    yearOfStudy ? `Year of Study: Year ${yearOfStudy}` : "",
    safeRules ? `Rules / Instructions: ${safeRules}` : ""
  ].filter(Boolean);

  const text = [
    `Hi ${studentName},`,
    "",
    `Thanks for registering for ${safeTitle}! Your spot is confirmed.`,
    "Best of luck — bring your curiosity and have a great time!",
    "",
    ...detailsLines,
    "",
    "— CampusConnect (B.M.S. College of Engineering)"
  ].join("\n");

  const metaRowsHtml = [
    ["Registration ID", `#${registrationId}`],
    ["Organised By", safeClub],
    ["Date & Time", `${safeDate} at ${safeTime}`],
    ["Venue", safeVenue],
    ["Student Name", studentName],
    ["Student ID / USN", studentId],
    department ? ["Department", department] : null,
    yearOfStudy ? ["Year of Study", `Year ${yearOfStudy}`] : null
  ]
    .filter(Boolean)
    .map(
      ([label, val]) =>
        `<tr>
          <td style="padding:8px 12px;border-bottom:1px solid #2b303a;color:#adb3be;font-size:13px;">${escapeHtml(label)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #2b303a;color:#f7f4ed;font-size:13px;font-weight:600;">${escapeHtml(val)}</td>
        </tr>`
    )
    .join("");

  const rulesHtml = safeRules
    ? `<p style="margin:16px 0 0;padding:12px 14px;background:#14171c;border:1px solid #2c3038;border-radius:8px;color:#d6d9e0;font-size:13px;line-height:1.5;">
         <strong style="color:#f4a261;">Event Rules:</strong> ${escapeHtml(safeRules)}
       </p>`
    : "";

  const html = `
  <div style="margin:0;padding:24px;background:#111315;font-family:'Segoe UI',Arial,sans-serif;color:#f7f4ed;">
    <div style="max-width:580px;margin:0 auto;background:#1b1e23;border:1px solid #2c3038;border-radius:14px;overflow:hidden;">
      <div style="padding:20px 24px;background:linear-gradient(135deg,#e76f51 0%,#f4a261 100%);color:#ffffff;">
        <p style="margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;">CAMPUSCONNECT · BMSCE</p>
        <h1 style="margin:0;font-size:22px;font-weight:700;">Registration Confirmed!</h1>
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Hi <strong>${escapeHtml(studentName)}</strong>,</p>
        <p style="margin:0 0 18px;color:#d6d9e0;font-size:14px;line-height:1.6;">
          Thanks for registering for <strong style="color:#f4a261;">${escapeHtml(safeTitle)}</strong>!
          Your seat is reserved. Best of luck — bring your campus ID and have a great time.
        </p>
        <table style="width:100%;border-collapse:collapse;background:#14171c;border:1px solid #2c3038;border-radius:8px;">
          ${metaRowsHtml}
        </table>
        ${rulesHtml}
        <p style="margin:22px 0 0;color:#8e95a2;font-size:12px;">
          This confirmation was sent to ${escapeHtml(to)} by CampusConnect.
        </p>
      </div>
    </div>
  </div>`;

  return { subject, text, html };
}

async function sendRegistrationConfirmationEmail(payload) {
  const recipient = String(payload?.to || "").trim().toLowerCase();
  if (!recipient) {
    return { status: "skipped", recipient: "" };
  }

  const transportInfo = await getMailerTransport();
  if (transportInfo.mode === "disabled" || !transportInfo.transporter) {
    return { status: "skipped", recipient };
  }

  const { subject, text, html } = buildConfirmationMessage(payload);
  const mailOptions = {
    from: transportInfo.from,
    to: recipient,
    subject,
    text,
    html
  };

  try {
    const info = await transportInfo.transporter.sendMail(mailOptions);
    const previewUrl = transportInfo.mode === "ethereal"
      ? nodemailer.getTestMessageUrl(info) || null
      : null;

    if (process.env.NODE_ENV === "test") {
      lastSentForTest.push({
        to: recipient,
        from: transportInfo.from,
        subject,
        text,
        html,
        messageId: info.messageId || null
      });
    }

    if (previewUrl) {
      console.log(`Confirmation email preview for ${recipient}: ${previewUrl}`);
    }

    const status =
      transportInfo.mode === "smtp"
        ? "sent"
        : transportInfo.mode === "ethereal"
          ? "preview"
          : transportInfo.mode === "mock"
            ? "mocked"
            : "skipped";

    return {
      status,
      recipient,
      messageId: info.messageId || undefined,
      ...(previewUrl ? { previewUrl } : {})
    };
  } catch (err) {
    console.warn(`Confirmation email failed for ${recipient}:`, err.message || err);
    return {
      status: "failed",
      recipient,
      error: "Email delivery could not be completed"
    };
  }
}

module.exports = {
  sendRegistrationConfirmationEmail,
  buildConfirmationMessage,
  resetEmailTransportCache,
  getSentEmailsForTest,
  clearSentEmailsForTest
};
