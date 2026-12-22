"""Bespoke Pieter Pot-style die-cut SVG stickers for Mermaid Studio listing art.

Each sticker renders a crisp white vinyl die-cut backing silhouette underneath
bold #1B1B1B ink outlines and flat Pieter Pot pastel fills:
  - Sunny yellow: #FDE74C
  - Soft mint:    #96CEC5
  - Apricot:      #FF9F68
  - Blush pink:   #F4B8D4
  - Warm cream:   #FBF7EE
  - Lavender:     #BDC7EF
"""


def _wrap_svg(viewbox: str, silhouette: str, artwork: str, rim: int = 20) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}" fill="none">'
        f'<g fill="#FFFFFF" stroke="#FFFFFF" stroke-width="{rim}" '
        f'stroke-linejoin="round" stroke-linecap="round">{silhouette}</g>'
        f'<g stroke-linejoin="round" stroke-linecap="round">{artwork}</g>'
        f"</svg>"
    )


# 1. Twin (+ mini) playful 4-point sunny yellow sparkles (nod to Pieter Pot screen_1)
_SPARKLES_SHAPES = (
    # Large bottom-left sparkle
    '<path d="M58 46 C60 72 68 80 94 82 C68 84 60 92 58 118 C56 92 48 84 22 82 C48 80 56 72 58 46 Z"/>'
    # Medium upper-right sparkle
    '<path d="M114 26 C116 44 122 50 140 52 C122 54 116 60 114 78 C112 60 106 54 88 52 C106 50 112 44 114 26 Z"/>'
    # Cute tiny accent sparkle top-left
    '<path d="M84 18 C85 27 88 30 97 31 C88 32 85 35 84 44 C83 35 80 32 71 31 C80 30 83 27 84 18 Z"/>'
)

# 2. Mini 3-node connected diagram sticker (mint rect + yellow diamond + apricot circle)
_NODES_SILHOUETTE = (
    '<rect x="18" y="22" width="54" height="36" rx="10"/>'
    '<path d="M72 40 H126 V32"/>'
    '<path d="M126 30 L158 62 L126 94 L94 62 Z"/>'
    '<path d="M126 94 V108 H86"/>'
    '<circle cx="62" cy="108" r="22"/>'
)
_NODES_ART = (
    # Connectors
    '<path d="M72 40 H126 V32" stroke="#1B1B1B" stroke-width="3.6" fill="none"/>'
    '<path d="M126 94 V108 H88" stroke="#1B1B1B" stroke-width="3.6" fill="none"/>'
    '<path d="M95 102 L86 108 L95 114" stroke="#1B1B1B" stroke-width="3.2" fill="none"/>'
    # Mint rounded rect node
    '<rect x="18" y="22" width="54" height="36" rx="10" fill="#96CEC5" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<line x1="31" y1="36" x2="59" y2="36" stroke="#1B1B1B" stroke-width="3"/>'
    '<line x1="31" y1="45" x2="49" y2="45" stroke="#1B1B1B" stroke-width="3"/>'
    # Yellow decision diamond
    '<path d="M126 30 L158 62 L126 94 L94 62 Z" fill="#FDE74C" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<circle cx="126" cy="62" r="5" fill="#1B1B1B"/>'
    # Apricot circle node
    '<circle cx="62" cy="108" r="22" fill="#FF9F68" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<path d="M54 108 L60 114 L71 102" stroke="#1B1B1B" stroke-width="3.2" fill="none"/>'
)

# 3. Chunky tilted apricot & sunny yellow pencil sketching a tiny dashed flow trail
_PENCIL_SILHOUETTE = (
    '<g transform="rotate(142 94 66)">'
    '<path d="M36 48 H54 V82 H36 Q28 82 28 74 V56 Q28 48 36 48 Z"/>'
    '<rect x="52" y="48" width="78" height="34"/>'
    '<path d="M130 48 L160 65 L130 82 Z"/>'
    "</g>"
    '<path d="M40 112 Q78 132 134 118"/>'
    '<circle cx="138" cy="117" r="6"/>'
)
_PENCIL_ART = (
    # Playful dashed flow trail flowing from pencil tip
    '<path d="M44 110 Q80 132 132 118" stroke="#1B1B1B" stroke-width="3.2" stroke-dasharray="7 7" fill="none"/>'
    '<circle cx="138" cy="117" r="5.5" fill="#96CEC5" stroke="#1B1B1B" stroke-width="2.6"/>'
    # Tilted chunky pencil pointing down-left toward the trail
    '<g transform="rotate(142 94 66)">'
    # Blush pink eraser
    '<path d="M36 48 H54 V82 H36 Q28 82 28 74 V56 Q28 48 36 48 Z" fill="#F4B8D4" stroke="#1B1B1B" stroke-width="3.4"/>'
    # Mint ferrule
    '<rect x="52" y="48" width="16" height="34" fill="#96CEC5" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<line x1="60" y1="48" x2="60" y2="82" stroke="#1B1B1B" stroke-width="2.4"/>'
    # Apricot & sunny yellow barrel
    '<rect x="68" y="48" width="62" height="34" fill="#FF9F68" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<rect x="68" y="59" width="62" height="12" fill="#FDE74C" stroke="#1B1B1B" stroke-width="2.6"/>'
    # Cream wooden cone
    '<path d="M130 48 L160 65 L130 82 Z" fill="#FBF7EE" stroke="#1B1B1B" stroke-width="3.4"/>'
    # Graphite lead tip
    '<path d="M148 58.2 L160 65 L148 71.8 Z" fill="#1B1B1B" stroke="#1B1B1B" stroke-width="2"/>'
    "</g>"
)

# 4. Overlapping trio of flowchart shapes (mint rounded rect, yellow diamond, blush-pink circle)
_SHAPES_SILHOUETTE = (
    '<rect x="18" y="26" width="76" height="52" rx="14" transform="rotate(-8 56 52)"/>'
    '<circle cx="118" cy="54" r="32"/>'
    '<path d="M84 48 L124 88 L84 128 L44 88 Z"/>'
)
_SHAPES_ART = (
    # Mint rounded rectangle (back-left)
    '<g transform="rotate(-8 56 52)">'
    '<rect x="18" y="26" width="76" height="52" rx="14" fill="#96CEC5" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<line x1="34" y1="47" x2="72" y2="47" stroke="#1B1B1B" stroke-width="3"/>'
    '<line x1="34" y1="59" x2="58" y2="59" stroke="#1B1B1B" stroke-width="3"/>'
    "</g>"
    # Blush-pink circle (back-right)
    '<circle cx="118" cy="54" r="32" fill="#F4B8D4" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<path d="M106 37 A19 19 0 0 1 131 40" stroke="#FBF7EE" stroke-width="3.2" fill="none"/>'
    # Sunny yellow diamond (front-center)
    '<path d="M84 48 L124 88 L84 128 L44 88 Z" fill="#FDE74C" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<path d="M84 68 L98 88 L84 108 L70 88 Z" fill="#FBF7EE" stroke="#1B1B1B" stroke-width="2.6"/>'
)

# 5. Cheerful Pieter Pot 5-petal warm cream flower with yellow center (nod to screen_3)
_PETAL_PATH = "M80 76 C56 58 58 26 80 16 C102 26 104 58 80 76 Z"
_FLOWER_SILHOUETTE = "".join(
    f'<g transform="rotate({deg} 80 80)"><path d="{_PETAL_PATH}"/></g>'
    for deg in (0, 72, 144, 216, 288)
) + '<circle cx="80" cy="80" r="16"/>'
_FLOWER_ART = "".join(
    f'<g transform="rotate({deg} 80 80)">'
    f'<path d="{_PETAL_PATH}" fill="#FBF7EE" stroke="#1B1B1B" stroke-width="3.3"/>'
    f'<path d="M80 65 Q78 52 80 42" stroke="#1B1B1B" stroke-width="2.4" fill="none"/>'
    f"</g>"
    for deg in (0, 72, 144, 216, 288)
) + (
    '<circle cx="80" cy="80" r="15" fill="#FDE74C" stroke="#1B1B1B" stroke-width="3.3"/>'
)

# 6. Playful blush-pink cartoon hand dragging/pinching a tiny mint node (nod to screen_6)
_HAND_DRAG_SILHOUETTE = (
    # Tiny mint node being dragged + motion ticks
    '<rect x="18" y="20" width="68" height="36" rx="11" transform="rotate(-9 52 38)"/>'
    '<path d="M98 20 L108 16 M103 31 L114 31"/>'
    # Cartoon hand
    '<path d="M62 66 C56 54 66 44 76 52 L88 64 '
    'C90 50 104 48 108 60 L110 66 '
    'C116 56 128 58 128 70 L127 78 '
    'C135 72 144 78 140 92 L132 122 '
    'C128 136 114 144 96 144 C78 144 64 134 58 118 L48 96 '
    'C42 86 52 76 62 82 L66 86 Z"/>'
)
_HAND_DRAG_ART = (
    # Tilted tiny mint node pill
    '<g transform="rotate(-9 52 38)">'
    '<rect x="18" y="20" width="68" height="36" rx="11" fill="#96CEC5" stroke="#1B1B1B" stroke-width="3.3"/>'
    '<line x1="32" y1="38" x2="64" y2="38" stroke="#1B1B1B" stroke-width="3.2"/>'
    '<circle cx="74" cy="38" r="3.5" fill="#FDE74C" stroke="#1B1B1B" stroke-width="2"/>'
    "</g>"
    # Motion ticks near node
    '<path d="M98 20 L108 16 M103 31 L114 31" stroke="#1B1B1B" stroke-width="2.8"/>'
    # Blush-pink cartoon grabbing hand
    '<path d="M64 62 C58 50 70 42 79 52 L90 66 '
    'C92 50 107 49 110 62 L111 72 '
    'C116 58 130 60 129 73 L127 83 '
    'C134 74 145 80 140 94 L132 122 '
    'C128 136 114 144 96 144 C78 144 64 134 58 118 L48 96 '
    'C42 86 53 76 63 83 L71 91 Z" '
    'fill="#F4B8D4" stroke="#1B1B1B" stroke-width="3.4"/>'
    # Finger separation creases & palm curve (Pieter Pot comic style)
    '<path d="M90 66 L91 84" stroke="#1B1B1B" stroke-width="3"/>'
    '<path d="M111 72 L109 88" stroke="#1B1B1B" stroke-width="3"/>'
    '<path d="M127 83 L123 96" stroke="#1B1B1B" stroke-width="3"/>'
    '<path d="M72 92 Q86 98 92 114" stroke="#1B1B1B" stroke-width="2.8" fill="none"/>'
)

# 7. Sequence diagram mini sticker badge (mint & cream)
_SEQ_BADGE_SILHOUETTE = '<rect x="20" y="20" width="110" height="110" rx="24"/>'
_SEQ_BADGE_ART = (
    '<rect x="20" y="20" width="110" height="110" rx="24" fill="#96CEC5" stroke="#1B1B1B" stroke-width="3.5"/>'
    '<rect x="30" y="30" width="90" height="90" rx="16" fill="#FBF7EE" stroke="#1B1B1B" stroke-width="2.8"/>'
    # Lifelines
    '<line x1="53" y1="58" x2="53" y2="110" stroke="#1B1B1B" stroke-width="2.6" stroke-dasharray="5 5"/>'
    '<line x1="97" y1="58" x2="97" y2="110" stroke="#1B1B1B" stroke-width="2.6" stroke-dasharray="5 5"/>'
    # Participant headers
    '<rect x="38" y="39" width="30" height="18" rx="5" fill="#FDE74C" stroke="#1B1B1B" stroke-width="2.6"/>'
    '<rect x="82" y="39" width="30" height="18" rx="5" fill="#FF9F68" stroke="#1B1B1B" stroke-width="2.6"/>'
    # Forward message arrow
    '<line x1="55" y1="74" x2="93" y2="74" stroke="#1B1B1B" stroke-width="3"/>'
    '<path d="M87 68 L95 74 L87 80" stroke="#1B1B1B" stroke-width="2.8" fill="none"/>'
    # Return message arrow
    '<line x1="95" y1="96" x2="57" y2="96" stroke="#1B1B1B" stroke-width="3" stroke-dasharray="5 4"/>'
    '<path d="M63 90 L55 96 L63 102" stroke="#1B1B1B" stroke-width="2.8" fill="none"/>'
)

# 8. State diagram mini sticker badge (apricot & cream)
_STATE_BADGE_SILHOUETTE = '<rect x="20" y="20" width="110" height="110" rx="24"/>'
_STATE_BADGE_ART = (
    '<rect x="20" y="20" width="110" height="110" rx="24" fill="#FF9F68" stroke="#1B1B1B" stroke-width="3.5"/>'
    '<rect x="30" y="30" width="90" height="90" rx="16" fill="#FBF7EE" stroke="#1B1B1B" stroke-width="2.8"/>'
    # Start dot
    '<circle cx="44" cy="48" r="5.5" fill="#1B1B1B"/>'
    '<path d="M49 48 H62" stroke="#1B1B1B" stroke-width="2.8"/>'
    # Top state pill (mint)
    '<rect x="62" y="38" width="46" height="22" rx="11" fill="#96CEC5" stroke="#1B1B1B" stroke-width="2.8"/>'
    # Curved transition down-right
    '<path d="M98 60 Q108 76 92 88" stroke="#1B1B1B" stroke-width="2.8" fill="none"/>'
    '<path d="M97 82 L91 89 L99 91" stroke="#1B1B1B" stroke-width="2.6" fill="none"/>'
    # Bottom state pill (yellow)
    '<rect x="42" y="88" width="48" height="22" rx="11" fill="#FDE74C" stroke="#1B1B1B" stroke-width="2.8"/>'
    # Curved return arrow up-left
    '<path d="M48 88 Q38 72 56 58" stroke="#1B1B1B" stroke-width="2.8" fill="none"/>'
    '<path d="M51 64 L57 57 L49 56" stroke="#1B1B1B" stroke-width="2.6" fill="none"/>'
)

# 9. Mindmap mini sticker badge (blush pink, yellow & cream)
_MINDMAP_BADGE_SILHOUETTE = '<rect x="20" y="20" width="110" height="110" rx="24"/>'
_MINDMAP_BADGE_ART = (
    '<rect x="20" y="20" width="110" height="110" rx="24" fill="#F4B8D4" stroke="#1B1B1B" stroke-width="3.5"/>'
    '<rect x="30" y="30" width="90" height="90" rx="16" fill="#FBF7EE" stroke="#1B1B1B" stroke-width="2.8"/>'
    # Organic curved branches
    '<path d="M62 75 C74 75 74 48 88 48" stroke="#1B1B1B" stroke-width="3" fill="none"/>'
    '<path d="M62 75 H88" stroke="#1B1B1B" stroke-width="3" fill="none"/>'
    '<path d="M62 75 C74 75 74 102 88 102" stroke="#1B1B1B" stroke-width="3" fill="none"/>'
    # Central yellow hub
    '<circle cx="52" cy="75" r="13" fill="#FDE74C" stroke="#1B1B1B" stroke-width="3"/>'
    # 3 pastel branch leaves
    '<rect x="86" y="40" width="24" height="16" rx="8" fill="#96CEC5" stroke="#1B1B1B" stroke-width="2.6"/>'
    '<rect x="86" y="67" width="24" height="16" rx="8" fill="#BDC7EF" stroke="#1B1B1B" stroke-width="2.6"/>'
    '<rect x="86" y="94" width="24" height="16" rx="8" fill="#FF9F68" stroke="#1B1B1B" stroke-width="2.6"/>'
)

# 10. Sunny yellow cartoon lightbulb with rays (nod to Pieter Pot screen_2)
_LIGHTBULB_SILHOUETTE = (
    # Rays
    '<line x1="75" y1="18" x2="75" y2="30"/>'
    '<line x1="36" y1="34" x2="45" y2="43"/>'
    '<line x1="114" y1="34" x2="105" y2="43"/>'
    '<line x1="22" y1="72" x2="33" y2="72"/>'
    '<line x1="128" y1="72" x2="117" y2="72"/>'
    # Bulb glass + screw base
    '<path d="M75 40 C51 40 37 57 37 78 C37 93 46 103 53 113 C56 117 57 121 57 126 '
    'H93 C93 121 94 117 97 113 C104 103 113 93 113 78 C113 57 99 40 75 40 Z"/>'
    '<rect x="57" y="124" width="36" height="22" rx="7"/>'
    '<path d="M64 146 Q75 154 86 146 Z"/>'
)
_LIGHTBULB_ART = (
    # Crisp rays
    '<line x1="75" y1="18" x2="75" y2="30" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<line x1="36" y1="34" x2="45" y2="43" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<line x1="114" y1="34" x2="105" y2="43" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<line x1="22" y1="72" x2="33" y2="72" stroke="#1B1B1B" stroke-width="3.4"/>'
    '<line x1="128" y1="72" x2="117" y2="72" stroke="#1B1B1B" stroke-width="3.4"/>'
    # Sunny yellow glass bulb
    '<path d="M75 40 C51 40 37 57 37 78 C37 93 46 103 53 113 C56 117 57 121 57 125 '
    'H93 C93 121 94 117 97 113 C104 103 113 93 113 78 C113 57 99 40 75 40 Z" '
    'fill="#FDE74C" stroke="#1B1B1B" stroke-width="3.4"/>'
    # Subtle glass shine arc
    '<path d="M49 74 C49 60 58 51 69 49" stroke="#FBF7EE" stroke-width="3.2" fill="none"/>'
    # Pieter Pot curly double-loop filament
    '<path d="M67 125 V86 C67 74 55 74 55 83 C55 91 67 91 75 91 '
    'C83 91 95 91 95 83 C95 74 83 74 83 86 V125" '
    'stroke="#1B1B1B" stroke-width="3" fill="none"/>'
    # Screw base
    '<rect x="57" y="124" width="36" height="21" rx="6" fill="#FBF7EE" stroke="#1B1B1B" stroke-width="3.3"/>'
    '<line x1="59" y1="131" x2="91" y2="131" stroke="#1B1B1B" stroke-width="2.6"/>'
    '<line x1="59" y1="138" x2="91" y2="138" stroke="#1B1B1B" stroke-width="2.6"/>'
    '<path d="M65 145 Q75 153 85 145" fill="#BDC7EF" stroke="#1B1B1B" stroke-width="3"/>'
)

# 11. Playful crescent moon in sunny yellow with mint & lavender sparkles (dark mode slide)
_MOON_STARS_SILHOUETTE = (
    '<path d="M84 26 C50 28 26 56 28 90 C30 122 58 144 92 140 C108 138 121 130 129 118 '
    'C104 121 82 104 79 80 C76 58 88 38 106 30 C99 27 92 26 84 26 Z"/>'
    '<path d="M126 30 C128 45 133 50 148 52 C133 54 128 59 126 74 C124 59 119 54 104 52 C119 50 124 45 126 30 Z"/>'
    '<path d="M114 78 C115 88 119 92 129 93 C119 94 115 98 114 108 C113 98 109 94 99 93 C109 92 113 88 114 78 Z"/>'
    '<circle cx="140" cy="84" r="5"/>'
)
_MOON_STARS_ART = (
    # Crescent moon
    '<path d="M84 26 C50 28 26 56 28 90 C30 122 58 144 92 140 C108 138 121 130 129 118 '
    'C104 121 82 104 79 80 C76 58 88 38 106 30 C99 27 92 26 84 26 Z" '
    'fill="#FDE74C" stroke="#1B1B1B" stroke-width="3.5"/>'
    # Gentle inner cream crescent highlight
    '<path d="M44 74 C44 56 56 42 72 38" stroke="#FBF7EE" stroke-width="3.2" fill="none"/>'
    # Mint 4-point sparkle
    '<path d="M126 30 C128 45 133 50 148 52 C133 54 128 59 126 74 C124 59 119 54 104 52 C119 50 124 45 126 30 Z" '
    'fill="#96CEC5" stroke="#1B1B1B" stroke-width="3"/>'
    # Lavender 4-point sparkle
    '<path d="M114 78 C115 88 119 92 129 93 C119 94 115 98 114 108 C113 98 109 94 99 93 C109 92 113 88 114 78 Z" '
    'fill="#BDC7EF" stroke="#1B1B1B" stroke-width="2.8"/>'
    # Tiny cream star dot
    '<circle cx="140" cy="84" r="5" fill="#FBF7EE" stroke="#1B1B1B" stroke-width="2.6"/>'
)


STICKERS = {
    "sparkles": _wrap_svg(
        "0 0 160 140",
        _SPARKLES_SHAPES,
        f'<g fill="#FDE74C" stroke="#1B1B1B" stroke-width="3.3">{_SPARKLES_SHAPES}</g>',
        rim=20,
    ),
    "nodes": _wrap_svg("0 0 180 145", _NODES_SILHOUETTE, _NODES_ART, rim=22),
    "pencil": _wrap_svg("0 0 175 150", _PENCIL_SILHOUETTE, _PENCIL_ART, rim=22),
    "shapes": _wrap_svg("0 0 170 150", _SHAPES_SILHOUETTE, _SHAPES_ART, rim=22),
    "flower": _wrap_svg("0 0 160 160", _FLOWER_SILHOUETTE, _FLOWER_ART, rim=20),
    "hand_drag": _wrap_svg("0 0 165 165", _HAND_DRAG_SILHOUETTE, _HAND_DRAG_ART, rim=22),
    "seq_badge": _wrap_svg("0 0 150 150", _SEQ_BADGE_SILHOUETTE, _SEQ_BADGE_ART, rim=20),
    "state_badge": _wrap_svg("0 0 150 150", _STATE_BADGE_SILHOUETTE, _STATE_BADGE_ART, rim=20),
    "mindmap_badge": _wrap_svg("0 0 150 150", _MINDMAP_BADGE_SILHOUETTE, _MINDMAP_BADGE_ART, rim=20),
    "lightbulb": _wrap_svg("0 0 150 170", _LIGHTBULB_SILHOUETTE, _LIGHTBULB_ART, rim=22),
    "moon_stars": _wrap_svg("0 0 168 160", _MOON_STARS_SILHOUETTE, _MOON_STARS_ART, rim=22),
}


def _css_len(value) -> str:
    if isinstance(value, (int, float)):
        return f"{value}px"
    return str(value)


def sticker(name, left, top, width, rotate=0, z=20):
    """Return an absolutely positioned die-cut SVG sticker wrapper HTML string."""
    if name not in STICKERS:
        valid = ", ".join(sorted(STICKERS))
        raise KeyError(f"Unknown sticker {name!r}. Valid keys: {valid}")
    transform = f"transform:rotate({rotate}deg);" if rotate else ""
    return (
        f'<div class="sticker" aria-hidden="true" '
        f'style="left:{_css_len(left)};top:{_css_len(top)};'
        f'width:{_css_len(width)};z-index:{z};{transform}">'
        f"{STICKERS[name]}</div>"
    )
