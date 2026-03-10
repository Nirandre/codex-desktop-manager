function decodeBase64Url(value) {
  let normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  while (normalized.length % 4 !== 0) {
    normalized += "=";
  }

  return Buffer.from(normalized, "base64").toString("utf8");
}

function safeJsonParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function extractAccountMetaFromAuth(auth) {
  if (!auth || !auth.tokens || !auth.tokens.id_token) {
    throw new Error("Current auth.json does not contain id_token.");
  }

  const parts = auth.tokens.id_token.split(".");
  if (parts.length < 2) {
    throw new Error("Current id_token is not a valid JWT.");
  }

  const payload = safeJsonParse(decodeBase64Url(parts[1]));
  if (!payload) {
    throw new Error("Failed to decode current id_token payload.");
  }

  const authContext = payload["https://api.openai.com/auth"] || {};
  const email = payload.email || "";
  const accountId = auth.tokens.account_id || authContext.chatgpt_account_id || "";
  const userId = authContext.chatgpt_user_id || authContext.user_id || "";
  const plan = authContext.chatgpt_plan_type || "";
  const authProvider = payload.auth_provider || "";

  if (!email || !accountId || !userId) {
    throw new Error("Current auth.json is missing required account metadata.");
  }

  return {
    email,
    accountId,
    userId,
    plan,
    authProvider,
  };
}

function buildAccountSlug(meta) {
  const emailPrefix = meta.email
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const accountSuffix = meta.accountId.slice(0, 8).toLowerCase();

  return `${emailPrefix}-${accountSuffix}`;
}

module.exports = {
  extractAccountMetaFromAuth,
  buildAccountSlug,
};
