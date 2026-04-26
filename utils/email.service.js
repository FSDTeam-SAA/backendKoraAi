// import nodemailer from "nodemailer";

// const transporter = nodemailer.createTransport({
//   host: process.env.SMTP_HOST,
//   port: Number(process.env.SMTP_PORT),
//   secure: Number(process.env.SMTP_PORT) === 465,
//   auth: {
//     user: process.env.SMTP_USER,
//     pass: process.env.SMTP_PASS,
//   },
// });

// export const sendRealEmail = async ({
//   to,
//   subject,
//   text = "",
//   html = "",
//   attachments = [],
// }) => {
//   return transporter.sendMail({
//     from: process.env.SMTP_FROM,
//     to: Array.isArray(to) ? to.join(",") : to,
//     subject,
//     text,
//     html,
//     attachments,
//   });
// };

// export default transporter;

