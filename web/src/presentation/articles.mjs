const esc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safe=(value)=>/^(?:https?:\/\/|\/(?!\/)|#)[^\s<>"']*$/i.test(value||'')?value:'';
function inline(text){
  const pattern=/!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*/g;
  let out='',cursor=0;
  for(const m of text.matchAll(pattern)){
    out+=esc(text.slice(cursor,m.index));cursor=m.index+m[0].length;
    if(m[1]!=null){const url=safe(m[2]);out+=url?`<img src="${esc(url)}" alt="${esc(m[1])}" loading="lazy" decoding="async">`:esc(m[1]);}
    else if(m[3]!=null){const url=safe(m[4]);out+=url?`<a href="${esc(url)}"${/^https?:/.test(url)?' target="_blank" rel="noopener noreferrer"':''}>${esc(m[3])}</a>`:esc(m[3]);}
    else if(m[5]!=null)out+=`<code>${esc(m[5])}</code>`;
    else out+=`<strong>${esc(m[6])}</strong>`;
  }
  return out+esc(text.slice(cursor));
}
export function articleBody(source){
 const lines=String(source||'').replace(/\r\n/g,'\n').split('\n');let html='',heading=0;
 const cells=line=>line.trim().replace(/^\||\|$/g,'').split('|').map(s=>s.trim());
 for(let i=0;i<lines.length;){
  const line=lines[i].trim();if(!line){i++;continue;}
  if(line.startsWith('```')){const code=[];i++;while(i<lines.length&&!lines[i].trim().startsWith('```'))code.push(lines[i++]);i++;html+=`<pre><code>${esc(code.join('\n'))}</code></pre>`;continue;}
  const h=line.match(/^#{1,3}\s+(.+)$/);if(h){html+=`<h2 id="article-section-${++heading}">${inline(h[1])}</h2>`;i++;continue;}
  if(line.includes('|')&&/^\s*\|?[\s:|-]+\|\s*$/.test(lines[i+1]||'')){
   const head=cells(line);i+=2;const rows=[];while(i<lines.length&&lines[i].trim().startsWith('|'))rows.push(cells(lines[i++]));
   html+=`<div class="article-table"><table><thead><tr>${head.map(c=>`<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${head.map((_,n)=>`<td>${inline(row[n]||'')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;continue;
  }
  if(/^[-*]\s+/.test(line)){const items=[];while(i<lines.length&&/^[-*]\s+/.test(lines[i].trim()))items.push(lines[i++].trim().replace(/^[-*]\s+/,''));html+=`<ul>${items.map(s=>`<li>${inline(s)}</li>`).join('')}</ul>`;continue;}
  if(line.startsWith('> ')){html+=`<blockquote>${inline(line.slice(2))}</blockquote>`;i++;continue;}
  html+=`<p>${inline(line)}</p>`;i++;
 }
 return html;
}
export function articlePage(payload,t){
 const en=payload.locale==='en';const word=(zh,english)=>en?english:zh;
 const a=payload.content?.article;
 if(a){
  const body=t(String(a.body||''));const cover=safe(a.cover);
  return `<section class="container page article-detail"><nav class="article-crumb"><a href="/articles/">${word('指南与评测','Guides & insights')}</a><span>/</span>${esc(t(String(a.type||'使用指南')))}</nav><header><p class="article-kicker">KUGNI · ${word('原创指南','Original guide')}</p><h1>${esc(t(a.name))}</h1><p class="article-lead">${esc(t(String(a.summary||'')))}</p><div class="article-meta"><span>${esc(t(String(a.author||'KUGNI 编辑部')))}</span><time datetime="${esc(a.updated)}">${word('更新于','Updated')} ${esc(String(a.updated||'').slice(0,10))}</time></div>${cover?`<img class="article-cover" src="${esc(cover)}" alt="${esc(t(a.name))}" width="1200" height="480">`:''}</header><div class="article-prose">${articleBody(body)}</div><footer class="article-related"><a href="/tools/api-check/">${word('运行中转站检测','Run an API check')} ↗</a><a href="/pricing/">${word('查看模型报价','Compare model prices')} ↗</a><a href="/articles/">${word('更多指南','More guides')} →</a></footer></section>`;
 }
 const data=payload.articles||{items:[],total:0,page:1,pageSize:12};
 return `<section class="container page article-index"><header><p class="article-kicker">KUGNI GUIDES</p><h1>${word('指南与评测','Guides & insights')}</h1><p class="article-lead">${word('从接口接入、价格核对到模型检测，用具体步骤和可核对的依据解决问题。','Practical guides to API integration, price comparison and model testing, with clear methods and sources.')}</p></header><div class="article-grid">${data.items.map(r=>`<article><a href="/articles/${esc(r.slug)}/">${safe(r.cover)?`<img src="${esc(r.cover)}" alt="${esc(t(r.name))}" width="1200" height="480" loading="lazy">`:''}<div><span class="article-kicker">${esc(t(String(r.type||'使用指南')))}</span><h2>${esc(t(r.name))}</h2><p>${esc(t(String(r.summary||'')))}</p><time>${esc(String(r.updated||'').slice(0,10))}</time><span class="article-read">${word('阅读全文','Read guide')} ↗</span></div></a></article>`).join('')||`<p>${word('指南正在整理中。','Guides are being prepared.')}</p>`}</div>${data.total>data.pageSize?`<nav class="article-pagination">${data.page>1?`<a href="/articles/?page=${data.page-1}">${word('上一页','Previous')}</a>`:''}<span>${data.page} / ${Math.ceil(data.total/data.pageSize)}</span>${data.page*data.pageSize<data.total?`<a href="/articles/?page=${data.page+1}">${word('下一页','Next')}</a>`:''}</nav>`:''}</section>`;
}
