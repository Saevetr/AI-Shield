function normalizeType(value) {
  const type = String(value ?? "")
    .trim()
    .toUpperCase();

  if (type === "PHONE") return "PHONE";

  if (
    ["LINE", "LINE_ID", "LINE ID"].includes(type)
  ) {
    return "LINE";
  }

  return null;
}

function normalizePhone(value) {
  if (typeof value !== "string") return null;

  let phone = value
    .normalize("NFKC")
    .trim()
    .replace(/[\s()-]/g, "");

  if (phone.startsWith("00886")) {
    phone = "0" + phone.slice(5);
  } else if (phone.startsWith("+886")) {
    phone = "0" + phone.slice(4);
  } else if (phone.startsWith("886")) {
    phone = "0" + phone.slice(3);
  }

  if (!/^0[2-9]\d{7,8}$/.test(phone)) {
    return null;
  }

  if (phone.startsWith("09") &&
      phone.length !== 10) {
    return null;
  }

  return phone;
}

function normalizeLineId(value) {
  if (typeof value !== "string") return null;

  const id = value.trim().toLowerCase();

  if (!/^[a-z0-9._-]{3,20}$/.test(id)) {
    return null;
  }

  return id;
}

function normalizeTarget(type, value) {
  const normalizedType = normalizeType(type);

  if (!normalizedType) return null;

  const target =
    normalizedType === "PHONE"
      ? normalizePhone(value)
      : normalizeLineId(value);

  if (!target) return null;

  return {
    type: normalizedType,
    target,
    key: normalizedType + ":" + target
  };
}

module.exports = {
  normalizeType,
  normalizePhone,
  normalizeLineId,
  normalizeTarget
};
