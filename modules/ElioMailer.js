/**
 * ElioMailer – Optional email module for ElioApi.
 *
 * Features:
 *   - Plain text & HTML emails
 *   - Templated emails (EJS by default, pluggable renderer)
 *   - In-memory queue with retry (exponential backoff)
 *   - Configurable rate limiting
 *   - Graceful error handling (never crashes the app)
 *
 * Config:
 *   {
 *     host, port, secure, user, pass, from,
 *     templatesDir,             // path to template files
 *     renderer,                 // (templatePath, data) => html (optional, defaults to EJS)
 *     maxPerMinute: 60,         // rate limit (0 = unlimited)
 *     retries: 3,               // max retry attempts per email
 *   }
 *
 * Usage in routes:
 *   .handle(async ({ mailer }) => {
 *     await mailer.sendEmail('user@test.com', 'Hello', 'Plain text body')
 *     await mailer.sendTemplatedEmail('user@test.com', 'welcome.ejs', 'Welcome!', { name: 'Alice' })
 *     mailer.queue({ to: 'user@test.com', subject: 'Queued', text: 'Sent later' })
 *     await mailer.flush()
 *   })
 */

import nodemailer from 'nodemailer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default class ElioMailer {
  constructor(config = {}) {
    this.transporter = nodemailer.createTransport({
      host:   config.host,
      port:   config.port,
      secure: config.secure || false,
      auth: {
        user: config.user,
        pass: config.pass,
      },
    });

    this.from         = config.from || config.user;
    this.templatesDir = config.templatesDir || path.join(__dirname, 'templates');
    this.maxPerMinute = config.maxPerMinute || 0;  // 0 = unlimited
    this.maxRetries   = config.retries ?? 3;

    // Pluggable renderer — defaults to EJS (loaded lazily)
    this._renderer = config.renderer || null;
    this._ejs      = null;  // lazy EJS import

    // In-memory queue
    this._queue       = [];
    this._sentTimestamps = []; // for rate limiting
  }

  // ── Lifecycle ────────────────────────────────────────────────────────────

  async init(api) {
    this._api = api;
  }

  async destroy() {
    // Flush remaining queued emails before shutdown
    if (this._queue.length > 0) {
      try { await this.flush(); } catch { /* best effort */ }
    }
    if (this.transporter?.close) this.transporter.close();
  }

  // ── Send Methods ─────────────────────────────────────────────────────────

  /**
   * Send a plain text / HTML email immediately.
   * @param {string|string[]} to
   * @param {string} subject
   * @param {string} text       – plain text body
   * @param {string} [html]     – optional HTML body
   * @param {object} [options]  – extra nodemailer options (cc, bcc, attachments, etc.)
   * @returns {object} nodemailer info
   */
  async sendEmail(to, subject, text, html = null, options = {}) {
    const mailOptions = {
      from: this.from,
      to,
      subject,
      text,
      ...(html && { html }),
      ...options,
    };

    return this._send(mailOptions);
  }

  /**
   * Send a templated email immediately.
   * Uses the configured renderer (default: EJS).
   * @param {string|string[]} to
   * @param {string} templateName – filename relative to templatesDir (e.g. 'welcome.ejs')
   * @param {string} subject
   * @param {object} data         – template variables
   * @param {object} [options]    – extra nodemailer options
   * @returns {object} nodemailer info
   */
  async sendTemplatedEmail(to, templateName, subject, data = {}, options = {}) {
    const templatePath = path.join(this.templatesDir, templateName);
    const html = await this._render(templatePath, data);

    return this.sendEmail(to, subject, '', html, options);
  }

  // ── Queue ────────────────────────────────────────────────────────────────

  /**
   * Add an email job to the in-memory queue (processed on flush).
   * @param {object} job
   * @param {string|string[]} job.to
   * @param {string} job.subject
   * @param {string} [job.text]
   * @param {string} [job.html]
   * @param {string} [job.template]   – template name (if provided, renders before sending)
   * @param {object} [job.data]       – template variables
   * @param {object} [job.options]    – extra nodemailer options
   */
  queue(job) {
    this._queue.push({ ...job, _attempts: 0 });
    return this;
  }

  /**
   * Process all queued emails, respecting rate limiting and retry logic.
   * @returns {{ sent: number, failed: number, errors: Array }}
   */
  async flush() {
    const results = { sent: 0, failed: 0, errors: [] };
    const pending = [...this._queue];
    this._queue = [];

    for (const job of pending) {
      // Rate limiting
      if (this.maxPerMinute > 0) {
        await this._waitForRateLimit();
      }

      try {
        if (job.template) {
          await this.sendTemplatedEmail(job.to, job.template, job.subject, job.data || {}, job.options || {});
        } else {
          await this.sendEmail(job.to, job.subject, job.text || '', job.html || null, job.options || {});
        }
        results.sent++;
      } catch (err) {
        job._attempts++;
        if (job._attempts < this.maxRetries) {
          // Re-queue with exponential backoff delay
          const delay = Math.pow(2, job._attempts) * 1000;
          await new Promise(r => setTimeout(r, delay));
          this._queue.push(job); // will be tried on next flush
        } else {
          results.failed++;
          results.errors.push({ to: job.to, subject: job.subject, error: err.message });
        }
      }
    }

    // Recursively flush any re-queued retries
    if (this._queue.length > 0) {
      const retryResults = await this.flush();
      results.sent   += retryResults.sent;
      results.failed += retryResults.failed;
      results.errors.push(...retryResults.errors);
    }

    return results;
  }

  // ── Internal ─────────────────────────────────────────────────────────────

  async _send(mailOptions) {
    try {
      const info = await this.transporter.sendMail(mailOptions);
      this._trackSent();
      return info;
    } catch (err) {
      console.error('[ElioMailer] Send failed:', err.message);
      throw err;
    }
  }

  async _render(templatePath, data) {
    // User-provided renderer takes priority
    if (this._renderer) {
      return this._renderer(templatePath, data);
    }

    // Default: EJS (lazy import)
    if (!this._ejs) {
      try {
        this._ejs = (await import('ejs')).default;
      } catch {
        throw new Error(
          '[ElioMailer] EJS is not installed. Install it with `npm i ejs` or provide a custom renderer.'
        );
      }
    }

    return this._ejs.renderFile(templatePath, data);
  }

  _trackSent() {
    if (this.maxPerMinute <= 0) return;
    this._sentTimestamps.push(Date.now());
    // Clean old timestamps (older than 1 minute)
    const cutoff = Date.now() - 60_000;
    this._sentTimestamps = this._sentTimestamps.filter(t => t > cutoff);
  }

  async _waitForRateLimit() {
    if (this.maxPerMinute <= 0) return;

    const cutoff = Date.now() - 60_000;
    this._sentTimestamps = this._sentTimestamps.filter(t => t > cutoff);

    if (this._sentTimestamps.length >= this.maxPerMinute) {
      const oldestInWindow = this._sentTimestamps[0];
      const waitMs = oldestInWindow + 60_000 - Date.now();
      if (waitMs > 0) {
        await new Promise(r => setTimeout(r, waitMs));
      }
    }
  }
}

export { ElioMailer };
