/* ROM Shelf — bidi isolation helpers.
 *
 * Mixed Arabic/English catalog rows must keep their Latin titles, region codes,
 * brackets and number+unit pairs in LTR containers even inside an RTL page.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.Bidi = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

  function escapeHtml(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function hasArabic(value) {
    return ARABIC.test(String(value || ""));
  }

  function classAttr(className) {
    return className ? ' class="' + escapeHtml(className) + '"' : "";
  }

  /** LTR container for English titles, hashes, region tags and paths. */
  function ltr(value, className) {
    return '<span dir="ltr"' + classAttr(className) + ">" + escapeHtml(value) + "</span>";
  }

  /** RTL container for native Arabic text. */
  function rtl(value, className) {
    return '<span dir="rtl"' + classAttr(className) + ">" + escapeHtml(value) + "</span>";
  }

  /** Split mixed text into same-script runs so brackets and numbers never flip. */
  function isolateMixed(value, className) {
    const text = String(value === null || value === undefined ? "" : value);
    if (!hasArabic(text)) return ltr(text, className);
    const chunks = text.split(/([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]+)/);
    return chunks.filter(Boolean).map((chunk) => (
      ARABIC.test(chunk) ? rtl(chunk, className) : ltr(chunk, className)
    )).join("<span class=\"bidi-join\"></span>");
  }

  function title(value, className) {
    return hasArabic(value) ? isolateMixed(value, className) : ltr(value, className);
  }

  function size(value, className) {
    return ltr(value, className || "bidi-size");
  }

  function region(value, className) {
    return ltr(value, className || "bidi-region");
  }

  return { escapeHtml, hasArabic, ltr, rtl, isolateMixed, title, size, region };
});
