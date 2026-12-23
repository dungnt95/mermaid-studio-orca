"""Generate the Orca listing HTML slides in Pieter Pot editorial pastel style."""

from pathlib import Path
import sys

OUT_DIR = Path(__file__).resolve().parent
if str(OUT_DIR) not in sys.path:
    sys.path.insert(0, str(OUT_DIR))

from stickers import sticker


def win(left, top, w, h, img, x0, y0, scale, extra='', cls=''):
    cls_attr = f'win {cls}'.strip()
    img_w = 1500 * scale
    img_x = -x0 * scale or 0
    img_y = -y0 * scale or 0
    return (
        f'<div class="{cls_attr}" '
        f'style="left:{left}px;top:{top}px;width:{w}px;height:{h}px;{extra}">'
        f'<img src="raw/{img}" '
        f'style="width:{img_w:g}px;left:{img_x:g}px;top:{img_y:g}px">'
        f'</div>'
    )


def bg_geo(shapes):
    return (
        '<svg class="bg-geo" viewBox="0 0 1600 1000" aria-hidden="true">'
        f'{shapes}'
        '</svg>'
    )


def head(eb, h, sub, x=100, y=60, w=1400):
    return (
        f'<div style="position:absolute;left:{x}px;top:{y}px;width:{w}px;z-index:5">'
        f'<div class="eyebrow"><i></i>{eb}</div>'
        f'<h1>{h}</h1>'
        f'<p class="sub">{sub}</p>'
        f'</div>'
    )


def page(name, body, theme, css=''):
    style_tag = f'<style>{css}</style>' if css else ''
    html = (
        '<!doctype html><html><head><meta charset="utf-8">'
        f'<link rel="stylesheet" href="base.css">{style_tag}'
        f'</head><body class="{theme}">{body}</body></html>'
    )
    (OUT_DIR / f'{name}.html').write_text(html, encoding='utf-8')


# ---- cover (cream)
cover_bg = bg_geo(
    '<circle cx="1180" cy="640" r="690" fill="var(--shape)"/>'
    '<path d="M 0 0 L 420 0 C 370 155, 220 230, 0 215 Z" fill="var(--shape)"/>'
)

cover_lockup = (
    '<div style="position:absolute;left:84px;top:58px;display:flex;align-items:center;gap:18px;z-index:5">'
    '<img src="../../icon.png" '
    'style="width:76px;height:76px;border-radius:18px;box-shadow:0 8px 20px rgba(27,27,27,0.12);display:block">'
    '<div>'
    '<div style="font-family:\'Fraunces\',Georgia,serif;font-size:32px;font-weight:800;'
    'line-height:1.08;letter-spacing:-0.02em;color:var(--ink)">Mermaid Studio</div>'
    '<div style="display:inline-block;margin-top:6px;padding:3px 11px;border-radius:999px;'
    'background:#C7E3DF;border:1.5px solid #1B1B1B;font-size:13px;font-weight:700;'
    'letter-spacing:0.14em;text-transform:uppercase;color:#1B1B1B;line-height:1.25">FOR ORCA</div>'
    '</div>'
    '</div>'
)

cover_chips = ''.join(
    f'<span class="chip {cls}">{label}</span>'
    for label, cls in [
        ('Mermaid 13', 'chip-yellow'),
        ('Flowchart', 'chip-mint'),
        ('Sequence', 'chip-lavender'),
        ('State', 'chip-peach'),
        ('Mindmap', 'chip-pink'),
        ('Architecture', 'chip-mint'),
        ('JSON', 'chip-lavender'),
        ('YAML', 'chip-peach'),
        ('SVG / PNG export', 'chip-pink'),
    ]
)

cover = (
    cover_bg
    + cover_lockup
    + '<h1 style="position:absolute;left:84px;top:170px;width:960px;font-size:82px;'
      'line-height:1.04;z-index:5">Draw your Mermaid.<br><em>Don’t just write it.</em></h1>'
    + '<p class="sub" style="position:absolute;left:88px;top:372px;width:430px;'
      'font-size:27px;line-height:1.3;margin-top:0;z-index:5">'
      'Edit diagrams on the canvas.<br>Explore data as a tree.</p>'
    + f'<div style="position:absolute;left:88px;top:468px;width:421px;display:flex;'
      f'flex-wrap:wrap;gap:10px;z-index:5">{cover_chips}</div>'
    + win(556, 392, 1020, 639, 's1.png', 0, 0, 0.68, 'transform:rotate(-1.2deg);z-index:6')
    + win(70, 657, 440, 268, 's6.png', 699, 251, 0.55, 'transform:rotate(-4deg);z-index:7')
    + win(935, 64, 306, 250, 's4a.png', 698, 154, 0.38, 'transform:rotate(-3deg);z-index:7')
    + win(1262, 44, 268, 286, 's4b.png', 775, 132, 0.4, 'transform:rotate(3.5deg);z-index:7')
    + sticker('sparkles', 494, 358, 92, rotate=-10, z=20)
    + sticker('nodes', 1188, 251, 108, rotate=9, z=20)
)
page('cover', cover, 'cream')


# ---- 1: WYSIWYG canvas (cream)
s1_bg = bg_geo(
    '<path d="M 860 -40 L 1640 -40 L 1640 1040 L 120 1040 '
    'C 160 660, 440 240, 860 -40 Z" fill="var(--shape)"/>'
)
s1 = (
    s1_bg
    + head(
        'WYSIWYG canvas',
        'Edit the diagram, <em>not the syntax.</em>',
        'Select, add, connect and restyle nodes with a floating toolbar — the Mermaid code follows.',
        x=100,
        y=60,
    )
    + win(102, 268, 1395, 868, 's1.png', 0, 0, 0.93, 'z-index:6')
    + sticker('sparkles', 1418, 174, 106, rotate=8, z=20)
    + sticker('pencil', 28, 740, 112, rotate=-10, z=20)
)
page('screenshot-1', s1, 'cream')


# ---- Architecture: canvas and detail of the offline picker
architecture = (
    bg_geo(
        '<circle cx="1320" cy="580" r="630" fill="var(--shape)"/>'
        '<path d="M0 710 Q280 660 460 1000 H0Z" fill="var(--shape)"/>'
    )
    + head(
        'Architecture',
        'Connect services. <em>Map your cloud.</em>',
        'Drag between ports, group services and pick icons offline. Switch between Compass and ELK.',
        x=70,
    )
    + win(68, 302, 918, 632, 'cloud.png', 694, 230, 1.14)
    + win(1028, 302, 504, 632, 'icons.png', 895, 337, 1.4)
    + '<div class="tag tag-mint" style="left:70px;top:250px">Four connection ports</div>'
    + '<div class="tag tag-yellow" style="left:1028px;top:250px">Offline icons</div>'
    + sticker('nodes', 1410, 116, 120, rotate=8)
)
page('architecture', architecture, 'lavender')


# ---- Data: put the selected source lines next to the corresponding tree.
def data_card(x, entry, tag):
    return (
        win(x, 315, 742, 600, entry + '.png', 690, 42, 0.69, cls='tree')
        + win(x, 315, 191, 600, entry + '.png', 0, 0, 0.71, 'z-index:4', 'source')
        + f'<div class="tag tag-{tag}" style="left:{x}px;top:260px">{entry.upper()}</div>'
    )


data = (
    bg_geo(
        '<circle cx="180" cy="880" r="620" fill="var(--shape)"/>'
        '<path d="M1180 0 Q1200 190 1600 340 V0Z" fill="var(--shape)"/>'
    )
    + head(
        'JSON &amp; YAML',
        'From tree to source <em>in one click.</em>',
        'Select a key or value to find it in the file. Fold branches or choose how many levels to show.',
        x=68,
    )
    + data_card(42, 'json', 'yellow')
    + data_card(816, 'yaml', 'peach')
    + sticker('sparkles', 1418, 78, 110, rotate=10)
)
page('data', data, 'mint', '''
.tree img { margin-left: 184px }
.source { border-radius: 18px 0 0 18px; border-right-width: 1px; box-shadow: none }
''')


# ---- 2: shapes & styling (mint)
s2_bg = bg_geo(
    '<polygon points="-20,310 920,-20 1180,740 -20,580" fill="var(--shape)"/>'
    '<path d="M 1160 1000 C 1230 790, 1420 690, 1600 710 L 1600 1000 Z" fill="var(--shape)"/>'
)
s2 = (
    s2_bg
    + head(
        'Shapes &amp; styling',
        'Make it look <em>the way you meant.</em>',
        'Pick shapes, fill and border styles, and text colour right on the node.',
        x=100,
        y=60,
    )
    + win(100, 320, 650, 620, 's2a.png', 690, 118, 0.86, 'z-index:6')
    + win(850, 320, 650, 620, 's2c.png', 690, 118, 0.86, 'z-index:6')
    + '<div class="tag tag-yellow" style="left:120px;top:262px;z-index:12">Fill, border &amp; text colour</div>'
    + '<div class="tag tag-peach" style="left:870px;top:262px;z-index:12">Mermaid shape library</div>'
    + sticker('shapes', 1420, 210, 128, rotate=10, z=20)
    + sticker('flower', 742, 844, 116, rotate=-8, z=20)
)
page('screenshot-2', s2, 'mint')


# ---- 3: manual layout (peach)
s3_bg = bg_geo(
    '<path d="M 0 0 L 660 0 C 560 320, 320 520, 0 560 Z" fill="var(--shape)"/>'
    '<polygon points="1600,460 1600,1000 840,1000" fill="var(--shape)"/>'
)
s3_left = (
    '<div style="position:absolute;left:86px;top:205px;width:680px;z-index:5">'
    '<div class="eyebrow"><i></i>Manual layout</div>'
    '<h1 style="font-size:54px;line-height:1.06">Auto when you want it.<br>'
    '<em>Manual when you need it.</em></h1>'
    '<p class="sub">Flip to Manual, place nodes anywhere, then re-run the Layered or Balanced engine in one click.</p>'
    '<ul class="pp-list">'
    '<li>Positions stay in a compact diagram comment</li>'
    '<li>The diagram still renders everywhere</li>'
    '<li>Switch back to Auto any time</li>'
    '</ul>'
    '</div>'
)
s3 = (
    s3_bg
    + s3_left
    + win(796, 98, 720, 796, 's3a.png', 700, 44, 0.9, 'z-index:6')
    + sticker('hand_drag', 710, 640, 130, rotate=-8, z=20)
    + sticker('sparkles', 1468, 20, 88, rotate=14, z=20)
)
page('screenshot-3', s3, 'peach')


# ---- 4: beyond flowcharts (lavender)
s4_bg = bg_geo(
    '<polygon points="-20,560 440,480 560,1020 -20,1020" fill="var(--shape)"/>'
    '<polygon points="960,-20 1620,-20 1620,820 1220,920" fill="var(--shape)"/>'
    '<circle cx="1060" cy="430" r="240" fill="var(--shape)"/>'
)
s4 = (
    s4_bg
    + head(
        'Beyond flowcharts',
        'Sequence, state <span style="font-variation-settings:\'SOFT\' 100,\'WONK\' 0">&amp;</span> mindmap, <em>on the canvas.</em>',
        'Edit participants, states and branches visually — in light or dark.',
        x=100,
        y=60,
    )
    + win(60, 356, 480, 508, 's4a.png', 700, 68, 0.6, 'z-index:6')
    + win(560, 356, 480, 508, 's4b.png', 700, 68, 0.6, 'z-index:6')
    + win(1060, 356, 480, 508, 's6.png', 700, 68, 0.6, 'z-index:6')
    + '<div class="tag tag-mint" style="left:60px;top:304px;z-index:12">Sequence</div>'
    + '<div class="tag tag-peach" style="left:560px;top:304px;z-index:12">State</div>'
    + '<div class="tag tag-pink" style="left:1060px;top:304px;z-index:12">Mindmap</div>'
    + sticker('seq_badge', 456, 278, 88, rotate=8, z=20)
    + sticker('state_badge', 956, 278, 88, rotate=-7, z=20)
    + sticker('mindmap_badge', 1456, 278, 88, rotate=9, z=20)
)
page('screenshot-4', s4, 'lavender')


# ---- 5: themes & dark mode (ink-dark)
s5_bg = bg_geo(
    '<path d="M 380 1020 C 420 510, 820 140, 1620 110 L 1620 1020 Z" fill="var(--shape)"/>'
    '<circle cx="80" cy="40" r="240" fill="var(--shape)"/>'
)
s5 = (
    s5_bg
    + head(
        'Themes &amp; dark mode',
        'Looks great in <em>any theme.</em>',
        'Built-in and custom themes, hand-drawn style and fonts — follows Orca’s light and dark.',
        x=100,
        y=60,
    )
    + win(102, 268, 1395, 868, 's5a.png', 0, 0, 0.93, 'z-index:6')
    + win(58, 612, 368, 334, 's5b.png', 698, 132, 0.46, 'transform:rotate(-3deg);z-index:8')
    + sticker('lightbulb', 1408, 96, 102, rotate=10, z=20)
    + sticker('moon_stars', 360, 560, 108, rotate=-8, z=25)
)
page('screenshot-5', s5, 'ink-dark')
