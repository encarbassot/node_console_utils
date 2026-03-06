import nodemailer from "nodemailer";
import ejs from "ejs";
import path from "path";

export class ElioMailer {
  constructor(config) {
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure || false,
      auth: {
        user: config.user,
        pass: config.pass,
      },
    });
    this.from = config.from;
    this.templatesDir = config.templatesDir;
  }

  /**
   * Send templated email
   * @param {string} to - Recipient email
   * @param {string} templatePath - Path to EJS template (relative to templatesDir)
   * @param {string} subject - Email subject
   * @param {object} data - Data to pass to template
   */
  async sendTemplatedEmail(to, templatePath, subject, data) {
    try {
      const fullTemplatePath = path.join(this.templatesDir, templatePath);
      const html = await ejs.renderFile(fullTemplatePath, data);

      const mailOptions = {
        from: this.from,
        to,
        subject,
        html,
      };

      const info = await this.transporter.sendMail(mailOptions);
      console.log("Email sent: " + info.response);
      return info;
    } catch (error) {
      console.error("Error sending email:", error);
      throw error;
    }
  }

  /**
   * Send plain text email
   * @param {string} to - Recipient email
   * @param {string} subject - Email subject
   * @param {string} text - Plain text content
   * @param {string} html - HTML content (optional)
   */
  async sendEmail(to, subject, text, html = null) {
    try {
      const mailOptions = {
        from: this.from,
        to,
        subject,
        text,
        ...(html && { html }),
      };

      const info = await this.transporter.sendMail(mailOptions);
      console.log("Email sent: " + info.response);
      return info;
    } catch (error) {
      console.error("Error sending email:", error);
      throw error;
    }
  }
}
