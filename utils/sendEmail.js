import nodemailer from 'nodemailer';
import AppError from '../errors/AppError.js';
export const sendEmail = async (to,subject, html, options = {}) => {
  if(!process.env.SMTP_USER || !process.env.SMTP_PASS)throw new Error('SMTP credentials are not configured');
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 587),
    secure: false,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
  try {
    await transporter.sendMail({
      from: options.from || process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject: subject? subject:  'Password change Link : change it by 10 minutes',
      html,
    });
  } catch (error) {
    // The mail server's reply is for the server log only, never for the person using the app.
    console.error('[EMAIL]', error.responseCode || '', error.message);
    throw new AppError(503, 'We could not send the email. Please try again later.');
  }
};

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// One-time account setup link (business owner invitations).
export const invitationEmailTemplate = ({ name, businessName, invitedBy, link, days = 7 }) => {
  const who = invitedBy ? `${escapeHtml(invitedBy)} has created` : "We have created";
  const forBusiness = businessName ? ` for <strong>${escapeHtml(businessName)}</strong>` : "";
  const safeLink = escapeHtml(link);
  return `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px 28px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px;">
      <p style="margin: 0 0 20px; font-size: 13px; letter-spacing: 3px; font-weight: 700; color: #111827;">NOVYA</p>
      <h2 style="margin: 0 0 12px; color: #111827; font-size: 22px;">Welcome${name ? `, ${escapeHtml(name)}` : ""}!</h2>
      <p style="margin: 0 0 24px; color: #4b5563; line-height: 1.6;">
        ${who} your NOVYA business account${forBusiness}. Set your password to open your business dashboard.
      </p>
      <p style="margin: 0 0 28px; text-align: center;">
        <a href="${safeLink}" style="display: inline-block; padding: 14px 28px; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; border-radius: 8px;">Set up your account</a>
      </p>
      <p style="margin: 0 0 8px; color: #6b7280; font-size: 13px; line-height: 1.5;">
        This link works once and expires in ${days} days. If the button doesn't work, copy this address into your browser:
      </p>
      <p style="margin: 0 0 24px; font-size: 12px; word-break: break-all;"><a href="${safeLink}" style="color: #2563eb;">${safeLink}</a></p>
      <p style="margin: 0; color: #9ca3af; font-size: 12px;">
        If you weren't expecting this email, you can ignore it.
      </p>
    </div>
  `;
};

export const otpEmailTemplate = (otp, purpose = "verification", minutes = 5) => {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; color: #111827;">KoraAI Verification Code</h2>
      <p style="margin: 0 0 16px; color: #4b5563; line-height: 1.5;">
        Use the code below to finish your ${purpose}. This code expires in ${minutes} minutes.
      </p>
      <div style="margin: 24px 0; padding: 16px; text-align: center; background: #eff6ff; border-radius: 10px;">
        <span style="font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #1d4ed8;">${otp}</span>
      </div>
      <p style="margin: 0; color: #6b7280; font-size: 13px;">
        If you did not request this, you can ignore this email.
      </p>
    </div>
  `;
};

export const employeeWelcomeTemplate = ({
  employeeName,
  email,
  password,
  position,
  ownerName,
  loginUrl,
}) => {
  return `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border-radius: 14px; overflow: hidden; background-color: #f9fafb; box-shadow: 0 4px 15px rgba(0, 0, 0, 0.08);">

      <!-- Header -->
      <div style="background: linear-gradient(135deg, #4f46e5, #3b82f6); padding: 30px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 26px; font-weight: bold;">Welcome to KoraAI</h1>
        <p style="margin-top: 6px; font-size: 15px; opacity: 0.9;">
          ${ownerName ? `${ownerName} has added you to their team` : "Your team account is ready"}
        </p>
      </div>

      <!-- Body -->
      <div style="padding: 30px; background-color: #ffffff;">
        <p style="font-size: 16px; color: #111827; margin: 0 0 16px;">
          Hi ${employeeName || "there"},
        </p>
        <p style="font-size: 15px; color: #374151; line-height: 1.6; margin: 0 0 24px;">
          An account has been created for you${position ? ` as <strong>${position}</strong>` : ""} on KoraAI.
          Use the credentials below to sign in. We recommend changing your password after your first login.
        </p>

        <div style="margin: 24px 0; padding: 20px; background-color: #eff6ff; border-radius: 10px; border-left: 4px solid #3b82f6;">
          <p style="font-size: 15px; color: #111827; margin: 0 0 10px;"><strong>Email:</strong> ${email}</p>
          <p style="font-size: 15px; color: #111827; margin: 0;"><strong>Temporary Password:</strong> ${password}</p>
        </div>

        ${
          loginUrl
            ? `<div style="text-align: center; margin: 30px 0;">
                 <a href="${loginUrl}" target="_blank"
                   style="display: inline-block; padding: 14px 28px; background-color: #3b82f6; color: #ffffff; font-size: 16px; font-weight: 600; border-radius: 8px; text-decoration: none; box-shadow: 0 4px 10px rgba(59, 130, 246, 0.3);">
                   Sign In
                 </a>
               </div>`
            : ""
        }

        <p style="font-size: 13px; color: #6b7280; text-align: center; margin: 16px 0 0;">
          If you were not expecting this email, please ignore it.
        </p>
      </div>

      <!-- Footer -->
      <div style="background-color: #f3f4f6; text-align: center; padding: 15px; font-size: 13px; color: #9ca3af;">
        &copy; 2025 KoraAI. All rights reserved.
      </div>
    </div>
  `;
};

export const sendMessageTemplate = ({ email, name,phone, message }) => {
  return `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 650px; margin: auto; border: 1px solid #e5e7eb; padding: 30px; border-radius: 12px; background-color: #ffffff; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);">
      <header style="text-align: center; padding-bottom: 20px; border-bottom: 1px solid #e5e7eb;">
        <h1 style="color: #0f172a; margin: 0;">Hello Admin</h1>
        <p style="font-size: 14px; color: #6b7280; margin-top: 4px;">New Contact Message Notification</p>
      </header>

      <section style="padding: 25px 0;">
        <p style="font-size: 16px; color: #111827; margin: 0 0 10px;"><strong>Sender Email:</strong> ${email}</p>
        <p style="font-size: 16px; color: #111827; margin: 0 0 10px;"><strong>Name:</strong> ${name}</p>
        <p style="font-size: 16px; color: #111827; margin: 0 0 10px;"><strong>Phone:</strong> ${phone}</p>

        <div style="margin-top: 20px; padding: 20px; background-color: #f9fafb; border-left: 4px solid #1d4ed8; border-radius: 8px;">
          <p style="font-size: 15px; color: #374151; margin: 0; white-space: pre-wrap;">
            ${message}
          </p>
        </div>
      </section>

      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 30px 0;"/>

      <footer style="text-align: center; font-size: 13px; color: #9ca3af;">
        This message was sent via the Quantivo contact form.<br />
        &copy; 2025 Quantivo. All rights reserved.
      </footer>
    </div>
  `;
};


export const inviteLinkTemplate = ( inviterName, inviteLink ) => {
  return `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 650px; margin: auto; border-radius: 14px; overflow: hidden; background-color: #f9fafb; box-shadow: 0 4px 15px rgba(0, 0, 0, 0.08);">
      
      <!-- Header -->
      <div style="background: linear-gradient(135deg, #4f46e5, #3b82f6); padding: 30px; text-align: center; color: white;">
        <h1 style="margin: 0; font-size: 26px; font-weight: bold;">You're Invited!</h1>
        <p style="margin-top: 6px; font-size: 15px; opacity: 0.9;">
          ${inviterName} has invited you to join Quantivo
        </p>
      </div>

      <!-- Body -->
      <div style="padding: 30px; background-color: #ffffff;">
        <p style="font-size: 16px; color: #374151; margin-bottom: 20px;">
          We’re excited to have you onboard! Click the button below to accept your invitation and get started.
        </p>

        <div style="text-align: center; margin: 30px 0;">
          <a href="${inviteLink}" target="_blank" 
            style="display: inline-block; padding: 14px 28px; background-color: #3b82f6; color: #ffffff; font-size: 16px; font-weight: 600; border-radius: 8px; text-decoration: none; box-shadow: 0 4px 10px rgba(59, 130, 246, 0.3);">
            Accept Invitation
          </a>
        </div>

        <p style="font-size: 14px; color: #6b7280; text-align: center;">
          If the button above doesn’t work, copy and paste this link into your browser:
        </p>
        <p style="font-size: 14px; color: #2563eb; word-break: break-all; text-align: center;">
          ${inviteLink}
        </p>
      </div>

      <!-- Footer -->
      <div style="background-color: #f3f4f6; text-align: center; padding: 15px; font-size: 13px; color: #9ca3af;">
        &copy; 2025 Quantivo. All rights reserved.
      </div>
    </div>
  `;
};

export const inviteEmailTemplate = (inviterName, inviteLink) =>
  inviteLinkTemplate(inviterName, inviteLink);
