# Generates the HTML pages. Crop helper: win(x,y,w,h, img, sx,sy,sw, scale)
def win(left,top,w,h,img,x0,y0,scale,extra='',cls=''):
    return (f'<div class="win {cls}" style="left:{left}px;top:{top}px;width:{w}px;height:{h}px;{extra}">'
            f'<img src="raw/{img}" style="width:{1500*scale}px;left:{-x0*scale}px;top:{-y0*scale}px"></div>')
def page(name,body,theme,css=''):
    open(f'{name}.html','w').write(f'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="base.css"><style>{css}</style></head><body class="{theme}">{body}</body></html>')
head=lambda eb,h,sub,x=100,y=70,w=1400:(f'<div style="position:absolute;left:{x}px;top:{y}px;width:{w}px"><div class="eyebrow"><i></i>{eb}</div><h1>{h}</h1><p class="sub">{sub}</p></div>')

# ---- cover
logo='<img src="../../icon.png" style="width:72px;height:72px;border-radius:17px;box-shadow:0 10px 30px rgba(34,211,238,.4)">'
chips=''.join(f'<span style="padding:8px 16px;border-radius:999px;background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.18);font-size:19px;font-weight:600;color:#d5f7f5">{c}</span>' for c in ['Flowchart','Sequence','State','Themes','SVG / PNG export'])
cover=f'''
<div style="position:absolute;left:84px;top:64px;display:flex;align-items:center;gap:18px">{logo}<div style="font-size:30px;font-weight:700;letter-spacing:-.01em">Mermaid Studio<div style="font-size:17px;font-weight:600;color:#5eead4;letter-spacing:.14em;text-transform:uppercase;margin-top:2px">for Orca</div></div></div>
<h1 style="position:absolute;left:84px;top:178px;font-size:80px;width:900px;line-height:1.05">Draw your Mermaid.<br><em>Don’t just write it.</em></h1>
<p class="sub" style="position:absolute;left:88px;top:372px;width:440px;font-size:28px">WYSIWYG canvas editor<br>for Mermaid in Orca</p>
<div style="position:absolute;left:88px;top:480px;width:400px;display:flex;flex-wrap:wrap;gap:10px">{chips}</div>
<div style="position:absolute;left:0;top:0;width:1600px;height:1000px;perspective:3000px">
 <div style="position:absolute;left:560px;top:385px;transform-origin:left top;transform:rotateY(-7deg) rotateX(2deg)">{win(0,0,1020,639,'s1.png',0,0,.68)}</div>
</div>
{win(60,600,400,330,'s4a.png',698,118,.5,'transform:rotate(-4deg)')}
{win(1250,45,288,270,'s4b.png',698,118,.36,'transform:rotate(3deg)')}
'''
page('cover',cover,'dark')

# ---- 1 canvas editing
s=.93
page('screenshot-1',head('WYSIWYG canvas','Edit the diagram, <em>not the syntax.</em>','Select, add, connect and restyle nodes with a floating toolbar — the Mermaid code follows.')+win(102,262,1395,874,'s1.png',0,0,s),'light')

# ---- 2 shapes & styling
c2=win(100,300,650,640,'s2a.png',690,118,.86)+win(850,300,650,640,'s2c.png',690,118,.86)
page('screenshot-2',head('Shapes &amp; styling','Make it look <em>the way you meant.</em>','Pick shapes, fill and border styles, and text colour right on the node.')+c2
 +'<div class="tag" style="left:120px;top:262px">Fill, border &amp; text colour</div><div class="tag" style="left:870px;top:262px">Mermaid 12 shape library</div>','light')

# ---- 3 manual layout
page('screenshot-3',f'''<div style="position:absolute;left:100px;top:150px;width:660px"><div class="eyebrow"><i></i>Manual layout</div><h1 style="font-size:54px">Auto when you want it.<br><em>Manual when you need it.</em></h1><p class="sub">Flip to Manual, place nodes anywhere, then re-run the Layered or Balanced engine in one click.</p>
<ul style="list-style:none;margin-top:36px;font-size:23px;font-weight:600;line-height:1.5;color:#1e293b">
<li>◆ Positions are saved in the file’s frontmatter</li><li>◆ The diagram still renders everywhere</li><li>◆ Switch back to Auto any time</li></ul></div>'''
 +win(800,105,720,784,'s3a.png',700,44,.9,'')+'' ,'light')

# ---- 4 beyond flowcharts
page('screenshot-4',head('Beyond flowcharts','Sequence, state &amp; mindmap, <em>on the canvas.</em>','Edit participants, states and branches visually — in light or dark.')
 +win(80,350,460,495,'s4a.png',700,64,.575)+win(570,350,460,495,'s4b.png',700,64,.575)+win(1060,350,460,495,'s6.png',700,64,.575)
 +'<div class="tag" style="left:80px;top:308px;font-size:16px;padding:7px 14px">Sequence</div><div class="tag" style="left:570px;top:308px;font-size:16px;padding:7px 14px">State</div><div class="tag" style="left:1060px;top:308px;font-size:16px;padding:7px 14px">Mindmap</div>','light')

# ---- 5 themes
page('screenshot-5',head('Themes &amp; dark mode','Looks great in <em>any theme.</em>','Built-in and custom themes, hand-drawn style and fonts — follows Orca’s light and dark.')
 +win(102,262,1395,874,'s5a.png',0,0,.93)+win(60,640,400,300,'s5b.png',698,118,.5,'transform:rotate(-3deg);outline:1px solid rgba(255,255,255,.25)'),'dark')
