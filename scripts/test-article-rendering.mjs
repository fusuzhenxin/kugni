import assert from 'node:assert/strict';
import {articleBody}from'../web/src/presentation/articles.mjs';
const result=articleBody('## Heading\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n<script>alert(1)</script>\n[unsafe](javascript:alert)\n![unsafe](data:image/svg+xml,script)\n[valid](/pricing/)\n```\n<img onerror=attack>\n```');
assert.match(result,/<h2 id="article-section-1">Heading/);
assert.match(result,/<table>/);
assert.match(result,/href="\/pricing\/"/);
assert.doesNotMatch(result,/<script|href="javascript:|src="data:|<img onerror/);
assert.match(result,/&lt;script&gt;/);
console.log('Article tables, headings, links and untrusted content checks passed.');
