import nodemailer from 'nodemailer';

const E = process.env;
export const mailReady = () => !!(E.SMTP_HOST && E.SMTP_USER && E.SMTP_PASS);
export const mailFrom = () => E.MAIL_FROM || E.SMTP_USER || '';

let transport;
export function mailer() {
  const port = +E.SMTP_PORT || 465;
  return (transport ??= nodemailer.createTransport({
    host: E.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465 && E.SMTP_ALLOW_PLAIN !== '1',
    auth: { user: E.SMTP_USER, pass: E.SMTP_PASS }
  }));
}
