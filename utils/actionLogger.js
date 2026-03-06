import crypto from "node:crypto";




/*
CREATE TABLE user_action_logs (
    id CHAR(36) PRIMARY KEY,
    user_id CHAR(36) NULL,
    company CHAR(36) NULL,
    role VARCHAR(20) NULL,
    method VARCHAR(10) NOT NULL,
    path VARCHAR(255) NOT NULL,
    status INT NULL,
    ip VARCHAR(45) NULL,
    user_agent VARCHAR(255) NULL,
    request_body LONGTEXT NULL,
    request_query LONGTEXT NULL,
    request_params LONGTEXT NULL,
    response_body LONGTEXT NULL,
    duration_ms INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
    FOREIGN KEY (company) REFERENCES companies (company) ON DELETE SET NULL
);

*/
const SENSITIVE_KEYS = new Set([
  "password",
  "pass",
  "token",
  "jwt",
  "authorization",
  "access_token",
  "refresh_token",
  "cookie",
  "secret",
  "salt",
  "code",
]);

const MAX_STRING_LENGTH = 5000;
const MAX_DEPTH = 6;

function isPlainObject(value) {
  return Object.prototype.toString.call(value) === "[object Object]";
}

function truncateString(value) {
  if (typeof value !== "string") return value;
  if (value.length <= MAX_STRING_LENGTH) return value;
  return value.slice(0, MAX_STRING_LENGTH) + "...";
}

function sanitizeValue(value, depth = 0) {
  if (depth > MAX_DEPTH) return "[MaxDepth]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return truncateString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (Buffer.isBuffer(value)) return "[Buffer]";
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, depth + 1));
  if (!isPlainObject(value)) {
    return truncateString(String(value));
  }

  const result = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      result[key] = "[REDACTED]";
    } else {
      result[key] = sanitizeValue(val, depth + 1);
    }
  }
  return result;
}

function safeStringify(value) {
  if (value === undefined) return null;
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify("[Unserializable]");
  }
}

function getIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || req.connection?.remoteAddress || null;
}

function getUserInfo(user) {
  if (!user) return {};
  return {
    id: user.id || user.user_id || null,
    company: user.company || null,
    role: user.role || null,
  };
}

export function attachActionLogger(req, res) {
  if (req._actionLoggerAttached) return;
  req._actionLoggerAttached = true;

  const startAt = Date.now();
  const requestBody = req.value ?? req.body;

  const logState = {
    startAt,
    user: getUserInfo(req.user),
    request: {
      method: req.method,
      path: req.originalUrl || req.url,
      ip: getIp(req),
      userAgent: req.headers["user-agent"] || null,
      body: sanitizeValue(requestBody),
      query: sanitizeValue(req.query),
      params: sanitizeValue(req.params),
    },
    response: undefined,
    saved: false,
  };

  req._actionLog = logState;

  const originalSendOk = res.sendOk?.bind(res);
  if (originalSendOk) {
    res.sendOk = (data) => {
      logState.response = sanitizeValue({ success: true, data });
      return originalSendOk(data);
    };
  }

  const originalSendBad = res.sendBad?.bind(res);
  if (originalSendBad) {
    res.sendBad = (err, more) => {
      logState.response = sanitizeValue({ success: false, err, more });
      return originalSendBad(err, more);
    };
  }

  const originalJson = res.json?.bind(res);
  if (originalJson) {
    res.json = (data) => {
      logState.response = sanitizeValue(data);
      return originalJson(data);
    };
  }

  const originalSend = res.send?.bind(res);
  if (originalSend) {
    res.send = (data) => {
      logState.response = sanitizeValue(data);
      return originalSend(data);
    };
  }

  res.on("finish", () => {
    if (logState.saved) return;
    logState.saved = true;
    const durationMs = Date.now() - logState.startAt;

    const userInfo = getUserInfo(req.user);

    const entry = {
      id: crypto.randomUUID(),
      user_id: userInfo.id,
      company: userInfo.company,
      role: userInfo.role,
      method: logState.request.method,
      path: logState.request.path,
      status: res.statusCode,
      ip: logState.request.ip,
      user_agent: logState.request.userAgent,
      request_body: safeStringify(logState.request.body),
      request_query: safeStringify(logState.request.query),
      request_params: safeStringify(logState.request.params),
      response_body: safeStringify(logState.response),
      duration_ms: durationMs,
    };

    void req.db.insert("user_action_logs", entry).catch(() => {});
  });
}