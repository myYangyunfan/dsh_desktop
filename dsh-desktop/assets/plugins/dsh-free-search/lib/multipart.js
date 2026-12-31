// Shared multipart/form-data builder (zero dependencies).
// `proxyFetch` passes Buffer/Uint8Array bodies through directly, whereas native
// FormData does not traverse the manual proxy tunnel path cleanly.

/**
 * Build a multipart/form-data Buffer containing text fields and one file part.
 * @param {Record<string, string|number>} fields
 * @param {{ field: string, filename: string, mime: string, data: Buffer|Uint8Array }} file
 * @param {string} boundary
 */
export function buildMultipart(fields, file, boundary) {
  const parts = [];
  for (const [name, value] of Object.entries(fields ?? {})) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        "utf8",
      ),
    );
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.mime}\r\n\r\n`,
      "utf8",
    ),
  );
  parts.push(Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data));
  parts.push(Buffer.from("\r\n", "utf8"));
  parts.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return Buffer.concat(parts);
}
