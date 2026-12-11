'use strict';
/* Shared by the Spotlight bar and the selection toolbar. */

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Tiny markdown: code blocks, inline code, bold, bullet lists, paragraphs. Input is escaped first. */
function markdown(src) {
  // Links open in the default browser (the app's window handler allows http and https only).
  const link = (url, text) => `<a href="${url}" target="_blank" rel="noreferrer">${text}</a>`;
  const inline = (s) => escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text, url) => link(url, text))
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (_m, before, url) => before + link(url, url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)));
  return src
    .split(/```/)
    .map((part, i) => {
      if (i % 2) return `<pre><code>${escapeHtml(part.replace(/^[a-z0-9]*\n/i, '').replace(/\n$/, ''))}</code></pre>`;
      return part
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map((block) => {
          const lines = block.split('\n');
          if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) {
            return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>`).join('')}</ul>`;
          }
          return `<p>${lines.map((l) => inline(l.replace(/^#+\s*/, ''))).join('<br>')}</p>`;
        })
        .join('');
    })
    .join('');
}
