'use strict';
/* Shared by the Spotlight bar and the selection toolbar. */

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Tiny markdown: code blocks, inline code, bold, bullet lists, paragraphs. Input is escaped first. */
function markdown(src) {
  const inline = (s) => escapeHtml(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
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
