"""Original SVG diagrams for the guide pack; no illustrative performance data."""
from pathlib import Path
from html import escape
ROOT=Path(__file__).resolve().parents[1]
out=ROOT/'web/public/assets/articles';out.mkdir(parents=True,exist_ok=True)
topics=[('api-integration','A REQUEST THAT WORKS',['MODEL ID','PROTOCOL','API KEY']),('model-fingerprint','READ THE EVIDENCE',['SAMPLES','FEATURES','CANDIDATES']),('claude-environment','UNDERSTAND YOUR ENVIRONMENT',['BROWSER','NETWORK','PROBES']),('token-pricing','COMPARE THE SAME WORKLOAD',['INPUT','CACHE','OUTPUT']),('candy-scoring','LOOK BEYOND THE SCORE',['QUESTIONS','ANSWERS','EVIDENCE']),('channel-evidence','STATUS WITH CONTEXT',['SOURCE','TIME WINDOW','REAL TEST'])]
for index,(name,title,labels)in enumerate(topics):
    blocks=[]
    for i,label in enumerate(labels):
        x=70+i*365
        blocks.append(f'<rect x="{x}" y="195" width="330" height="115" rx="22" fill="#173969"/><circle cx="{x+48}" cy="234" r="15" fill="{["#6da5ff","#ffab73","#7fe0c5"][i]}"/><path d="M{x+40} 234h16m-8-8v16" stroke="#10294d" stroke-width="3"/><text x="{x+28}" y="280" fill="#fff" font-size="23" font-weight="600">{escape(label)}</text>')
        if i<2:blocks.append(f'<path d="M{x+337} 250h20m-6-7 7 7-7 7" stroke="#8eb9f5" fill="none" stroke-width="3"/>')
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400" viewBox="0 0 1200 400"><rect width="1200" height="400" fill="#10294d"/><circle cx="1120" cy="30" r="190" fill="#173969"/><circle cx="1110" cy="40" r="120" fill="#204b84"/><g font-family="Arial, sans-serif"><text x="70" y="65" fill="#9ec5ff" font-size="18" letter-spacing="4">KUGNI / GUIDES / 0{index+1}</text><text x="70" y="125" fill="#fff" font-size="38" font-weight="700">{escape(title)}</text>{"".join(blocks)}<text x="70" y="365" fill="#a9c2e5" font-size="17">Clear methods. Verifiable sources. Useful tools.</text></g></svg>'
    (out/(name+'.svg')).write_text(svg,encoding='utf-8')
print('Generated',len(topics),'original guide diagrams.')
